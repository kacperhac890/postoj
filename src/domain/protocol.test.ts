import { describe, expect, it } from "vitest";
import { ALL_SLOTS, corrections, fieldsOf, folderName, lastMileage, missingEquipment, movedFolder, movedPhoto, photoFileName, previousProtocol, protocolText, slotOf } from "./protocol";
import type { Protocol } from "./protocol";
import { crc32, makeZip } from "./zip";

const at = new Date(2026, 11, 29, 9, 5);
const make = (p: Partial<Protocol>): Protocol => ({
  id: "a", kind: "odbior", vehicleId: "v", plate: "ZS 5093L", driverName: "Jan", mileage: 1000,
  equipment: ["kluczyk"], note: "", folder: "", photos: [], createdAt: "2026-12-29T08:00:00Z", mine: true, ...p,
});

describe("protokół", () => {
  it("folder to numer rejestracyjny i data", () => {
    expect(folderName("zs 5093l", at)).toBe("ZS5093L_2026-12-29");
    expect(folderName(" ", at)).toBe("AUTO_2026-12-29");
  });
  it("z nazwy pliku da się odczytać rodzaj zdjęcia", () => {
    expect(photoFileName("odbior", "przod-lewy", at, "1a2b3c4d")).toBe("09-05_odbior_przod-lewy_1a2b3c4d.jpg");
    for (const s of ALL_SLOTS) expect(slotOf(`o/f/${photoFileName("zdanie", s, at, "1a2b3c4d")}`)).toBe(s);
    expect(slotOf("o/f/kot.jpg")).toBeNull();
  });
  it("porównuje przebieg z poprzednim protokołem tego samego auta", () => {
    const now = make({ id: "c", mileage: 1300, createdAt: "2026-12-29T20:00:00Z" });
    const list = [now, make({ id: "x", plate: "GD 1", createdAt: "2026-12-29T19:00:00Z" }), make({ id: "a" }), make({ id: "b", plate: "ZS5093L", mileage: 1200, createdAt: "2026-12-29T12:00:00Z" })];
    expect(previousProtocol(list, now)?.id).toBe("b");
    expect(previousProtocol(list, list[2])).toBeNull();
    expect(lastMileage(list, "ZS5093L")).toBe(1300);
    expect(lastMileage(list, "XX 1")).toBeNull();
  });
  it("nieodznaczone wyposażenie to braki", () => {
    expect(missingEquipment(["kluczyk", "gasnica"])).toHaveLength(7);
    expect(protocolText(make({}))).toContain("[x] Kluczyk do pojazdu\r\n[ ] Wypis z licencji");
  });
  it("poprawka pokazuje, co było wpisane na początku", () => {
    const first = make({});
    expect(corrections(first)).toEqual([]);
    const p = make({ kind: "zdanie", mileage: 1100, equipment: ["lampa"], note: "rysa", original: fieldsOf(first), editedAt: "2026-12-29T09:00:00Z" });
    expect(corrections(p).map((c) => c.replace(/\s/g, " "))).toEqual([
      "Rodzaj: było odbiór", "Przebieg: było 1000 km", "Zaznaczone: Lampa TAXI", "Odznaczone: Kluczyk do pojazdu", "Uwagi: dopisane",
    ]);
    expect(protocolText(p)).toContain("Poprawione przez szefa floty");
  });
  it("po zmianie auta zdjęcie zachowuje datę, godzinę i ujęcie", () => {
    const folder = movedFolder("gd 1x", "ZS5093L_2026-12-29");
    expect(folder).toBe("GD1X_2026-12-29");
    expect(movedPhoto("o/ZS5093L_2026-12-29/09-05_odbior_tyl-lewy_1a2b3c4d.jpg", folder, "zdanie", "99999999")).toBe(
      "o/GD1X_2026-12-29/09-05_zdanie_tyl-lewy_99999999.jpg",
    );
  });
});

describe("zip", () => {
  it("liczy sumę kontrolną i układa spis plików", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const zip = makeZip([{ name: "a/ż.txt", data: new Uint8Array([1, 2, 3]), at }, { name: "a/b.jpg", data: new Uint8Array(0), at }]);
    const v = new DataView(zip.buffer);
    const end = zip.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 10, true)).toBe(2);
    expect(v.getUint32(v.getUint32(end + 16, true), true)).toBe(0x02014b50);
  });
});
