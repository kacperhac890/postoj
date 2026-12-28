import { settle } from "./engine";
import { num1 } from "./format";
import { driverWeeks, inWeek } from "./schedule";
import type { Assignment, Entry, Params, Vehicle } from "./types";

/* ==================================================================
   OBŁOŻENIE AUT I KONTROLA ROZLICZEŃ

   Obłożenie auta to czas, na który auto ma w grafiku kierowcę:
   obsadzone zmiany razy długość zmiany. Nie zależy od tego, czy
   rozliczenia tygodnia są już wpisane, i nie przypisuje godzin całego
   tygodnia kierowcy do jednego auta.

   Godziny online z rozliczeń (z aplikacji) to osobna miara: ile z tego
   czasu kierowca faktycznie był dostępny dla pasażerów. Rozdzielamy je
   na auta według zmian kierowcy w grafiku.
   ================================================================== */

/** Zmian w tygodniu na jedno auto: 7 dniówek i 7 nocek. */
export const SHIFTS_PER_WEEK = 14;

export interface CarWeek {
  vehicleId: string;
  day: number;
  night: number;
  /** Obsadzone zmiany. */
  shifts: number;
  /** Godziny z grafiku: zmiany razy długość zmiany. */
  planned: number;
  /** Godziny online z rozliczeń przypadające na to auto. */
  online: number;
  /** Ilu różnych kierowców jeździło tym autem. */
  crew: number;
  /** Czy którekolwiek rozliczenie ma godziny online na tym aucie. */
  settled: boolean;
}

/** Godziny online z rozliczeń rozdzielone na auta proporcjonalnie do zmian
    kierowcy w grafiku. Kierowca bez zmian w grafiku: całość na auto z rozliczenia. */
export function onlineByCar(entries: Entry[], list: Assignment[], week: string): Map<string, number> {
  const worked = driverWeeks(list, week);
  const out = new Map<string, number>();
  const add = (id: string, h: number) => out.set(id, (out.get(id) ?? 0) + h);
  for (const e of entries) {
    if (e.week !== week || !(e.hours > 0)) continue;
    const w = worked.get(e.driverId);
    if (w && w.total > 0) for (const c of w.cars) add(c.vehicleId, (e.hours * c.count) / w.total);
    else if (e.vehicleId) add(e.vehicleId, e.hours);
  }
  return out;
}

/** Obłożenie każdego auta w tygodniu: z grafiku i z rozliczeń. */
export function carWeeks(
  vehicles: Vehicle[],
  list: Assignment[],
  entries: Entry[],
  week: string,
  shiftHours: number,
): CarWeek[] {
  const plan = new Map<string, { day: number; night: number; crew: Set<string> }>();
  for (const a of inWeek(list, week)) {
    const p = plan.get(a.vehicleId) ?? { day: 0, night: 0, crew: new Set<string>() };
    p[a.duty] += 1;
    p.crew.add(a.driverId);
    plan.set(a.vehicleId, p);
  }
  const online = onlineByCar(entries, list, week);
  const len = shiftHours > 0 ? shiftHours : 12;
  return vehicles.map((v) => {
    const p = plan.get(v.id);
    const shifts = (p?.day ?? 0) + (p?.night ?? 0);
    return {
      vehicleId: v.id,
      day: p?.day ?? 0,
      night: p?.night ?? 0,
      shifts,
      planned: shifts * len,
      online: online.get(v.id) ?? 0,
      crew: p?.crew.size ?? 0,
      settled: online.has(v.id),
    };
  });
}

export interface FleetOccupancy {
  /** Auta liczone do obłożenia: jeżdżące albo mające zmiany w grafiku. */
  cars: number;
  shifts: number;
  planned: number;
  online: number;
  /** Średnio godzin z grafiku na auto. */
  plannedPerCar: number;
  /** Obłożenie: obsadzone zmiany do wszystkich możliwych (14 na auto). */
  occupancy: number;
  /** Średnio godzin online z rozliczeń na auto. Null, gdy brak rozliczeń. */
  onlinePerCar: number | null;
  /** Godziny online do godzin z grafiku na rozliczonych autach. Null, gdy brak rozliczeń. */
  onlineShare: number | null;
  /** Auta jeżdżące obsadzone w mniej niż 60% zmian. */
  low: number;
}

