/* Kierunek przejścia między ekranami. Kolejność jak w menu: dalsza zakładka
   wjeżdża z prawej, powrót do wcześniejszej zsuwa bieżącą i odsłania tamtą. */

export type Slide = "forward" | "back";

const ORDER = ["", "grafik", "flota", "protokoly", "usterki", "kierowcy", "rozliczenia", "kalkulator", "ustawienia"];

const parts = (path: string) => path.split("/").filter(Boolean);

function rank(path: string) {
  const [section = "", sub] = parts(path);
  /* W środku zakładki: lista, nowy wpis, szczegóły. */
  return ORDER.indexOf(section) * 10 + (sub === undefined ? 0 : sub === "nowy" ? 1 : 2);
}

/** `split`: na szerokim ekranie lista i szczegóły stoją obok siebie, więc wybór z listy nie przesuwa ekranu. */
export function slideBetween(from: string, to: string, split: boolean): Slide | null {
  if (from === to) return null;
  const [a, asub] = parts(from);
  const [b, bsub] = parts(to);
  if (a === b && asub !== "nowy" && bsub !== "nowy" && (split || (asub !== undefined && bsub !== undefined))) return null;
  const diff = rank(to) - rank(from);
  return diff === 0 ? null : diff > 0 ? "forward" : "back";
}
