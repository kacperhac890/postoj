import { describe, expect, it } from "vitest";
import { slideBetween } from "./slide";

describe("kierunek przejścia między ekranami", () => {
  it("idzie za kolejnością w menu", () => {
    expect(slideBetween("/", "/flota", true)).toBe("forward");
    expect(slideBetween("/rozliczenia", "/grafik", true)).toBe("back");
    expect(slideBetween("/ustawienia", "/", false)).toBe("back");
    expect(slideBetween("/flota", "/flota", false)).toBeNull();
  });
  it("wybór z listy przesuwa ekran tylko na telefonie", () => {
    expect(slideBetween("/usterki", "/usterki/a", true)).toBeNull();
    expect(slideBetween("/usterki", "/usterki/a", false)).toBe("forward");
    expect(slideBetween("/usterki/a", "/usterki", false)).toBe("back");
    expect(slideBetween("/usterki/a", "/usterki/b", false)).toBeNull();
  });
  it("nowy protokół to zawsze osobny ekran", () => {
    expect(slideBetween("/protokoly", "/protokoly/nowy", true)).toBe("forward");
    expect(slideBetween("/protokoly/nowy", "/protokoly/a", true)).toBe("forward");
    expect(slideBetween("/protokoly/nowy", "/protokoly", true)).toBe("back");
  });
});