/** Próg niskiego obłożenia: mniej niż 60% zmian tygodnia. */
export const LOW_OCCUPANCY = 0.6;

export function fleetOccupancy(rows: CarWeek[], vehicles: Vehicle[]): FleetOccupancy {
  const status = new Map(vehicles.map((v) => [v.id, v.status]));
  const counted = rows.filter((r) => status.get(r.vehicleId) === "active" || r.shifts > 0);
  const sum = (pick: (r: CarWeek) => number) => counted.reduce((s, r) => s + pick(r), 0);
  const planned = sum((r) => r.planned);
  const online = sum((r) => r.online);
  const shifts = sum((r) => r.shifts);
  const settled = counted.filter((r) => r.settled);
  const settledPlan = settled.reduce((s, r) => s + r.planned, 0);
  return {
    cars: counted.length,
    shifts,
    planned,
    online,
    plannedPerCar: counted.length > 0 ? planned / counted.length : 0,
    occupancy: counted.length > 0 ? shifts / (counted.length * SHIFTS_PER_WEEK) : 0,
    onlinePerCar: settled.length > 0 ? online / counted.length : null,
    onlineShare: settledPlan > 0 ? online / settledPlan : null,
    low: counted.filter((r) => status.get(r.vehicleId) === "active" && r.shifts < SHIFTS_PER_WEEK * LOW_OCCUPANCY).length,
  };
}

/* ------------------------------------------------------------------
   Kontrola rozliczenia kierowcy na tle grafiku
   ------------------------------------------------------------------ */

export interface DriverPlan {
  shifts: number;
  day: number;
  night: number;
  /** Godziny zmian z grafiku. */
  hours: number;
  /** Auta z liczbą zmian, od najczęstszego. */
  cars: Array<{ vehicleId: string; count: number }>;
}

export function driverPlan(list: Assignment[], week: string, driverId: string, shiftHours: number): DriverPlan {
  const w = driverWeeks(list, week).get(driverId);
  const len = shiftHours > 0 ? shiftHours : 12;
  if (!w) return { shifts: 0, day: 0, night: 0, hours: 0, cars: [] };
  return { shifts: w.total, day: w.day, night: w.night, hours: w.total * len, cars: w.cars };
}

export type CheckKind =
  | "no-schedule"
  | "over-plan"
  | "under-plan"
  | "revenue-no-hours"
  | "hours-no-revenue"
  | "odd-rate"
  | "odd-trips"
  | "other-car"
  | "mixed-modes"
  | "no-acceptance"
  | "top-up";

export interface Check {
  kind: CheckKind;
  /** warn: prawdopodobny błąd w danych; info: do wiadomości. */
  level: "warn" | "info";
  text: string;
  /** Auto do podstawienia jednym kliknięciem (other-car). */
  vehicleId?: string;
}

/** Granice zdrowego rozsądku dla stawki netto na godzinę online. */
const RATE_MIN = 15;
const RATE_MAX = 150;
/** Więcej kursów na godzinę online wygląda na pomyłkę w danych. */
const TRIPS_PER_HOUR_MAX = 4;

/**
 * Co w rozliczeniu nie zgadza się z grafikiem albo samo ze sobą.
 * Nic nie blokuje zapisu: to podpowiedzi, które pokazujemy przy wpisywaniu.
 */
