import { parseDate, toIso } from "./format";
import { plateKey } from "./protocol";
import type { Protocol, ProtocolKind } from "./protocol";
import type { Assignment, Duty, Params, Vehicle } from "./types";

/* Których protokołów brakuje według grafiku. Te same zasady ma baza
   (postoj_missing_protocols w schema.sql), bo stamtąd idą powiadomienia:
   zmiana tutaj wymaga zmiany tam. */

export interface MissingProtocol {
  key: string;
  kind: ProtocolKind;
  vehicleId: string;
  driverId: string;
  date: string;
  duty: Duty;
  /** Od kiedy uznajemy, że protokołu brakuje. */
  due: Date;
}

const HOUR = 3_600_000;
/** Tyle po początku (odbiór) albo końcu (zdanie) zmiany czekamy, zanim uznamy brak. */
export const GRACE_H = 2;
/** O tyle wcześniej można odebrać auto i o tyle później je zdać. */
const SLACK_H = 8;
/** Starszych braków już nie pokazujemy. */
export const MISSING_DAYS = 3;

type Rules = Pick<Params, "protocolRule" | "dayStart" | "nightStart" | "lpgShiftHours">;

/** Początek i koniec zmiany według godzin z ustawień. */
export function shiftTimes(a: Pick<Assignment, "date" | "duty">, p: Rules): { start: number; end: number } {
  const d = parseDate(a.date);
  d.setMinutes(Math.round((a.duty === "day" ? p.dayStart : p.nightStart) * 60));
  const start = d.getTime();
  return { start, end: start + (p.lpgShiftHours > 0 ? p.lpgShiftHours : 12) * HOUR };
}

/**
 * Zasada „zmiana kierowcy”: odbiór jest potrzebny, gdy na poprzedniej zmianie tego auta jeździł
 * ktoś inny, a zdanie, gdy na następnej pojedzie ktoś inny. „Każda zmiana”: zawsze jedno i drugie.
 * Protokół wypełniony przez szefa floty też się liczy.
 */
export function missingProtocols(
  schedule: Assignment[],
  protocols: Protocol[],
  vehicles: Pick<Vehicle, "id" | "plate">[],
  params: Rules,
  now = new Date(),
): MissingProtocol[] {
  if (params.protocolRule === "off" || protocols.length === 0) return [];
  /* Pilnujemy dopiero od dnia po pierwszym protokole: wcześniej nikt ich nie robił. */
  const first = toIso(new Date(protocols.reduce((m, p) => (p.createdAt < m ? p.createdAt : m), protocols[0].createdAt)));
  const every = params.protocolRule === "every";
  const t = now.getTime();

  const byCar = new Map<string, Array<Assignment & { start: number; end: number }>>();
  for (const a of schedule) {
    const list = byCar.get(a.vehicleId) ?? [];
    list.push({ ...a, ...shiftTimes(a, params) });
    byCar.set(a.vehicleId, list);
  }

  const out: MissingProtocol[] = [];
  for (const v of vehicles) {
    const shifts = byCar.get(v.id)?.sort((a, b) => a.start - b.start);
    if (!shifts) continue;
    const own = protocols
      .filter((p) => (p.vehicleId ? p.vehicleId === v.id : plateKey(p.plate) === plateKey(v.plate)))
      .map((p) => ({ kind: p.kind, driverId: p.driverId ?? null, at: new Date(p.createdAt).getTime() }));
    const done = (kind: ProtocolKind, driverId: string, from: number, to: number) =>
      own.some((p) => p.kind === kind && (p.driverId === null || p.driverId === driverId) && p.at >= from && p.at <= to);

    shifts.forEach((s, i) => {
      if (s.date <= first) return;
      const prev = shifts[i - 1];
      const next = shifts[i + 1];
      const check = (kind: ProtocolKind, due: number, from: number, to: number) => {
        if (due > t || due < t - MISSING_DAYS * 24 * HOUR || done(kind, s.driverId, from, to)) return;
        out.push({
          key: `${kind}|${s.date}|${s.vehicleId}|${s.duty}`,
          kind,
          vehicleId: s.vehicleId,
          driverId: s.driverId,
          date: s.date,
          duty: s.duty,
          due: new Date(due),
        });
      };
      if (every || prev?.driverId !== s.driverId) check("odbior", s.start + GRACE_H * HOUR, s.start - SLACK_H * HOUR, s.end);
      if (every || (next && next.driverId !== s.driverId)) {
        const until = every || !next ? s.end : Math.max(s.end, next.start);
        check("zdanie", s.end + GRACE_H * HOUR, s.start, until + SLACK_H * HOUR);
      }
    });
  }
  return out.sort((a, b) => b.due.getTime() - a.due.getTime());
}
