import { EQUIPMENT, SHOTS, plateKey } from "./protocol";
import type { Protocol, Slot } from "./protocol";

/* Porównanie dwóch protokołów tego samego auta: co zmieniło się między nimi. */

export interface Comparison {
  before: Protocol;
  after: Protocol;
  /** Różnica przebiegu. Ujemna: ktoś źle przepisał licznik. */
  km: number;
  /** Ile czasu minęło, w milisekundach. */
  ms: number;
  /** Wyposażenie, które było, a już go nie ma, i odwrotnie. */
  lost: string[];
  found: string[];
  /** Brakowało już wcześniej i dalej brakuje. */
  still: string[];
  /** Te same ujęcia obok siebie, licznik na końcu. */
  shots: Array<{ slot: Slot; label: string; before: string | null; after: string | null }>;
  /** Dodatkowe zdjęcia z każdego protokołu, bez pary. */
  extraBefore: string[];
  extraAfter: string[];
}

export const sameCar = (a: Pick<Protocol, "vehicleId" | "plate">, b: Pick<Protocol, "vehicleId" | "plate">) =>
  plateKey(a.plate) === plateKey(b.plate) || (a.vehicleId !== null && a.vehicleId === b.vehicleId);

const sameDriver = (a: Protocol, b: Protocol) =>
  a.driverId && b.driverId ? a.driverId === b.driverId : a.driverName === b.driverName;

export function compareProtocols(x: Protocol, y: Protocol): Comparison {
  const [before, after] = x.createdAt <= y.createdAt ? [x, y] : [y, x];
  const names = (test: (key: (typeof EQUIPMENT)[number]["key"]) => boolean) =>
    EQUIPMENT.filter((e) => test(e.key)).map((e) => e.label);
  const had = (k: (typeof EQUIPMENT)[number]["key"]) => before.equipment.includes(k);
  const has = (k: (typeof EQUIPMENT)[number]["key"]) => after.equipment.includes(k);
  const src = (p: Protocol, slot: Slot) => p.photos.find((f) => f.slot === slot)?.src ?? null;
  const extra = (p: Protocol) => p.photos.filter((f) => f.slot.startsWith("dodatkowe")).map((f) => f.src);
  return {
    before,
    after,
    km: after.mileage - before.mileage,
    ms: new Date(after.createdAt).getTime() - new Date(before.createdAt).getTime(),
    lost: names((k) => had(k) && !has(k)),
    found: names((k) => !had(k) && has(k)),
    still: names((k) => !had(k) && !has(k)),
    shots: SHOTS.map((s) => ({ slot: s.slot, label: s.label, before: src(before, s.slot), after: src(after, s.slot) })),
    extraBefore: extra(before),
    extraAfter: extra(after),
  };
}

/** Inne protokoły tego auta, od najnowszego. */
export const carProtocols = (list: Protocol[], p: Protocol) =>
  list.filter((q) => q.id !== p.id && sameCar(q, p)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** Z czym porównać na początek: zdanie z odbiorem tej samej osoby, a poza tym
    z poprzednim protokołem auta. Najstarszy protokół: z następnym. */
export function defaultPair(list: Protocol[], p: Protocol): Protocol | null {
  const others = carProtocols(list, p);
  const earlier = others.filter((q) => q.createdAt < p.createdAt);
  if (p.kind === "zdanie") {
    const own = earlier.find((q) => sameDriver(q, p));
    if (own?.kind === "odbior") return own;
  }
  return earlier[0] ?? others.at(-1) ?? null;
}
