/* Mały zapis ZIP bez kompresji. Zdjęcia JPEG i tak się już nie zmniejszą,
   więc nie potrzebujemy do tego biblioteki. */

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipFile {
  name: string;
  data: Uint8Array;
  at: Date;
}

export function makeZip(files: ZipFile[]): Uint8Array<ArrayBuffer> {
  const entries = files.map((f) => ({ ...f, path: new TextEncoder().encode(f.name), crc: crc32(f.data) }));
  const size = entries.reduce((n, e) => n + 30 + 46 + e.path.length * 2 + e.data.length, 22);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let pos = 0;
  const u16 = (v: number) => (view.setUint16(pos, v, true), (pos += 2));
  const u32 = (v: number) => (view.setUint32(pos, v, true), (pos += 4));
  const bytes = (b: Uint8Array) => (out.set(b, pos), (pos += b.length));
  /* Wspólna część nagłówków: wersja, nazwy w UTF-8, bez kompresji, czas, suma, rozmiary. */
  const common = (e: (typeof entries)[number]) => {
    u16(20);
    u16(0x0800);
    u16(0);
    u16((e.at.getHours() << 11) | (e.at.getMinutes() << 5) | (e.at.getSeconds() >> 1));
    u16(((Math.max(1980, e.at.getFullYear()) - 1980) << 9) | ((e.at.getMonth() + 1) << 5) | e.at.getDate());
    u32(e.crc);
    u32(e.data.length);
    u32(e.data.length);
    u16(e.path.length);
    u16(0);
  };
  const offsets = entries.map((e) => {
    const at = pos;
    u32(0x04034b50);
    common(e);
    bytes(e.path);
    bytes(e.data);
    return at;
  });
  const start = pos;
  entries.forEach((e, i) => {
    u32(0x02014b50);
    u16(20);
    common(e);
    u16(0);
    u16(0);
    u16(0);
    u32(0);
    u32(offsets[i]);
    bytes(e.path);
  });
  const length = pos - start;
  u32(0x06054b50);
  u16(0);
  u16(0);
  u16(entries.length);
  u16(entries.length);
  u32(length);
  u32(start);
  u16(0);
  return out;
}
