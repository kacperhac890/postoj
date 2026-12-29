import { toIso } from "./format";
import { driverWeeks, weekDates } from "./schedule";
import type { Assignment, Driver, Entry, Mode, PrepKey, Vehicle } from "./types";
import { currentWeek, shiftWeek } from "./week";

/* Dane przykładowe. Wymyślone, oznaczone w aplikacji i usuwalne jednym
   przyciskiem. Służą tylko temu, żeby dało się obejrzeć wszystkie ekrany. */

/* Deterministyczny generator: przykładowe liczby nie skaczą przy odświeżeniu. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const inDays = (today: Date, days: number) => {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
  return toIso(d);
};

const ready: Record<PrepKey, boolean> = {
  inspection: true,
  registration: true,
  marking: true,
  extract: true,
  meter: true,
};

export interface FleetData {
  vehicles: Vehicle[];
  drivers: Driver[];
  entries: Entry[];
  schedule: Assignment[];
}

export function demoData(today = new Date()): FleetData {
  const car = (
    n: number,
    plate: string,
    mode: Mode,
    leaseNet: number,
    over: Partial<Vehicle> = {},
  ): Vehicle => ({
    id: `demo-v${n}`,
    plate,
    model: "Toyota Corolla LPG",
    year: 2024,
    mode,
    leaseNet,
    insurance: 550,
    serviceGross: 400,
    status: "active",
    inspectionDue: inDays(today, 120 + n * 23),
    insuranceDue: inDays(today, 200 + n * 17),
    prep: ready,
    /* Różne przebiegi, żeby było widać auta przed serwisem i po terminie. */
    service: [
      { id: `demo-s${n}a`, name: "Olej i filtr oleju", everyKm: 10_000, lastKm: 60_000 + n * 7_000 },
      { id: `demo-s${n}b`, name: "Filtry i regulacja LPG", everyKm: 20_000, lastKm: 55_000 + n * 7_000 },
    ],
    odometer: 60_000 + n * 7_000 + ([0, 4_200, 9_350, 6_100, 10_240][n % 5] ?? 0),
    odometerAt: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 12).toISOString(),
    ...over,
  });

  const vehicles: Vehicle[] = [
    car(1, "ZS 4127K", "commission", 850, { year: 2023 }),
    car(2, "ZS 5093L", "commission", 1100, { insuranceDue: inDays(today, 21) }),
    car(3, "ZS 6310M", "commission", 1100),
    car(4, "ZS 7754N", "commission", 1100, { inspectionDue: inDays(today, 9) }),
    car(5, "ZS 8126P", "commission", 1100),
    car(6, "ZS 8490S", "commission", 1100, { year: 2025 }),
    car(7, "ZS 9048R", "rental", 1100),
    car(8, "ZS 9215U", "rental", 1100, { year: 2025 }),
    car(9, "ZS 9677W", "rental", 1100, { year: 2025 }),
    car(10, "ZS 0375T", "commission", 1100, {
      year: 2025,
      status: "idle",
      prep: { inspection: true, registration: true, marking: false, extract: false, meter: false },
    }),
  ];

  /* Na którym aucie kierowca zwykle jeździ. Tylko do ułożenia przykładowego
     grafiku: w aplikacji kierowca nie ma stałego auta. */
  const home = new Map<string, string>();
  const person = (
    n: number,
    name: string,
    student: boolean,
    vehicle: number | null,
    shift: Driver["shift"],
    active = true,
    rate: number | null = null,
  ): Driver => {
    if (vehicle) home.set(`demo-d${n}`, `demo-v${vehicle}`);
    return { id: `demo-d${n}`, name, phone: "", email: "", student, shift, active, owner: false, rate };
  };

  const drivers: Driver[] = [
    person(1, "Marta W.", true, 1, "day"),
    /* Doświadczony kierowca z wynegocjowanym własnym procentem. */
    person(2, "Igor M.", false, 1, "night", true, 0.5),
    person(3, "Oliwia P.", true, 2, "day"),
    person(4, "Kuba S.", true, 2, "night"),
    person(5, "Tomasz K.", false, 3, "day"),
    person(6, "Natalia D.", true, 3, "night"),
    person(7, "Wiktor B.", true, 4, "day"),
    person(8, "Paweł Z.", false, 4, "night"),
    person(9, "Zuzanna F.", true, 5, "day"),
    person(10, "Filip N.", true, 5, "night"),
    person(11, "Ewa J.", false, 6, "day"),
    person(12, "Bartek O.", true, 6, "night"),
    person(13, "Daria L.", false, 7, "flex"),
    person(14, "Marek G.", false, 8, "flex"),
    person(15, "Roman T.", false, 9, "flex"),
    person(16, "Julia R.", true, null, "flex"),
    person(17, "Adam C.", false, null, "day", false),
  ];

  const rand = mulberry32(20261116);
  const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
  const half = (v: number) => Math.round(v * 2) / 2;

  const entries: Entry[] = [];
  const thisWeek = currentWeek();
  const WEEKS = 8;

  for (let back = WEEKS; back >= 1; back -= 1) {
    const week = shiftWeek(thisWeek, -back);
    /* Tygodnie nie są równe: pogoda, wydarzenia w mieście, święta. */
    const season = between(0.86, 1.06);
    drivers.forEach((d, index) => {
      const vehicleId = home.get(d.id);
      if (!vehicleId || !d.active) return;
      const vehicle = vehicles.find((v) => v.id === vehicleId);
      if (!vehicle) return;

      const rental = vehicle.mode === "rental";
      const hours = half(rental ? between(46, 60) : between(35, 43));
      const rate = (rental ? between(52, 62) : between(50, 62)) * season;
      const trips = Math.round(hours * between(2.7, 3.6));
      /* Ostatni tydzień: jedno rozliczenie jeszcze niewpisane, część niewypłacona. */
      if (back === 1 && index === 7) return;

      entries.push({
        id: `demo-e${back}-${d.id}`,
        driverId: d.id,
        week,
        mode: vehicle.mode,
        student: d.student,
        owner: false,
        rate: d.rate,
        /* Ostatnie trzy tygodnie już według nowych zasad Bolta: akceptacja. */
        bonusRule: back <= 3 ? "acceptance" : "trips",
        acceptance: back <= 3 ? 0.48 + ((index * 37 + back * 13) % 47) / 100 : null,
        fuelGross: null,
        vehicleId: vehicle.id,
        revenue: Math.round(hours * rate),
        hours,
        trips,
        bonus: 0,
        deduction: back === 2 && index === 4 ? 150 : 0,
        paid: back > 1 || index < 3,
      });
    });
  }

  /* Grafik od ośmiu tygodni wstecz do przyszłego tygodnia. Auto na procent:
     dniówka i nocka swoich kierowców, każdy ma jeden dzień wolny, dniówki
     zastępuje wtedy kierowca bez stałego auta. Auto na wynajem: najemca
     przez cały tydzień na dniówce. */
  const schedule: Assignment[] = [];
  const spare = "demo-d16";
  for (let back = WEEKS; back >= -1; back -= 1) {
    const dates = weekDates(shiftWeek(thisWeek, -back));
    for (const v of vehicles) {
      if (v.status !== "active") continue;
      const crew = drivers.filter((d) => d.active && home.get(d.id) === v.id);
      dates.forEach((date, day) => {
        if (v.mode === "rental") {
          if (crew[0]) schedule.push({ date, vehicleId: v.id, duty: "day", driverId: crew[0].id });
          return;
        }
        const [dayDriver, nightDriver] = crew;
        const carNo = Number(v.id.replace("demo-v", ""));
        if (dayDriver) {
          const off = (carNo + 1) % 7 === day;
          const busy = schedule.some((a) => a.date === date && a.duty === "day" && a.driverId === spare);
          if (!off) schedule.push({ date, vehicleId: v.id, duty: "day", driverId: dayDriver.id });
          else if (!busy) schedule.push({ date, vehicleId: v.id, duty: "day", driverId: spare });
        }
        if (nightDriver && (carNo + 4) % 7 !== day)
          schedule.push({ date, vehicleId: v.id, duty: "night", driverId: nightDriver.id });
      });
    }
  }

  /* Zastępczyni nie ma stałego auta: jej rozliczenia wynikają z grafiku. */
  for (let back = WEEKS; back >= 2; back -= 1) {
    const week = shiftWeek(thisWeek, -back);
    const w = driverWeeks(schedule, week).get(spare);
    if (!w) continue;
    const vehicle = vehicles.find((v) => v.id === w.cars[0].vehicleId)!;
    const hours = half(w.total * between(6.5, 8));
    entries.push({
      id: `demo-e${back}-${spare}`,
      driverId: spare,
      week,
      mode: vehicle.mode,
      student: true,
      owner: false,
      rate: null,
      bonusRule: back <= 3 ? "acceptance" : "trips",
      acceptance: back <= 3 ? 0.66 + back / 100 : null,
      fuelGross: null,
      vehicleId: vehicle.id,
      revenue: Math.round(hours * between(50, 60)),
      hours,
      trips: Math.round(hours * between(2.7, 3.4)),
      bonus: 0,
      deduction: 0,
      paid: true,
    });
  }

  return { vehicles, drivers, entries, schedule };
}
