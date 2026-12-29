/* Mały zapis PDF: tekst własną czcionką (z polskimi znakami), linie i prostokąty.
   Tyle wystarcza do rozliczenia, więc nie potrzebujemy do tego biblioteki. */

export interface PdfFont {
  data: Uint8Array;
  gid: Map<number, number>;
  /** Szerokości znaków w tysięcznych wysokości pisma. */
  width: number[];
  ascent: number;
  descent: number;
  box: number[];
}

/** Odczytuje z pliku TTF to, czego potrzebuje PDF: numery i szerokości znaków. */
export function readFont(data: Uint8Array): PdfFont {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tables = new Map<string, number>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const at = 12 + i * 16;
    tables.set(String.fromCharCode(...data.subarray(at, at + 4)), v.getUint32(at + 8));
  }
  const table = (name: string) => {
    const at = tables.get(name);
    if (at === undefined) throw new Error(`Czcionka bez tabeli ${name}.`);
    return at;
  };
  const head = table("head");
  const scale = 1000 / v.getUint16(head + 18);
  const hhea = table("hhea");
  const hmtx = table("hmtx");
  const metrics = v.getUint16(hhea + 34);
  const glyphs = v.getUint16(table("maxp") + 4);
  const width = Array.from({ length: glyphs }, (_, g) => v.getUint16(hmtx + Math.min(g, metrics - 1) * 4) * scale);

  const cmap = table("cmap");
  const gid = new Map<number, number>();
  for (let i = 0; i < v.getUint16(cmap + 2) && gid.size === 0; i++) {
    const at = cmap + v.getUint32(cmap + 4 + i * 8 + 4);
    if (v.getUint16(at) !== 4) continue;
    const seg = v.getUint16(at + 6);
    for (let k = 0; k < seg; k += 2) {
      const end = v.getUint16(at + 14 + k);
      const start = v.getUint16(at + 16 + seg + k);
      const delta = v.getUint16(at + 16 + 2 * seg + k);
      const rangeAt = at + 16 + 3 * seg + k;
      const range = v.getUint16(rangeAt);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        const raw = range === 0 ? c : v.getUint16(rangeAt + range + (c - start) * 2);
        const g = range !== 0 && raw === 0 ? 0 : (raw + delta) & 0xffff;
        if (g) gid.set(c, g);
      }
    }
  }
  const i16 = (at: number) => Math.round(v.getInt16(at) * scale);
  return {
    data,
    gid,
    width,
    ascent: i16(hhea + 4),
    descent: i16(hhea + 6),
    box: [i16(head + 36), i16(head + 38), i16(head + 40), i16(head + 42)],
  };
}

export type Weight = "regular" | "bold";
export type Rgb = [number, number, number];

const f = (n: number) => String(Math.round(n * 100) / 100);
const hex4 = (n: number) => n.toString(16).padStart(4, "0");

/** Jedna strona A4 w punktach, początek układu w lewym górnym rogu. */
export class PdfPage {
  static readonly width = 595;
  static readonly height = 842;
  private ops: string[] = [];
  private used: Record<Weight, Map<number, number>> = { regular: new Map(), bold: new Map() };

  constructor(private fonts: Record<Weight, PdfFont>) {}

  private glyphs(text: string, weight: Weight) {
    const font = this.fonts[weight];
    /* Wąska twarda spacja z formatowania kwot, której nie ma w czcionce. */
    return [...text.replace(/\u202f/g, "\u00a0")].map((ch) => {
      const code = ch.codePointAt(0)!;
      return { code, g: font.gid.get(code) ?? font.gid.get(0x3f) ?? 0 };
    });
  }

  measure(text: string, size: number, weight: Weight = "regular") {
    return this.glyphs(text, weight).reduce((n, { g }) => n + this.fonts[weight].width[g], 0) * (size / 1000);
  }

  /** Tekst od `x`, a z `right` kończący się w `x`. `y` to linia pisma. */
  text(text: string, x: number, y: number, o: { size: number; weight?: Weight; color?: Rgb; right?: boolean }) {
    const weight = o.weight ?? "regular";
    const list = this.glyphs(text, weight);
    for (const { code, g } of list) this.used[weight].set(g, code);
    const left = o.right ? x - this.measure(text, o.size, weight) : x;
    this.ops.push(
      `BT /${weight === "bold" ? "B" : "R"} ${f(o.size)} Tf ${(o.color ?? [0, 0, 0]).map(f).join(" ")} rg ` +
        `${f(left)} ${f(PdfPage.height - y)} Td <${list.map(({ g }) => hex4(g)).join("")}> Tj ET`,
    );
  }

