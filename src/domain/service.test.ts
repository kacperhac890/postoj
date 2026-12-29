import { describe, expect, it } from "vitest";
import { normVehicle } from "./normalize";
import type { Protocol } from "./protocol";
import { demoData } from "./seed";
import { kmPerDay, mileageOf, serviceStates } from "./service";
import type { Vehicle } from "./types";

const car: Vehicle = { ...demoData(new Date(2026, 11, 29)).vehicles[0], id: "v", plate: "ZS 1", odometer: null, odometerAt: "", service: [] };
const doc = (mileage: number, createdAt: string, vehicleId: string | null = "v"): Protocol => ({
  id: createdAt, kind: "odbior", vehicleId, plate: "ZS1", driverName: "", mileage, equipment: [], note: "", folder: "", photos: [], createdAt, mine: true,
});

describe("serwis według przebiegu", () => {
  it("przebieg bierze z najnowszego źródła", () => {
    const list = [doc(1000, "2026-12-01T08:00:00.000Z"), doc(3000, "2026-12-20T08:00:00.000Z", null)];
    expect(mileageOf(car, [])).toBeNull();
    expect(mileageOf(car, list)).toMatchObject({ km: 3000, from: "protocol" });
    expect(mileageOf({ ...car, odometer: 3100, odometerAt: "2026-12-21T08:00:00.000Z" }, list)).toMatchObject({ km: 3100, from: "card" });
    expect(mileageOf({ ...car, odometer: 9, odometerAt: "2026-12-02T08:00:00.000Z" }, list)?.km).toBe(3000);
    expect(mileageOf(car, [], { km: 5000, at: "2026-12-22T08:00:00.000Z" })?.km).toBe(5000);
    /* Poprawka szefa jest już na liście, a przebieg z bazy jeszcze stary. */
    expect(mileageOf(car, list, { km: 30000, at: "2026-12-20T08:00:00.000Z" })?.km).toBe(3000);
  });
  it("liczy, ile zostało, i układa od najpilniejszego", () => {
    const v = { service: [
      { id: "1", name: "Opony", everyKm: 40_000, lastKm: 0 },
      { id: "2", name: "Olej", everyKm: 10_000, lastKm: 10_200 },
      { id: "3", name: "LPG", everyKm: 5_000, lastKm: 14_000 },
      { id: "4", name: "Bez terminu", everyKm: 0, lastKm: 0 },
    ] };
    const s = serviceStates(v, 19_400, 200);
    expect(s.map((x) => [x.item.name, x.left, x.level, x.days])).toEqual([
      ["LPG", -400, "due", null], ["Olej", 800, "soon", 4], ["Opony", 20_600, "ok", 103],
    ]);
    expect(serviceStates(v, null)).toEqual([]);
  });
  it("tempo jazdy dopiero z co najmniej tygodnia", () => {
    expect(kmPerDay(car, [doc(1000, "2026-12-01T08:00:00.000Z"), doc(1500, "2026-12-03T08:00:00.000Z")])).toBeNull();
    expect(kmPerDay(car, [doc(1000, "2026-12-01T08:00:00.000Z"), doc(3000, "2026-12-11T08:00:00.000Z")])).toBe(200);
  });
  it("stare dane i uszkodzona kopia dostają puste pola", () => {
    const { service: _s, odometer: _o, odometerAt: _a, ...old } = car;
    expect(normVehicle(old as Vehicle)).toMatchObject({ service: [], odometer: null, odometerAt: "" });
    expect(normVehicle({ ...car, service: [null, { id: "x", name: "Olej", everyKm: -5, lastKm: "a" }] as never }).service).toEqual([
      { id: "x", name: "Olej", everyKm: 0, lastKm: 0 },
    ]);
  });
});
