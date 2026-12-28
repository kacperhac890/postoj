import { validRate } from "./engine";
import type { Driver, Entry } from "./types";

/* Dane zapisane przez starszą wersję aplikacji (w przeglądarce albo w pliku
   kopii) nie mają nowszych pól. Uzupełniamy je wartościami, które zachowują
   dawne wyliczenia: nikt nie jest właścicielem, paliwo liczone szacunkiem,
   brak konta kierowcy. Dawne stałe przypisanie do auta zastąpił grafik. */

export const normDriver = (d: Driver): Driver => ({
  id: d.id,
  name: d.name,
  phone: d.phone ?? "",
  email: typeof d.email === "string" ? d.email : "",
  student: d.student === true,
  shift: d.shift ?? "flex",
  active: d.active !== false,
  owner: d.owner === true,
  rate: validRate(d.rate),
});

export const normEntry = (e: Entry): Entry => ({
  ...e,
  owner: e.owner === true,
  rate: validRate(e.rate),
  /* Rozliczenia sprzed zmiany zasad Bolta liczyły wyższą stawkę od kursów. */
  bonusRule: e.bonusRule === "acceptance" ? "acceptance" : "trips",
  acceptance: validRate(e.acceptance),
  fuelGross: typeof e.fuelGross === "number" && Number.isFinite(e.fuelGross) ? e.fuelGross : null,
});