  /** Dzieli tekst na wiersze, które mieszczą się w szerokości. */
  wrap(text: string, max: number, size: number, weight: Weight = "regular"): string[] {
    const rows: string[] = [];
    let row = "";
    for (const word of text.split(" ")) {
      const next = row ? `${row} ${word}` : word;
      if (row && this.measure(next, size, weight) > max) {
        rows.push(row);
        row = word;
      } else row = next;
    }
    return [...rows, row];
  }

  rect(x: number, y: number, w: number, h: number, color: Rgb) {
    this.ops.push(`${color.map(f).join(" ")} rg ${f(x)} ${f(PdfPage.height - y - h)} ${f(w)} ${f(h)} re f`);
  }

  line(x1: number, x2: number, y: number, color: Rgb, width = 0.75) {
    this.rect(x1, y - width / 2, x2 - x1, width, color);
  }

  save(info: { title: string; at: Date }): Uint8Array<ArrayBuffer> {
    const enc = new TextEncoder();
    const parts: Uint8Array[] = [];
    const offsets: number[] = [];
    let size = 0;
    const push = (b: Uint8Array | string) => {
      const bytes = typeof b === "string" ? enc.encode(b) : b;
      parts.push(bytes);
      size += bytes.length;
    };
    const object = (body: string, stream?: Uint8Array) => {
      offsets.push(size);
      push(`${offsets.length} 0 obj\n`);
      if (stream) {
        push(`<<${body}/Length ${stream.length}>>\nstream\n`);
        push(stream);
        push("\nendstream");
      } else push(`<<${body}>>`);
      push("\nendobj\n");
    };
    const text = (s: string) => `<feff${Array.from({ length: s.length }, (_, i) => hex4(s.charCodeAt(i))).join("")}>`;
    const p2 = (n: number) => String(n).padStart(2, "0");
    const { at } = info;
    const date = `D:${at.getFullYear()}${p2(at.getMonth() + 1)}${p2(at.getDate())}${p2(at.getHours())}${p2(at.getMinutes())}00`;

    push("%PDF-1.7\n");
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    object("/Type/Catalog/Pages 2 0 R/Lang(pl)/ViewerPreferences<</DisplayDocTitle true>>");
    object("/Type/Pages/Kids[3 0 R]/Count 1");
    object(
      `/Type/Page/Parent 2 0 R/MediaBox[0 0 ${PdfPage.width} ${PdfPage.height}]/Contents 4 0 R/Resources<</Font<</R 6 0 R/B 11 0 R>>>>`,
    );
    object("", enc.encode(this.ops.join("\n")));
    object(`/Title${text(info.title)}/Producer(FlotBase)/CreationDate(${date})`);
    /* Każda czcionka to pięć obiektów: 6-10 zwykła, 11-15 pogrubiona. */
    (["regular", "bold"] as const).forEach((weight, i) => {
      const font = this.fonts[weight];
      const n = 6 + i * 5;
      const name = `AAAAA${i ? "B" : "A"}+Archivo-${i ? "Bold" : "Regular"}`;
      const used = [...this.used[weight]].sort((a, b) => a[0] - b[0]);
      object(`/Type/Font/Subtype/Type0/BaseFont/${name}/Encoding/Identity-H/DescendantFonts[${n + 1} 0 R]/ToUnicode ${n + 4} 0 R`);
      object(
        `/Type/Font/Subtype/CIDFontType2/BaseFont/${name}/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>` +
          `/CIDToGIDMap/Identity/FontDescriptor ${n + 2} 0 R/DW 500/W[0[${font.width.map(f).join(" ")}]]`,
      );
      object(
        `/Type/FontDescriptor/FontName/${name}/Flags 4/FontBBox[${font.box.join(" ")}]/ItalicAngle 0/Ascent ${font.ascent}` +
          `/Descent ${font.descent}/CapHeight 686/StemV ${i ? 120 : 80}/FontFile2 ${n + 3} 0 R`,
      );
      object(`/Length1 ${font.data.length}`, font.data);
      const maps: string[] = [];
      for (let k = 0; k < used.length; k += 100) {
        const part = used.slice(k, k + 100);
        maps.push(`${part.length} beginbfchar\n${part.map(([g, c]) => `<${hex4(g)}> <${hex4(c)}>`).join("\n")}\nendbfchar`);
      }
      object(
        "",
        enc.encode(
          "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Adobe-Identity-UCS def /CMapType 2 def\n" +
            `1 begincodespacerange <0000> <ffff> endcodespacerange\n${maps.join("\n")}\nendcmap CMapName currentdict /CMap defineresource pop end end`,
        ),
      );
    });

    const start = size;
    push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
    push(`trailer\n<</Size ${offsets.length + 1}/Root 1 0 R/Info 5 0 R>>\nstartxref\n${start}\n%%EOF\n`);
    const out = new Uint8Array(size);
    let pos = 0;
    for (const part of parts) {
      out.set(part, pos);
      pos += part.length;
    }
    return out;
  }
}
