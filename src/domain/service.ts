import { sameCar } from "./compare";
import type { Protocol } from "./protocol";
import type { ServiceItem, Vehicle } from "./types";

/* Serwis według przebiegu. Kilometry bierzemy z ostatniego protokołu auta
   albo z ręcznego wpisu w karcie, zależnie od tego, co jest nowsze. */

/** Od tylu kilometrów przed terminem przypominamy. */
export const SOON_KM = 1000;

export const SERVICE_PRESETS = ["Olej i filtr oleju", "Filtry i regulacja LPG", "Klocki i tarcze", "Opony"];

export interface Mileage {
  km: number;
  at: string;
  /** Skąd wiemy: z protokołu czy z karty auta. */
  from: "protocol" | "card";
}

const ofCar = (list: Protocol[], v: Pick<Vehicle, "id" | "plate">) =>
  list.filter((p) => sameCar(p, { vehicleId: v.id, plate: v.plate })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** `known`: ostatni przebieg z bazy, gdy protokół auta nie mieści się na wczytanej liście. */
export function mileageOf(
  v: Pick<Vehicle, "id" | "plate" | "odometer" | "odometerAt">,
  list: Protocol[],
  known?: { km: number; at: string },
): Mileage | null {
  const last = ofCar(list, v)[0];
  const all: Mileage[] = [];
  if (last) all.push({ km: last.mileage, at: last.createdAt, from: "protocol" });
  if (known) all.push({ ...known, from: "protocol" });
  if (v.odometer !== null) all.push({ km: v.odometer, at: v.odometerAt, from: "card" });
  /* Przy tym samym czasie wygrywa pierwszy, czyli lista: ma już poprawki szefa floty. */
  return all.reduce<Mileage | null>((best, m) => (best === null || m.at > best.at ? m : best), null);
}

/** Ile auto robi dziennie: z protokołów z ostatnich 60 dni, jeśli obejmują choć tydzień. */
export function kmPerDay(v: Pick<Vehicle, "id" | "plate">, list: Protocol[]): number | null {
  const own = ofCar(list, v);
  if (own.length < 2) return null;
  const last = own[0];
  const t = new Date(last.createdAt).getTime();
  const first = own.filter((p) => t - new Date(p.createdAt).getTime() <= 60 * 86_400_000).at(-1)!;
  const days = (t - new Date(first.createdAt).getTime()) / 86_400_000;
  const km = last.mileage - first.mileage;
  return days >= 7 && km > 0 ? km / days : null;
}

export interface ServiceState {
  item: ServiceItem;
  /** Przebieg, przy którym wypada następny serwis. */
  dueKm: number;
  /** Ile zostało. Ujemne: po terminie. */
  left: number;
  /** Za ile dni mniej więcej, gdy znamy tempo jazdy. */
  days: number | null;
  level: "ok" | "soon" | "due";
}

/** Pozycje serwisu od najpilniejszej. */
export function serviceStates(v: Pick<Vehicle, "service">, km: number | null, perDay: number | null = null): ServiceState[] {
  if (km === null) return [];
  return v.service
    .filter((item) => item.everyKm > 0)
    .map((item) => {
      const dueKm = item.lastKm + item.everyKm;
      const left = dueKm - km;
      const level: ServiceState["level"] = left <= 0 ? "due" : left <= SOON_KM ? "soon" : "ok";
      return { item, dueKm, left, days: perDay && left > 0 ? Math.max(1, Math.round(left / perDay)) : null, level };
    })
    .sort((a, b) => a.left - b.left);
}
