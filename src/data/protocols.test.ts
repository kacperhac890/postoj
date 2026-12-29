import { beforeEach, describe, expect, it, vi } from "vitest";
import { SHOTS } from "../domain/protocol";

/* Prawdziwy klient Supabase, podstawiona tylko sieć: sprawdzamy, co wyjdzie
   do bazy, także po zerwanym połączeniu. */

type Call = { method: string; path: string; body: Record<string, unknown> | null };
const OWNER = "aaaaaaaa-0000-4000-8000-000000000001";
const ME = "aaaaaaaa-0000-4000-8000-000000000002";
/* Ta sama zasada co w funkcji postoj_protocol_upload_ok. */
const FILE = /^[0-9a-f-]{36}\/ZS5093L_\d{4}-\d\d-\d\d\/\d\d-\d\d_odbior_(przod-lewy|przod-prawy|tyl-prawy|tyl-lewy|licznik|dodatkowe-[1-5])_[0-9a-f]{8}\.jpg$/;

/* Pierwszy import całej aplikacji trwa na wolnym komputerze kilka sekund. */
describe("wysyłanie protokołu", { timeout: 30_000 }, () => {
  const calls: Call[] = [];
  const store = "/storage/v1/object/postoj-protokoly/";
  const uploads = () => calls.filter((c) => c.method === "POST" && c.path.startsWith(store)).map((c) => c.path.slice(store.length));
  let failAt = 0;
  let lostReply = false;
  let failCopy = 0;
  let copies = 0;

  beforeEach(() => {
    vi.resetModules();
    calls.length = 0;
    failAt = 0;
    lostReply = false;
    failCopy = 0;
    copies = 0;
    vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-key");
    const memory = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, v),
      removeItem: (k: string) => void memory.delete(k),
    });
    vi.stubGlobal("window", { setTimeout, clearTimeout, location: { hash: "" } });
    let saved: Record<string, unknown> | null = null;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ method, path: url.pathname, body });
      if (method === "POST" && url.pathname.startsWith(store) && uploads().length === failAt) throw new TypeError("Failed to fetch");
      if (method === "POST" && url.pathname.endsWith("/postoj_protocols")) {
        if (saved) return Response.json({ code: "23505", message: "duplicate key" }, { status: 409 });
        saved = { ...body, created_by: ME, driver_name: "Jan", created_at: "2026-12-29T10:00:00.123456+00:00" };
        if (lostReply) throw new TypeError("Failed to fetch");
        return new Response(null, { status: 201 });
      }
      if (method === "POST" && url.pathname.endsWith("/object/copy") && ++copies === failCopy) throw new TypeError("Failed to fetch");
      if (method === "PATCH") saved = { ...saved, ...body, edited_at: "2026-12-29T11:00:00+00:00" };
      if (url.pathname.endsWith("/postoj_protocols")) return Response.json(saved ? [saved] : []);
      return Response.json({ Id: "1", Key: "k" });
    });
  });

  async function setup() {
    const { useSession } = await import("./session");
    const { useFleet } = await import("../store/useFleet");
    const m = await import("./protocols");
    useSession.setState({ mode: "cloud", phase: "ready", role: "driver", user: { id: ME, email: "x@example.com" }, fleetOwner: OWNER });
    useFleet.setState((s) => ({ vehicles: [{ ...s.vehicles[0], id: "v1", plate: "zs 5093l" }] }));
    m.startDraft("odbior", "v1");
    for (const s of SHOTS) m.setDraftPhoto(s.slot, new Blob([s.slot], { type: "image/jpeg" }));
    m.patchDraft({ mileage: "23185", equipment: ["kluczyk", "gasnica"], note: " rysa " });
    return m;
  }

  it("wysyła komplet zdjęć do folderu rejestracja_data i zapisuje protokół", async () => {
    const m = await setup();
    const id = await m.submitDraft(() => undefined);
    expect(uploads()).toHaveLength(5);
    for (const p of uploads()) expect(p).toMatch(FILE);
    const row = calls.find((c) => c.method === "POST" && c.path.endsWith("/postoj_protocols"))!.body!;
    expect(row).toMatchObject({ id, owner: OWNER, kind: "odbior", mileage: 23185, equipment: ["kluczyk", "gasnica"], note: "rysa" });
    expect(row.photos).toEqual(uploads());
    expect(uploads()[0].split("/")[1]).toBe(row.folder);
    expect(m.useDraft.getState().draft).toBeNull();
    expect(m.useProtocols.getState().list[0].photos.map((p) => p.slot)).toEqual(SHOTS.map((s) => s.slot));
  });

  it("po zerwanym połączeniu wysyła tylko brakujące zdjęcia", async () => {
    const m = await setup();
    failAt = 3;
    await expect(m.submitDraft(() => undefined)).rejects.toThrow();
    expect(m.useDraft.getState().draft?.mileage).toBe("23185");
    failAt = 0;
    await m.submitDraft(() => undefined);
    /* 2 udane, 1 zerwane, potem 3 brakujące. */
    expect(uploads()).toHaveLength(6);
  });

  it("gdy zginie tylko odpowiedź, druga próba nie tworzy drugiego protokołu", async () => {
    const m = await setup();
    lostReply = true;
    await expect(m.submitDraft(() => undefined)).rejects.toThrow();
    await m.submitDraft(() => undefined);
    expect(uploads()).toHaveLength(5);
    expect(m.useProtocols.getState().list).toHaveLength(1);
  });

  it("porzucony szkic sprząta wysłane zdjęcia, a cudzy się nie pokazuje", async () => {
    const m = await setup();
    failAt = 3;
    await expect(m.submitDraft(() => undefined)).rejects.toThrow();
    m.discardDraft();
    await new Promise((r) => setTimeout(r, 20));
    expect((calls.find((c) => c.method === "DELETE")!.body as { prefixes: string[] }).prefixes).toHaveLength(2);
    m.startDraft("odbior", "v1");
    const { useSession } = await import("./session");
    useSession.setState({ user: { id: OWNER, email: "y@example.com" } });
    expect(m.ownDraft()).toBeNull();
  });

  const removed = () => calls.filter((c) => c.method === "DELETE").flatMap((c) => (c.body as { prefixes: string[] }).prefixes);

  it("poprawka przebiegu nie rusza zdjęć", async () => {
    const m = await setup();
    await m.submitDraft(() => undefined);
    const p = m.useProtocols.getState().list[0];
    await m.correctProtocol(p, { kind: "odbior", vehicleId: "v1", mileage: 24000, equipment: [], note: "" });
    expect(copies).toBe(0);
    expect(removed()).toEqual([]);
    expect(m.useProtocols.getState().list[0]).toMatchObject({ mileage: 24000, equipment: [], photos: p.photos });
  });

  it("zmiana rodzaju kopiuje zdjęcia pod nową nazwę, a stare usuwa dopiero po zapisie", async () => {
    const m = await setup();
    await m.submitDraft(() => undefined);
    const p = m.useProtocols.getState().list[0];
    const next = await m.correctProtocol(p, { kind: "zdanie", vehicleId: "v1", mileage: 23185, equipment: [], note: "" });
    await new Promise((r) => setTimeout(r, 20));
    expect(copies).toBe(5);
    for (const x of next.photos) expect(x.src).toContain("_zdanie_");
    expect(next.photos.map((x) => x.slot)).toEqual(p.photos.map((x) => x.slot));
    expect(removed().sort()).toEqual(p.photos.map((x) => x.src).sort());
    expect(calls.findIndex((c) => c.method === "PATCH")).toBeLessThan(calls.findIndex((c) => c.method === "DELETE"));
  });

  it("przerwana poprawka zostawia stare zdjęcia i protokół bez zmian", async () => {
    const m = await setup();
    await m.submitDraft(() => undefined);
    const p = m.useProtocols.getState().list[0];
    failCopy = 3;
    await expect(m.correctProtocol(p, { kind: "zdanie", vehicleId: "v1", mileage: 1, equipment: [], note: "" })).rejects.toThrow();
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    for (const x of p.photos) expect(removed()).not.toContain(x.src);
    expect(removed()).toHaveLength(5);
    expect(m.useProtocols.getState().list[0]).toEqual(p);
  });
});