export function checkEntry(
  e: Entry,
  plan: DriverPlan,
  vehicles: Vehicle[],
  params: Params,
  plate: (id: string) => string,
): Check[] {
  const out: Check[] = [];
  const touched = e.revenue > 0 || e.hours > 0 || e.trips > 0;

  if (plan.shifts === 0) {
    if (touched)
      out.push({
        kind: "no-schedule",
        level: "warn",
        text: "Kierowca nie ma w tym tygodniu zmian w grafiku, więc te godziny nie wejdą do obłożenia żadnego auta. Dopisz zmiany w grafiku.",
      });
  } else if (e.hours > 0) {
    if (e.hours > plan.hours * 1.1 + 0.5)
      out.push({
        kind: "over-plan",
        level: "warn",
        text: `Godzin online (${num1(e.hours)} h) jest więcej niż czasu zmian w grafiku (${num1(plan.hours)} h z ${plan.shifts} ${
          plan.shifts === 1 ? "zmiany" : "zmian"
        }). Kierowca jeździł poza grafikiem albo godziny są wpisane błędnie.`,
      });
    else if (e.hours < plan.hours * 0.5)
      out.push({
        kind: "under-plan",
        level: "info",
        text: `Online tylko ${Math.round((e.hours / plan.hours) * 100)}% czasu zmian z grafiku (${num1(e.hours)} z ${num1(plan.hours)} h).`,
      });
  }

  if (e.revenue > 0 && !(e.hours > 0))
    out.push({
      kind: "revenue-no-hours",
      level: "warn",
      text: "Jest utarg, a brak godzin online. Bez godzin nie policzy się stawka na godzinę, dopłata do minimum ani szacunek paliwa.",
    });
  if (e.hours > 0 && !(e.revenue > 0) && !e.owner)
    out.push({ kind: "hours-no-revenue", level: "warn", text: "Są godziny online, a utarg wynosi zero." });

  if (e.hours >= 5 && e.revenue > 0) {
    const rate = e.revenue / e.hours;
    if (rate < RATE_MIN || rate > RATE_MAX)
      out.push({
        kind: "odd-rate",
        level: "warn",
        text: `Nietypowa stawka: ${num1(rate)} zł na godzinę. Sprawdź, czy utarg jest netto po prowizji i za cały tydzień.`,
      });
  }
  if (e.hours > 0 && e.trips / e.hours > TRIPS_PER_HOUR_MAX)
    out.push({
      kind: "odd-trips",
      level: "warn",
      text: `${num1(e.trips / e.hours)} kursu na godzinę online to bardzo dużo. Sprawdź liczbę kursów i godziny.`,
    });

  if (e.bonusRule === "acceptance" && e.acceptance === null && touched && !e.owner && (e.mode === "rental" || e.rate === null))
    out.push({
      kind: "no-acceptance",
      level: "warn",
      text: `Brak wskaźnika akceptacji. Bez niego ${
        e.mode === "rental" ? "czynsz liczy się pełny" : "stawka liczy się bez bonusu"
      }, nawet jeśli kierowca miał ponad ${Math.round(params.acceptanceThreshold * 100)}%.`,
    });

  const main = plan.cars[0]?.vehicleId;
  if (main && e.vehicleId !== main)
    out.push({
      kind: "other-car",
      level: "info",
      text: `W grafiku najczęściej jeździł autem ${plate(main)} (${plan.cars[0].count} ${
        plan.cars[0].count === 1 ? "zmiana" : plan.cars[0].count < 5 ? "zmiany" : "zmian"
      }).`,
      vehicleId: main,
    });

  const modes = new Set(
    plan.cars.map((c) => vehicles.find((v) => v.id === c.vehicleId)?.mode).filter((m): m is Vehicle["mode"] => !!m),
  );
  if (modes.size > 1)
    out.push({
      kind: "mixed-modes",
      level: "info",
      text: "W tym tygodniu jeździł autami na procent i na wynajem. Rozliczenie liczy jednym sposobem, według auta wybranego powyżej.",
    });

  if (e.mode === "commission" && !e.owner && e.hours > 0) {
    const s = settle(e, params);
    if (s.topUp > 0)
      out.push({
        kind: "top-up",
        level: "info",
        text: `Procent od utargu nie pokrywa minimalnej stawki. Spółka dopłaca ${num1(s.topUp)} zł.`,
      });
  }
  return out;
}
