import { PdfPage } from "./pdf";
import type { PdfFont, Rgb, Weight } from "./pdf";
import { longDate, toIso } from "./format";
import { statement } from "./statement";
import type { Line } from "./statement";
import type { Entry, Params } from "./types";
import { weekNumber, weekStart } from "./week";

/* Rozliczenie tygodnia na jednej stronie A4, do wysłania kierowcy. */

export interface SettlementDoc {
  entry: Entry;
  params: Params;
  driver: string;
  plate: string | null;
  shifts: { total: number; day: number; night: number } | null;
}

const INK: Rgb = [0.09, 0.13, 0.11];
const SOFT: Rgb = [0.36, 0.42, 0.39];
const LINE: Rgb = [0.86, 0.89, 0.87];
const FILL: Rgb = [0.955, 0.965, 0.96];
const GREEN: Rgb = [0.05, 0.36, 0.23];

const strip = (s: string) =>
  s
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const settlementFileName = (d: Pick<SettlementDoc, "entry" | "driver">) =>
  `rozliczenie_${d.entry.week}_${strip(d.driver) || "kierowca"}.pdf`;

export function settlementPdf(d: SettlementDoc, fonts: Record<Weight, PdfFont>, at = new Date()): Uint8Array<ArrayBuffer> {
  const { entry: e, params } = d;
  const page = new PdfPage(fonts);
  const L = 56;
  const R = PdfPage.width - 56;
  const from = weekStart(e.week);
  const to = new Date(from);
  to.setDate(from.getDate() + 6);
  const st = statement(e, params);
  const title = `Rozliczenie, tydzień ${weekNumber(e.week)}`;
  const company = params.companyName.trim();

  let y = 72;
  if (company) {
    for (const row of page.wrap(company, R - L, 11, "bold").slice(0, 2)) {
      page.text(row, L, y, { size: 11, weight: "bold", color: SOFT });
      y += 15;
    }
    y += 13;
  }
  page.text(title, L, y + 8, { size: 24, weight: "bold", color: INK });
  y += 30;
  page.text(`${longDate(toIso(from))} – ${longDate(toIso(to))}`, L, y, { size: 11, color: SOFT });
  y += 34;

  const row = ({ label, hint, value }: Line, strong = false) => {
    const weight: Weight = strong ? "bold" : "regular";
    page.text(label, L, y, { size: 11, weight, color: strong ? INK : SOFT });
    if (hint) page.text(hint, L + page.measure(label, 11, weight) + 8, y, { size: 9, color: SOFT });
    page.text(value, R, y, { size: 11, weight: "bold", color: INK, right: true });
    page.line(L, R, y + 9, LINE);
    y += 26;
  };
  const heading = (text: string) => {
    y += 14;
    page.text(text, L, y, { size: 13, weight: "bold", color: INK });
    page.line(L, R, y + 10, INK, 1);
    y += 30;
  };

  /* Długie nazwisko nie może wejść na podpis po lewej. */
  row({ label: "Kierowca", value: page.wrap(d.driver, R - L - 90, 11, "bold")[0] });
  if (d.plate) row({ label: "Auto", value: d.plate });
  row({ label: "Sposób rozliczenia", value: e.mode === "rental" ? "Wynajem auta" : "Procent od utargu" });
  if (d.shifts && d.shifts.total > 0)
    row({ label: "Zmiany w grafiku", value: `${d.shifts.total} (dniówki: ${d.shifts.day}, nocki: ${d.shifts.night})` });

  heading("Dane z aplikacji");
  st.facts.forEach((l) => row(l));

  if (st.total) {
    heading("Wyliczenie");
    st.lines.forEach((l) => row(l));
    y += 4;
    page.rect(L, y - 10, R - L, 58, FILL);
    page.text(st.total.label, L + 16, y + 24, { size: 13, weight: "bold", color: INK });
    page.text(st.total.value, R - 16, y + 26, { size: 22, weight: "bold", color: GREEN, right: true });
    y += 72;
    page.text(e.paid ? "Rozliczone." : "Czeka na rozliczenie.", L, y, { size: 10, color: SOFT });
  } else {
    y += 8;
    page.text("Jeździł właściciel spółki: bez wypłaty za ten tydzień.", L, y, { size: 11, color: SOFT });
  }

  const foot = PdfPage.height - 56;
  page.line(L, R, foot - 16, LINE);
  page.text("Zestawienie informacyjne. Nie zastępuje rachunku, faktury ani listy płac.", L, foot, { size: 8.5, color: SOFT });
  page.text(`FlotBase, ${longDate(toIso(at))}`, R, foot, { size: 8.5, color: SOFT, right: true });
  return page.save({ title: `${title}, ${d.driver}`, at });
}
