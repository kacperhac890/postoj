import { describe, expect, it } from "vitest";
import { defaultParams } from "./engine";
import { missingProtocols } from "./expected";
import type { Protocol } from "./protocol";
import type { Assignment, Params } from "./types";

const cars = [{ id: "v", plate: "ZS 5093L" }];
const shift = (date: string, duty: "day" | "night", driverId: string): Assignment => ({ date, duty, driverId, vehicleId: "v" });
const done = (kind: "odbior" | "zdanie", driverId: string | null, at: Date): Protocol => ({
  id: String(at.getTime()), kind, vehicleId: "v", plate: "ZS 5093L", driverId, driverName: "", mileage: 1, equipment: [],
  note: "", folder: "", photos: [], createdAt: at.toISOString(), mine: false,
});
/* Pierwszy protokół floty: od następnego dnia pilnujemy. */
const start = done("odbior", "x", new Date(2026, 11, 20, 8));
const run = (schedule: Assignment[], protocols: Protocol[], now: Date, p: Partial<Params> = {}) =>
  missingProtocols(schedule, [start, ...protocols], cars, { ...defaultParams, ...p }, now).map((m) => `${m.kind} ${m.date} ${m.duty} ${m.driverId}`);

describe("brakujące protokoły", () => {
  const plan = [shift("2026-12-27", "day", "a"), shift("2026-12-27", "night", "b"), shift("2026-12-28", "day", "a"), shift("2026-12-29", "day", "a")];

  it("odbiór i zdanie są potrzebne, gdy auto zmienia kierowcę", () => {
    expect(run(plan, [], new Date(2026, 11, 29, 12)).sort()).toEqual([
      "odbior 2026-12-27 day a",
      "odbior 2026-12-27 night b",
      "odbior 2026-12-28 day a",
      "zdanie 2026-12-27 day a",
      "zdanie 2026-12-27 night b",
    ]);
  });
  it("przy zasadzie „każda zmiana” także między dniami tej samej osoby", () => {
    const out = run(plan, [], new Date(2026, 11, 29, 12), { protocolRule: "every" });
    expect(out).toContain("zdanie 2026-12-28 day a");
    expect(out).toContain("odbior 2026-12-29 day a");
  });
  it("czeka dwie godziny od początku zmiany i przestaje po trzech dniach", () => {
    const one = [shift("2026-12-27", "night", "b")];
    expect(run(one, [], new Date(2026, 11, 27, 19, 59))).toEqual([]);
    expect(run(one, [], new Date(2026, 11, 27, 20, 0))).toEqual(["odbior 2026-12-27 night b"]);
    expect(run(one, [], new Date(2026, 11, 30, 20, 1))).toEqual([]);
    expect(run(one, [], new Date(2026, 11, 27, 20, 0), { nightStart: 19.5 })).toEqual([]);
  });
  it("liczy się własny protokół w czasie zmiany i protokół szefa floty", () => {
    const one = [shift("2026-12-27", "day", "a")];
    const now = new Date(2026, 11, 27, 12);
    expect(run(one, [done("odbior", "a", new Date(2026, 11, 27, 5, 50))], now)).toEqual([]);
    expect(run(one, [done("odbior", null, new Date(2026, 11, 27, 7))], now)).toEqual([]);
    expect(run(one, [done("odbior", "b", new Date(2026, 11, 27, 7))], now)).toHaveLength(1);
    expect(run(one, [done("zdanie", "a", new Date(2026, 11, 27, 7))], now)).toHaveLength(1);
    expect(run(one, [done("odbior", "a", new Date(2026, 11, 26, 6))], now)).toHaveLength(1);
  });
  it("milczy, gdy wyłączone, i zanim flota zacznie robić protokoły", () => {
    expect(run(plan, [], new Date(2026, 11, 29, 12), { protocolRule: "off" })).toEqual([]);
    expect(missingProtocols(plan, [], cars, defaultParams, new Date(2026, 11, 29, 12))).toEqual([]);
    expect(run([shift("2026-12-20", "day", "a")], [], new Date(2026, 11, 20, 12))).toEqual([]);
  });
});
