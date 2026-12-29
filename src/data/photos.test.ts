import { beforeEach, describe, expect, it, vi } from "vitest";
import { fitWithin } from "./photos";

describe("zmniejszanie zdjęć", () => {
  it("dłuższy bok mieści się w limicie, proporcje zostają", () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
  });
  it("małego zdjęcia nie powiększa", () => {
    expect(fitWithin(640, 480, 1600)).toEqual({ width: 640, height: 480 });
  });
});

/* Prawdziwy klient Supabase, podstawiona tylko sieć: sprawdzamy zapytania,
   które wyjdą do magazynu. */
describe("magazyn zdjęć", () => {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  let failUpload = 0;

  beforeEach(() => {
    vi.resetModules();
    calls.length = 0;
    failUpload = 0;
    vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-key");
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input instanceof Request ? input.url : input)).pathname;
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
      calls.push({ method, path, body });
      const uploads = calls.filter((c) => c.path.startsWith("/storage/v1/object/postoj-usterki/")).length;
      if (path.includes("/object/sign/"))
        return Response.json((body as { paths: string[] }).paths.map((p) => ({ path: p, signedURL: `/object/sign/x/${p}?token=t`, error: null })));
      if (method === "POST" && failUpload && uploads === failUpload)
        return Response.json({ statusCode: "404", error: "Bucket not found", message: "Bucket not found" }, { status: 400 });
      return Response.json({ Id: "1", Key: "k" });
    });
    vi.stubGlobal("window", { setTimeout, clearTimeout, location: { hash: "" } });
  });

  const blob = () => new Blob(["x"], { type: "image/jpeg" });

  it("wysyła do folderu floty i zgłoszenia", async () => {
    const { photoStore } = await import("./cloud");
    const paths = await photoStore.upload("flota", "zgl", [blob(), blob()]);
    expect(paths).toHaveLength(2);
    for (const p of paths) expect(p).toMatch(/^flota\/zgl\/[0-9a-f-]{36}\.jpg$/);
    expect(calls.map((c) => c.path)).toEqual(paths.map((p) => `/storage/v1/object/postoj-usterki/${p}`));
  });

  it("gdy drugie zdjęcie nie przejdzie, usuwa pierwsze i zgłasza błąd po polsku", async () => {
    const { describeError, photoStore } = await import("./cloud");
    failUpload = 2;
    const err = await photoStore.upload("flota", "zgl", [blob(), blob()]).catch((e: unknown) => e);
    expect(describeError(err)).toContain("schema.sql");
    const del = calls.find((c) => c.method === "DELETE")!;
    expect((del.body as { prefixes: string[] }).prefixes).toHaveLength(1);
  });

  it("adresy całej rozmowy bierze jednym zapytaniem i pamięta", async () => {
    const { photoStore } = await import("./cloud");
    const [a, b] = await Promise.all([photoStore.url("f/z/1.jpg"), photoStore.url("f/z/2.jpg")]);
    expect(a).toContain("https://test.supabase.co/storage/v1/object/sign/");
    expect(b).toContain("2.jpg");
    await photoStore.url("f/z/1.jpg");
    expect(calls).toHaveLength(1);
  });
});
