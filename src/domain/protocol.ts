import { num, toIso } from "./format";

/* Protokół zdania i odbioru auta: jakie zdjęcia, jakie wyposażenie i jak
   nazywają się foldery. Te same nazwy i zasady sprawdza baza (schema.sql). */

export type ProtocolKind = "odbior" | "zdanie";

export const KIND_LABEL: Record<ProtocolKind, string> = { odbior: "Odbiór", zdanie: "Zdanie" };

/* Kolejność jak przy obejściu auta dookoła, na końcu licznik. */
export const SHOTS = [
  { slot: "przod-lewy", label: "Przód, strona kierowcy", hint: "Stań przy przednim narożniku od strony kierowcy. Całe auto i tablica w kadrze." },
  { slot: "przod-prawy", label: "Przód, strona pasażera", hint: "Stań przy przednim narożniku od strony pasażera. Całe auto i tablica w kadrze." },
  { slot: "tyl-prawy", label: "Tył, strona pasażera", hint: "Stań przy tylnym narożniku od strony pasażera. Całe auto i tablica w kadrze." },
  { slot: "tyl-lewy", label: "Tył, strona kierowcy", hint: "Stań przy tylnym narożniku od strony kierowcy. Całe auto i tablica w kadrze." },
  { slot: "licznik", label: "Licznik", hint: "Włącz zapłon. Przebieg i kontrolki mają być czytelne." },
] as const;

export type RequiredSlot = (typeof SHOTS)[number]["slot"];
export type ExtraSlot = `dodatkowe-${1 | 2 | 3 | 4 | 5}`;
export type Slot = RequiredSlot | ExtraSlot;

/** Dodatkowe zdjęcia, np. rysy albo wnętrza. */
export const EXTRA_SLOTS: ExtraSlot[] = ["dodatkowe-1", "dodatkowe-2", "dodatkowe-3", "dodatkowe-4", "dodatkowe-5"];
export const ALL_SLOTS: Slot[] = [...SHOTS.map((s) => s.slot), ...EXTRA_SLOTS];

export const slotLabel = (slot: Slot): string =>
  SHOTS.find((s) => s.slot === slot)?.label ?? `Dodatkowe ${slot.slice(-1)}`;

export const EQUIPMENT = [
  { key: "kluczyk", label: "Kluczyk do pojazdu" },
  { key: "wypis", label: "Wypis z licencji" },
  { key: "lampa", label: "Lampa TAXI" },
  { key: "numery", label: "Numery boczne" },
  { key: "kamizelki", label: "Kamizelki odblaskowe" },
  { key: "apteczka", label: "Apteczka samochodowa" },
  { key: "gasnica", label: "Gaśnica" },
  { key: "trojkat", label: "Trójkąt ostrzegawczy" },
  { key: "kolo", label: "Koło zapasowe / kompresor samochodowy" },
] as const;

export type EquipmentKey = (typeof EQUIPMENT)[number]["key"];

export interface ProtocolPhoto {
  slot: Slot;
  /** Ścieżka w magazynie, a bez konta sam obraz (data:). */
  src: string;
}

/** To, co wpisuje kierowca i co szef floty może potem poprawić. */
export interface ProtocolFields {
  kind: ProtocolKind;
  plate: string;
  mileage: number;
  equipment: EquipmentKey[];
  note: string;
}

export interface Protocol extends ProtocolFields {
  id: string;
  vehicleId: string | null;
  /** Karta kierowcy. Brak (null): protokół szefa floty albo usunięty kierowca. */
  driverId?: string | null;
  driverName: string;
  folder: string;
  photos: ProtocolPhoto[];
  createdAt: string;
  mine: boolean;
  /** Ostatnia poprawka szefa floty i to, co było wpisane na początku. */
  editedAt?: string | null;
  original?: ProtocolFields | null;
}

export const fieldsOf = ({ kind, plate, mileage, equipment, note }: ProtocolFields): ProtocolFields => ({
  kind,
  plate,
  mileage,
  equipment,
  note,
});

