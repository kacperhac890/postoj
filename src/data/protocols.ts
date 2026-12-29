import { create } from "zustand";
import { ALL_SLOTS, KIND_LABEL, fieldsOf, folderName, movedFolder, movedPhoto, photoFileName, protocolText, slotOf } from "../domain/protocol";
import type { EquipmentKey, Protocol, ProtocolFields, ProtocolKind, Slot } from "../domain/protocol";
import { makeZip } from "../domain/zip";
import type { ZipFile } from "../domain/zip";
import { useFleet } from "../store/useFleet";
import { describeError, protocolPhotos, supabase } from "./cloud";
import { isCloudMode } from "./issues";
import { toDataUrl } from "./photos";
import { useSession } from "./session";

/* Protokoły zdania i odbioru auta. Na koncie: tabela postoj_protocols
   i prywatny magazyn postoj-protokoly. Podpis, rejestrację i czas ustawia
   baza. Bez konta: wszystko w tej przeglądarce. */

interface ProtocolsState {
  ready: boolean;
  error: string | null;
  list: Protocol[];
  /** W bazie są jeszcze starsze protokoły. */
  more: boolean;
  /** Ostatni przebieg każdego auta z bazy (konto szefa floty). */
  mileage: Record<string, { km: number; at: string }>;
}

const empty: ProtocolsState = { ready: false, error: null, list: [], more: false, mileage: {} };
export const useProtocols = create<ProtocolsState>(() => empty);

const PAGE = 100;
const LOCAL_KEY = "postoj-protokoly-v1";

function db() {
  if (!supabase) throw new Error("Baza danych nie jest skonfigurowana.");
  return supabase;
}

type Row = {
  id: string;
  created_by: string | null;
  kind: ProtocolKind;
  vehicle_id: string | null;
  driver_id?: string | null;
  plate: string;
  driver_name: string;
  mileage: number;
  equipment: EquipmentKey[];
  note: string;
  folder: string;
  photos: string[];
  created_at: string;
  edited_at?: string | null;
  original?: ProtocolFields | null;
};

const order = (slot: Slot) => ALL_SLOTS.indexOf(slot);

const fromRow = (r: Row): Protocol => ({
  id: r.id,
  kind: r.kind,
  vehicleId: r.vehicle_id,
  plate: r.plate,
  driverId: r.driver_id ?? null,
  driverName: r.driver_name,
  mileage: r.mileage,
  equipment: r.equipment,
  note: r.note,
  folder: r.folder,
  photos: r.photos
    .flatMap((src) => {
      const slot = slotOf(src);
      return slot ? [{ slot, src }] : [];
    })
    .sort((a, b) => order(a.slot) - order(b.slot)),
  /* Jeden zapis czasu, żeby porównywanie tekstów działało także z trybem bez konta. */
  createdAt: new Date(r.created_at).toISOString(),
  editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null,
  original: r.original ?? null,
  mine: r.created_by !== null && r.created_by === useSession.getState().user?.id,
});

function readLocal(): Protocol[] {
  try {
    const d = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "[]") as unknown;
    return Array.isArray(d) ? (d as Protocol[]) : [];
  } catch {
    return [];
  }
}

function writeLocal(list: Protocol[]) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
  } catch {
    throw new Error("Zdjęcia nie mieszczą się w pamięci tej przeglądarki. Zaloguj się albo usuń starszy protokół.");
  }
  useProtocols.setState({ ready: true, error: null, list, more: false });
}

