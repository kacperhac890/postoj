import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultParams, settle } from "./engine";
import { zlExact } from "./format";
import { readFont } from "./pdf";
import { demoData } from "./seed";
import { settlementFileName, settlementPdf } from "./settlementPdf";
import { statement } from "./statement";

const font = (name: string) => readFont(new Uint8Array(readFileSync(new URL(`../assets/archivo-pdf-${name}.ttf`, import.meta.url))));
const fonts = { regular: font("regular"), bold: font("bold") };
const { entries } = demoData(new Date(2026, 11, 29));
const at = new Date(2026, 11, 29, 9, 5);

describe("rozliczenie dla kierowcy", () => {
  it("sumy zgadzają się z silnikiem dla każdego rozliczenia", () => {
    for (const e of entries) {
      const s = settle(e, defaultParams);
      const st = statement(e, defaultParams);
      expect(st.total?.amount).toBe(e.mode === "rental" ? s.dueFromDriver : s.payout);
    }
  });
  it("nie pokazuje kwot spółki", () => {
    const e = { ...entries.find((x) => x.mode === "commission" && !x.student)!, bonus: 50, deduction: 20 };
    const s = settle(e, defaultParams);
    expect(s.employerZus).toBeGreaterThan(0);
    const text = JSON.stringify(statement(e, defaultParams));
    expect(text).toContain("Premia");
    expect(text).toContain("Potrącenie");
    for (const v of [s.employerZus, s.lpgNet, s.margin]) expect(text).not.toContain(zlExact(v));
  });
  it("właściciel za kierownicą nie ma wypłaty", () => {
    expect(statement({ ...entries[0], owner: true }, defaultParams).total).toBeNull();
  });
});

describe("pdf", () => {
  const doc = { entry: entries[0], params: { ...defaultParams, companyName: "Zażółć gęślą jaźń Sp. z o.o." }, driver: "Łukasz Żółć", plate: "ZS 1", shifts: null };
  const bytes = settlementPdf(doc, fonts, at);
  const text = new TextDecoder("latin1").decode(bytes);

  it("spis obiektów wskazuje właściwe miejsca", () => {
    const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe("xref");
    const offsets = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(15);
    offsets.forEach((o, i) => expect(text.slice(o, o + 8)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
  });
  it("czcionka ma wszystkie polskie znaki i odstępy z kwot", () => {
    for (const f of Object.values(fonts)) for (const c of "ąćęłńóśźżĄĆĘŁŃÓŚŹŻ„”–−%\u00a0") expect(f.gid.get(c.codePointAt(0)!), c).toBeGreaterThan(0);
  });
  it("nazwa pliku bez polskich znaków", () => {
    expect(settlementFileName(doc)).toBe(`rozliczenie_${entries[0].week}_Lukasz-Zolc.pdf`);
  });
});
