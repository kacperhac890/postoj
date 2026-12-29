import { bonusName, settle } from "./engine";
import { num1, pct, zlExact } from "./format";
import type { Entry, Params } from "./types";

/* Rozliczenie tak, jak widzi je kierowca: te same pozycje na ekranie i w PDF. */

export interface Line {
  label: string;
  hint?: string;
  value: string;
}

export interface Statement {
  /** Dane z aplikacji: utarg, godziny, kursy. */
  facts: Line[];
  /** Jak powstała kwota. Puste, gdy jeździł właściciel. */
  lines: Line[];
  total: { label: string; amount: number; value: string } | null;
}

export function statement(e: Entry, params: Params): Statement {
  const s = settle(e, params);
  const facts: Line[] = [
    { label: "Utarg netto z aplikacji", value: zlExact(e.revenue) },
    { label: "Godziny online", value: `${num1(e.hours)} h` },
    { label: "Kursy", hint: e.bonusRule === "trips" ? `próg ${params.tripThreshold}` : undefined, value: String(e.trips) },
  ];
  if (e.bonusRule === "acceptance")
    facts.push({
      label: "Akceptacja",
      hint: `próg ponad ${pct(params.acceptanceThreshold)}`,
      value: e.acceptance === null ? "brak" : pct(e.acceptance),
    });
  if (s.ownerDrive) return { facts, lines: [], total: null };

  const lines: Line[] = [];
  if (e.mode === "commission") {
    const why = s.customRate ? "" : s.reached ? `, ${bonusName(e.bonusRule, params)}` : "";
    lines.push({ label: "Udział w utargu", hint: `${pct(s.rate, 1)}${why}`, value: zlExact(s.share) });
    if (s.topUp > 0) lines.push({ label: "Dopłata do minimalnej stawki", value: zlExact(s.topUp) });
    if (e.bonus > 0) lines.push({ label: "Premia", value: zlExact(e.bonus) });
    if (e.deduction > 0) lines.push({ label: "Potrącenie", value: zlExact(-e.deduction) });
    return { facts, lines, total: { label: "Do wypłaty brutto", amount: s.payout, value: zlExact(s.payout) } };
  }
  lines.push({
    label: "Czynsz tygodniowy brutto",
    hint: s.reached ? `obniżony, ${bonusName(e.bonusRule, params)}` : undefined,
    value: zlExact(s.rentGross),
  });
  lines.push({ label: "Opłata od utargu", hint: pct(params.rentalFee), value: zlExact(s.fee) });
  if (e.deduction > 0) lines.push({ label: "Potrącenie", value: zlExact(e.deduction) });
  if (e.bonus > 0) lines.push({ label: "Premia", value: zlExact(-e.bonus) });
  return { facts, lines, total: { label: "Do zapłaty", amount: s.dueFromDriver, value: zlExact(s.dueFromDriver) } };
}