const newest = (list: Protocol[]) => [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** Najnowsze protokoły. Wczytane wcześniej starsze zostają na liście. */
export async function loadProtocols() {
  if (!isCloudMode()) {
    useProtocols.setState({ ready: true, error: null, list: newest(readLocal()), more: false });
    return;
  }
  const user = useSession.getState().user?.id;
  try {
    const { data, error } = await db()
      .from("postoj_protocols")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(PAGE);
    if (error) throw error;
    /* W międzyczasie ktoś się wylogował: cudze dane nie wracają na ekran. */
    if (useSession.getState().user?.id !== user) return;
    const page = (data as Row[]).map(fromRow);
    useProtocols.setState((s) => {
      const last = page.at(-1)?.createdAt;
      const older = page.length === PAGE && last ? s.list.filter((p) => p.createdAt < last) : [];
      return { ready: true, error: null, list: [...page, ...older], more: older.length > 0 ? s.more : page.length === PAGE };
    });
  } catch (err) {
    useProtocols.setState({ ready: true, error: describeError(err) });
  }
  if (useSession.getState().role === "admin") await loadMileage(user);
}

async function loadMileage(user: string | undefined) {
  const { data } = await db().from("postoj_car_mileage").select("vehicle_id, mileage, created_at");
  if (!data || useSession.getState().user?.id !== user) return;
  const rows = data as Array<{ vehicle_id: string; mileage: number; created_at: string }>;
  useProtocols.setState({
    mileage: Object.fromEntries(rows.map((r) => [r.vehicle_id, { km: r.mileage, at: new Date(r.created_at).toISOString() }])),
  });
}

/** Protokoły jednego auta, do porównania. */
export async function loadCarProtocols(p: Protocol): Promise<Protocol[]> {
  if (!isCloudMode()) return readLocal();
  const query = db().from("postoj_protocols").select("*");
  const { data, error } = await (p.vehicleId ? query.eq("vehicle_id", p.vehicleId) : query.eq("plate", p.plate))
    .order("created_at", { ascending: false })
    .limit(PAGE);
  if (error) throw error;
  return (data as Row[]).map(fromRow);
}

export async function loadOlderProtocols() {
  const last = useProtocols.getState().list.at(-1)?.createdAt;
  if (!last || !isCloudMode()) return;
  const { data, error } = await db()
    .from("postoj_protocols")
    .select("*")
    /* Czas w bazie jest dokładniejszy niż w przeglądarce, więc bierzemy z zapasem i odsiewamy powtórki. */
    .lte("created_at", new Date(new Date(last).getTime() + 1).toISOString())
    .order("created_at", { ascending: false })
    .limit(PAGE);
  if (error) throw error;
  const page = (data as Row[]).map(fromRow);
  useProtocols.setState((s) => {
    const known = new Set(s.list.map((p) => p.id));
    return { list: newest([...s.list, ...page.filter((p) => !known.has(p.id))]), more: page.length === PAGE };
  });
}

/** Protokół otwarty z linku, którego nie ma jeszcze na liście. */
export async function loadProtocol(id: string): Promise<Protocol | null> {
  if (!isCloudMode()) return readLocal().find((p) => p.id === id) ?? null;
  const { data, error } = await db().from("postoj_protocols").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? fromRow(data as Row) : null;
}

export function resetProtocols() {
  protocolPhotos.forget();
  useProtocols.setState(empty);
}

/* ------------------------------------------------------------------
   Szkic: zostaje w pamięci, gdy kierowca przejdzie na inny ekran
   ------------------------------------------------------------------ */

export interface DraftPhoto {
  blob: Blob;
  /** Podgląd (object URL). */
  url: string;
}

export interface Draft {
  id: string;
  user: string | null;
  kind: ProtocolKind;
  vehicleId: string;
  mileage: string;
  equipment: EquipmentKey[];
  note: string;
  photos: Partial<Record<Slot, DraftPhoto>>;
}

export const useDraft = create<{ draft: Draft | null }>(() => ({ draft: null }));

/* Zdjęcia, które już dotarły do bazy. Po zerwanym połączeniu
   druga próba wysyła tylko brakujące. */
let sent = new Map<Slot, { blob: Blob; path: string; key: string }>();
let sentAt: Date | null = null;

const currentUser = () => useSession.getState().user?.id ?? null;

export function startDraft(kind: ProtocolKind, vehicleId: string): Draft {
  const draft: Draft = {
    id: crypto.randomUUID(),
    user: currentUser(),
    kind,
    vehicleId,
    mileage: "",
    equipment: [],
    note: "",
    photos: {},
  };
  useDraft.setState({ draft });
  return draft;
}

export function patchDraft(p: Partial<Omit<Draft, "id" | "user" | "photos">>) {
  useDraft.setState((s) => (s.draft ? { draft: { ...s.draft, ...p } } : s));
}

export function setDraftPhoto(slot: Slot, blob: Blob | null) {
  const { draft } = useDraft.getState();
  if (!draft) return;
  const old = draft.photos[slot];
  if (old) URL.revokeObjectURL(old.url);
  const photos = { ...draft.photos };
  if (blob) photos[slot] = { blob, url: URL.createObjectURL(blob) };
  else delete photos[slot];
  useDraft.setState({ draft: { ...draft, photos } });
}

function clearDraft() {
  for (const p of Object.values(useDraft.getState().draft?.photos ?? {})) URL.revokeObjectURL(p.url);
  useDraft.setState({ draft: null });
  sent = new Map();
  sentAt = null;
}

/** Porzucenie szkicu: wysłane już zdjęcia znikają z magazynu. */
export function discardDraft() {
  const paths = [...sent.values()].map((s) => s.path);
  clearDraft();
  if (paths.length > 0 && isCloudMode()) void protocolPhotos.remove(paths);
}

/** Szkic innego konta (wspólny telefon) nie może się pokazać. */
export function ownDraft(): Draft | null {
  const { draft } = useDraft.getState();
  if (!draft) return null;
  if (draft.user === currentUser()) return draft;
  clearDraft();
  return null;
}

export const draftTouched = (d: Draft) =>
  Object.keys(d.photos).length > 0 || d.mileage !== "" || d.equipment.length > 0 || d.note.trim() !== "";

/* ------------------------------------------------------------------
   Zapis, pobieranie, usuwanie
   ------------------------------------------------------------------ */

/** Wysyła szkic. `onProgress`: ile zdjęć z ilu już doszło. Zwraca identyfikator protokołu. */
export async function submitDraft(onProgress: (done: number, all: number) => void): Promise<string> {
  const draft = ownDraft();
  if (!draft) throw new Error("Nie ma czego wysłać. Zacznij protokół od nowa.");
  const car = useFleet.getState().vehicles.find((v) => v.id === draft.vehicleId);
  if (!car) throw new Error("Wybierz auto z listy.");
  const mileage = Number(draft.mileage);
  const slots = ALL_SLOTS.filter((s) => draft.photos[s]);

  if (!isCloudMode()) {
    const now = new Date();
    const protocol: Protocol = {
      id: draft.id,
      kind: draft.kind,
      vehicleId: car.id,
      plate: car.plate,
      driverName: "Szef floty",
      mileage,
      equipment: draft.equipment,
      note: draft.note.trim(),
      folder: folderName(car.plate, now),
      photos: await Promise.all(slots.map(async (slot) => ({ slot, src: await toDataUrl(draft.photos[slot]!.blob) }))),
      createdAt: now.toISOString(),
      mine: true,
    };
    writeLocal([protocol, ...newest(readLocal())]);
    clearDraft();
    return protocol.id;
  }

  const owner = useSession.getState().fleetOwner;
  if (!owner) throw new Error("Konto nie jest przypisane do żadnej floty.");
  /* Po godzinie przerwy zaczynamy od nowa, żeby folder miał dzisiejszą datę. */
  if (!sentAt || Date.now() - sentAt.getTime() > 3_600_000) sentAt = new Date();
  const at = sentAt;
  const folder = folderName(car.plate, at);
  const key = `${folder}|${draft.kind}|${at.getTime()}`;
  const stale: string[] = [];
  for (const [slot, s] of sent)
    if (s.key !== key || s.blob !== draft.photos[slot]?.blob) {
      stale.push(s.path);
      sent.delete(slot);
    }

  onProgress(sent.size, slots.length);
  for (const slot of slots) {
    if (sent.has(slot)) continue;
    const { blob } = draft.photos[slot]!;
    const path = `${owner}/${folder}/${photoFileName(draft.kind, slot, at, crypto.randomUUID().slice(0, 8))}`;
    await protocolPhotos.put(path, blob);
    sent.set(slot, { blob, path, key });
    onProgress(sent.size, slots.length);
  }

  const { error } = await db().from("postoj_protocols").insert({
    id: draft.id,
    owner,
    vehicle_id: car.id,
    kind: draft.kind,
    plate: car.plate,
    mileage,
    equipment: draft.equipment,
    note: draft.note.trim(),
    folder,
    photos: slots.map((s) => sent.get(s)!.path),
  });
  /* Ten sam identyfikator już jest: poprzednia próba się udała, tylko odpowiedź nie doszła. */
  if (error && !(error.code === "23505" && (await loadProtocol(draft.id)))) throw error;
  if (stale.length > 0) void protocolPhotos.remove(stale);
  clearDraft();
  await loadProtocols();
  return draft.id;
}

export interface Correction {
  kind: ProtocolKind;
  /** Puste, gdy auto zostaje bez zmian. */
  vehicleId: string | null;
  mileage: number;
  equipment: EquipmentKey[];
  note: string;
}

/**
 * Poprawka szefa floty. Po zmianie auta albo rodzaju zdjęcia dostają nowy
 * folder i nazwę: najpierw kopia, potem zapis, na końcu sprzątanie starych.
 * Przerwana w połowie nie psuje protokołu.
 */
export async function correctProtocol(p: Protocol, c: Correction): Promise<Protocol> {
  const car = c.vehicleId && c.vehicleId !== p.vehicleId ? useFleet.getState().vehicles.find((v) => v.id === c.vehicleId) : null;
  const plate = car?.plate ?? p.plate;
  const folder = car ? movedFolder(plate, p.folder) : p.folder;
  const note = c.note.trim();
  const vehicleId = car?.id ?? p.vehicleId;

  if (!isCloudMode()) {
    const next: Protocol = {
      ...p,
      kind: c.kind,
      vehicleId,
      plate,
      folder,
      mileage: c.mileage,
      equipment: c.equipment,
      note,
      editedAt: new Date().toISOString(),
      original: p.original ?? fieldsOf(p),
    };
    writeLocal(newest(readLocal().map((x) => (x.id === p.id ? next : x))));
    return next;
  }

  const old = p.photos.map((x) => x.src);
  const move = folder !== p.folder || c.kind !== p.kind;
  const photos = move ? old.map((src) => movedPhoto(src, folder, c.kind, crypto.randomUUID().slice(0, 8))) : old;
  let row: Row | undefined;
  try {
    if (move) for (const [i, src] of old.entries()) await protocolPhotos.copy(src, photos[i]);
    const { data, error } = await db()
      .from("postoj_protocols")
      .update({ kind: c.kind, vehicle_id: vehicleId, mileage: c.mileage, equipment: c.equipment, note, folder, photos })
      .eq("id", p.id)
      .select("*");
    if (error) throw error;
    row = (data as Row[])[0];
    if (!row) throw new Error("Protokół poprawia tylko szef floty.");
  } catch (err) {
    /* Mogła zginąć sama odpowiedź. Kopie usuwamy tylko wtedy, gdy na pewno nie są w użyciu. */
    if (move) {
      const now = await loadProtocol(p.id).catch(() => undefined);
      if (now && !now.photos.some((x) => photos.includes(x.src))) void protocolPhotos.remove(photos);
    }
    if (/permission denied for table/i.test((err as { message?: string })?.message ?? ""))
      throw new Error("Baza nie zna jeszcze edycji protokołów. Uruchom schema.sql w Supabase.");
    throw err;
  }
  const next = fromRow(row);
  useProtocols.setState((s) => ({ list: s.list.map((x) => (x.id === p.id ? next : x)) }));
  if (move) void protocolPhotos.remove(old);
  return next;
}

export async function deleteProtocol(p: Protocol) {
  if (!isCloudMode()) {
    writeLocal(newest(readLocal().filter((x) => x.id !== p.id)));
    return;
  }
  const { data, error } = await db().from("postoj_protocols").delete().eq("id", p.id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Protokół usuwa tylko szef floty.");
  useProtocols.setState((s) => ({ list: s.list.filter((x) => x.id !== p.id) }));
  void protocolPhotos.remove(p.photos.map((x) => x.src));
}

/** Folder jako ZIP: wszystkie protokoły tego auta z tego dnia, każdy z opisem. */
export async function downloadFolder(p: Protocol) {
  let all = [p];
  if (isCloudMode()) {
    const { data, error } = await db().from("postoj_protocols").select("*").eq("folder", p.folder).order("created_at");
    if (error) throw error;
    if (data?.length) all = (data as Row[]).map(fromRow);
  } else all = readLocal().filter((x) => x.folder === p.folder);

  const files: ZipFile[] = [];
  for (const x of all) {
    const at = new Date(x.createdAt);
    const code = x.id.slice(0, 8);
    files.push({
      name: `${p.folder}/${photoFileName(x.kind, "licznik", at, code).split("_")[0]}_protokol-${x.kind}_${code}.txt`,
      /* Znacznik na początku, żeby Notatnik pokazał polskie litery. */
      data: new TextEncoder().encode(`\uFEFF${protocolText(x)}`),
      at,
    });
    const blobs = await Promise.all(
      x.photos.map(async ({ src }) => (src.startsWith("data:") ? dataUrlToBlob(src) : await protocolPhotos.download(src))),
    );
    for (const [i, { slot, src }] of x.photos.entries())
      files.push({
        name: `${p.folder}/${src.startsWith("data:") ? photoFileName(x.kind, slot, at, code) : src.split("/").pop()!}`,
        data: new Uint8Array(await blobs[i].arrayBuffer()),
        at,
      });
  }
  const url = URL.createObjectURL(new Blob([makeZip(files)], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${p.folder}.zip`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/* Bez fetch(): zasady bezpieczeństwa strony (CSP) nie pozwalają pobierać adresów data:. */
function dataUrlToBlob(src: string): Blob {
  const raw = atob(src.slice(src.indexOf(",") + 1));
  return new Blob([Uint8Array.from(raw, (c) => c.charCodeAt(0))], { type: "image/jpeg" });
}

export const protocolTitle = (p: Protocol) => `${KIND_LABEL[p.kind]} auta ${p.plate}`;
