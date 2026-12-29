import { describe, expect, it } from "vitest";
import { compareProtocols, defaultPair } from "./compare";
import type { Protocol } from "./protocol";

const make = (p: Partial<Protocol>): Protocol => ({
  id: "a", kind: "odbior", vehicleId: "v", plate: "ZS 5093L", driverId: "d1", driverName: "Jan", mileage: 1000,
  equipment: ["kluczyk", "gasnica"], note: "", folder: "", photos: [], createdAt: "2026-12-29T08:00:00.000Z", mine: true, ...p,
});

describe("porównanie protokołów", () => {
  const before = make({ photos: [{ slot: "licznik", src: "l1" }, { slot: "dodatkowe-1", src: "x" }] });
  const after = make({ id: "b", kind: "zdanie", mileage: 1240, equipment: ["kluczyk", "lampa"], createdAt: "2026-12-29T20:00:00.000Z", photos: [{ slot: "licznik", src: "l2" }] });

  it("kolejność wynika z czasu, nie z tego, który protokół jest otwarty", () => {
    for (const c of [compareProtocols(before, after), compareProtocols(after, before)]) {
      expect(c.before.id).toBe("a");
      expect(c.km).toBe(240);
      expect(c.ms).toBe(12 * 3_600_000);
      expect(c.lost).toEqual(["Gaśnica"]);
      expect(c.found).toEqual(["Lampa TAXI"]);
      expect(c.still).toHaveLength(6);
      expect(c.shots).toHaveLength(5);
      expect(c.shots.at(-1)).toMatchObject({ slot: "licznik", before: "l1", after: "l2" });
      expect(c.shots[0].before).toBeNull();
      expect(c.extraBefore).toEqual(["x"]);
    }
  });

  it("zdanie porównuje z odbiorem tej samej osoby, odbiór z poprzednim protokołem", () => {
    const boss = make({ id: "s", driverId: null, driverName: "Szef floty", createdAt: "2026-12-29T15:00:00.000Z" });
    const other = make({ id: "o", vehicleId: "w", plate: "GD 1", createdAt: "2026-12-29T19:00:00.000Z" });
    const next = make({ id: "n", driverId: "d2", createdAt: "2026-12-29T21:00:00.000Z" });
    const list = [next, after, other, boss, before];
    expect(defaultPair(list, after)?.id).toBe("a");
    expect(defaultPair(list, next)?.id).toBe("b");
    expect(defaultPair(list, before)?.id).toBe("s");
    expect(defaultPair(list, other)).toBeNull();
  });

  it("kolejne zdanie bez własnego odbioru bierze ostatni protokół auta", () => {
    const again = make({ id: "z", kind: "zdanie", createdAt: "2026-12-30T20:00:00.000Z" });
    const foreign = make({ id: "f", driverId: "d2", createdAt: "2026-12-30T08:00:00.000Z" });
    expect(defaultPair([again, foreign, after, before], again)?.id).toBe("f");
  });
});
