import { describe, expect, it } from "vitest";
import { defaultParams } from "./engine";
import { carWeeks, checkEntry, driverPlan, fleetOccupancy, onlineByCar } from "./occupancy";
import type { Assignment, Entry, Vehicle } from "./types";

const car = (id: string, over: Partial<Vehicle> = {}): Vehicle =>
  ({ id, plate: id.toUpperCase(), model: "", year: 2024, mode: "commission", leaseNet: 0, insurance: 0, serviceGross: 0, status: "active", inspectionDue: "", insuranceDue: "", prep: {}, ...over }) as unknown as Vehicle;

const a = (date: string, vehicleId: string, duty: "day" | "night", driverId: string): Assignment => ({
  date,
  vehicleId,
  duty,
  driverId,
});

const entry = (over: Partial<Entry>): Entry => ({
  id: "e",
  driverId: "d1",
  week: "2026-W47",
  mode: "commission",
  student: true,
  owner: false,
  rate: null,
  bonusRule: "trips",
  acceptance: null,
  vehicleId: "v1",
  fuelGross: null,
  revenue: 0,
  hours: 0,
  trips: 0,
  bonus: 0,
  deduction: 0,
  paid: false,
  ...over,
});

const W = "2026-W47";
const schedule = [
  a("2026-11-16", "v1", "day", "d1"),
  a("2026-11-17", "v1", "day", "d1"),
  a("2026-11-18", "v2", "night", "d1"),
  a("2026-11-16", "v1", "night", "d2"),
  a("2026-11-23", "v1", "day", "d1"), // następny tydzień
];

describe("obłożenie aut", () => {
  it("liczy obłożenie z grafiku, także bez żadnego rozliczenia", () => {
    const rows = carWeeks([car("v1"), car("v2"), car("v3")], schedule, [], W, 12);
    const byId = new Map(rows.map((r) => [r.vehicleId, r]));
    expect(byId.get("v1")).toMatchObject({ shifts: 3, day: 2, night: 1, planned: 36, crew: 2, online: 0, settled: false });
    expect(byId.get("v2")).toMatchObject({ shifts: 1, planned: 12 });
    expect(byId.get("v3")).toMatchObject({ shifts: 0, planned: 0 });
  });

  it("rozdziela godziny online kierowcy na auta według zmian w grafiku", () => {
    const online = onlineByCar([entry({ hours: 30, vehicleId: "v1" })], schedule, W);
    expect(online.get("v1")).toBeCloseTo(20);
    expect(online.get("v2")).toBeCloseTo(10);
  });

  it("kierowca bez grafiku: godziny idą na auto z rozliczenia", () => {
    const online = onlineByCar([entry({ driverId: "x", hours: 15, vehicleId: "v3" })], schedule, W);
    expect(online.get("v3")).toBe(15);
  });

  it("podsumowuje flotę: auta w serwisie bez zmian nie zaniżają średniej", () => {
    const vehicles = [car("v1"), car("v2"), car("v3", { status: "service" })];
    const rows = carWeeks(vehicles, schedule, [entry({ hours: 30 })], W, 12);
    const f = fleetOccupancy(rows, vehicles);
    expect(f.cars).toBe(2);
    expect(f.planned).toBe(48);
    expect(f.plannedPerCar).toBe(24);
    expect(f.occupancy).toBeCloseTo(4 / 28);
    expect(f.onlinePerCar).toBeCloseTo(15);
    expect(f.onlineShare).toBeCloseTo(30 / 48);
    expect(f.low).toBe(2);
  });
});

describe("kontrola rozliczenia", () => {
  const vehicles = [car("v1"), car("v2")];
  const plate = (id: string) => id.toUpperCase();
  const plan = driverPlan(schedule, W, "d1", 12);
  const kinds = (e: Entry, p = plan) => checkEntry(e, p, vehicles, defaultParams, plate).map((c) => c.kind);

  it("plan kierowcy z grafiku", () => {
    expect(plan).toMatchObject({ shifts: 3, day: 2, night: 1, hours: 36 });
    expect(plan.cars[0].vehicleId).toBe("v1");
  });

  it("czyste rozliczenie nie ma ostrzeżeń", () => {
    expect(kinds(entry({ revenue: 2200, hours: 32, trips: 40 }))).toEqual([]);
  });

  it("więcej godzin online niż czasu zmian", () => {
    expect(kinds(entry({ revenue: 3000, hours: 50, trips: 60 }))).toContain("over-plan");
  });

  it("mało godzin online na tle grafiku", () => {
    expect(kinds(entry({ revenue: 700, hours: 12, trips: 15 }))).toContain("under-plan");
  });

  it("brak zmian w grafiku", () => {
    const none = driverPlan(schedule, W, "nikt", 12);
    expect(kinds(entry({ revenue: 900, hours: 16, trips: 20 }), none)).toContain("no-schedule");
    expect(kinds(entry({}), none)).toEqual([]);
  });

  it("utarg bez godzin i nietypowa stawka", () => {
    expect(kinds(entry({ revenue: 900, hours: 0 }))).toContain("revenue-no-hours");
    expect(kinds(entry({ revenue: 9000, hours: 30, trips: 40 }))).toContain("odd-rate");
    expect(kinds(entry({ revenue: 1800, hours: 30, trips: 200 }))).toContain("odd-trips");
  });

  it("podpowiada auto z grafiku i zauważa mieszane tryby", () => {
    const checks = checkEntry(entry({ vehicleId: "v2", revenue: 1800, hours: 32, trips: 40 }), plan, vehicles, defaultParams, plate);
    expect(checks.find((c) => c.kind === "other-car")?.vehicleId).toBe("v1");
    const mixed = [car("v1"), car("v2", { mode: "rental" })];
    expect(checkEntry(entry({ revenue: 1800, hours: 32, trips: 40 }), plan, mixed, defaultParams, plate).map((c) => c.kind)).toContain(
      "mixed-modes",
    );
  });

  it("dopłata do minimum jako informacja", () => {
    expect(kinds(entry({ revenue: 900, hours: 34, trips: 30 }))).toContain("top-up");
  });
});