/** Czym poprawiony protokół różni się od pierwszego wpisu. */
export function corrections(p: Protocol): string[] {
  const o = p.original;
  if (!o) return [];
  const names = (from: readonly string[], without: readonly string[]) =>
    EQUIPMENT.filter((e) => from.includes(e.key) && !without.includes(e.key))
      .map((e) => e.label)
      .join(", ");
  const added = names(p.equipment, o.equipment);
  const removed = names(o.equipment, p.equipment);
  return [
    ...(o.kind !== p.kind ? [`Rodzaj: było ${KIND_LABEL[o.kind].toLowerCase()}`] : []),
    ...(o.plate !== p.plate ? [`Auto: było ${o.plate}`] : []),
    ...(o.mileage !== p.mileage ? [`Przebieg: było ${num(o.mileage)} km`] : []),
    ...(added ? [`Zaznaczone: ${added}`] : []),
    ...(removed ? [`Odznaczone: ${removed}`] : []),
    ...(o.note !== p.note ? [o.note ? `Uwagi: było „${o.note}”` : "Uwagi: dopisane"] : []),
  ];
}

export const missingEquipment = (equipment: readonly string[]) => EQUIPMENT.filter((e) => !equipment.includes(e.key));

export const plateKey = (plate: string) => plate.toUpperCase().replace(/[^A-Z0-9]/g, "") || "AUTO";

/** Folder ze zdjęciami: numer rejestracyjny_data, np. ZS5093L_2026-12-29. */
export const folderName = (plate: string, at: Date) => `${plateKey(plate)}_${toIso(at)}`;

/** Folder po poprawieniu auta: nowa rejestracja, data protokołu bez zmian. */
export const movedFolder = (plate: string, folder: string) => `${plateKey(plate)}_${folder.slice(-10)}`;

/** Ścieżka zdjęcia po poprawieniu auta albo rodzaju. Godzina i ujęcie zostają. */
export function movedPhoto(path: string, folder: string, kind: ProtocolKind, code: string) {
  const [owner, , file] = path.split("/");
  const [time, , slot] = file.split("_");
  return `${owner}/${folder}/${time}_${kind}_${slot}_${code}.jpg`;
}

/** Nazwa pliku mówi, co na nim jest: 14-05_odbior_przod-lewy_1a2b3c4d.jpg */
export function photoFileName(kind: ProtocolKind, slot: Slot, at: Date, code: string) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(at.getHours())}-${p(at.getMinutes())}_${kind}_${slot}_${code}.jpg`;
}

/** Rodzaj zdjęcia odczytany z nazwy pliku. */
export function slotOf(path: string): Slot | null {
  const part = path.split("/").pop()?.split("_")[2];
  return ALL_SLOTS.find((s) => s === part) ?? null;
}

/** Poprzedni protokół tego samego auta, do porównania przebiegu. */
export function previousProtocol(list: Protocol[], p: Pick<Protocol, "id" | "plate" | "createdAt">): Protocol | null {
  let best: Protocol | null = null;
  for (const q of list)
    if (q.id !== p.id && plateKey(q.plate) === plateKey(p.plate) && q.createdAt < p.createdAt && (!best || q.createdAt > best.createdAt))
      best = q;
  return best;
}

/** Najwyższy znany przebieg auta z protokołów. */
export const lastMileage = (list: Protocol[], plate: string): number | null => {
  const all = list.filter((p) => plateKey(p.plate) === plateKey(plate)).map((p) => p.mileage);
  return all.length ? Math.max(...all) : null;
};

const stamp = new Intl.DateTimeFormat("pl-PL", { dateStyle: "long", timeStyle: "short" });

/** Opis protokołu do pliku obok zdjęć w pobranym folderze. */
export function protocolText(p: Protocol): string {
  return [
    `Protokół: ${KIND_LABEL[p.kind].toLowerCase()} auta`,
    `Auto: ${p.plate}`,
    `Wypełnił(a): ${p.driverName}`,
    `Data: ${stamp.format(new Date(p.createdAt))}`,
    `Przebieg: ${p.mileage} km`,
    "",
    "Wyposażenie:",
    ...EQUIPMENT.map((e) => `[${p.equipment.includes(e.key) ? "x" : " "}] ${e.label}`),
    ...(p.note ? ["", "Uwagi:", p.note] : []),
    ...(p.editedAt
      ? ["", `Poprawione przez szefa floty: ${stamp.format(new Date(p.editedAt))}`, ...corrections(p).map((c) => `- ${c}`)]
      : []),
    "",
  ].join("\r\n");
}
