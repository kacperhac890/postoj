import { validRate } from "../domain/engine";
import { normService } from "../domain/normalize";
import type { Assignment, Driver, Duty, Entry, Mode, PrepKey, Shift, Vehicle, VehicleStatus } from "../domain/types";

/* Zamiana obiektów aplikacji na wiersze tabel i z powrotem.
   Baza używa snake_case i typu numeric, który PostgREST może oddać
   jako tekst, więc każdą liczbę przepuszczamy przez Number(). */

const n = (v: unknown) => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : 0;
};

const PREP: PrepKey[] = ["inspection", "registration", "marking", "extract", "meter"];

export type Row = Record<string, unknown>;

export const vehicleToRow = (v: Vehicle): Row => ({
  id: v.id,
  plate: v.plate,
  model: v.model,
  year: Math.round(n(v.year)),
  mode: v.mode,
  lease_net: n(v.leaseNet),
  insurance: n(v.insurance),
  service_gross: n(v.serviceGross),
  status: v.status,
  inspection_due: v.inspectionDue ?? "",
  insurance_due: v.insuranceDue ?? "",
  prep: v.prep,
  service: v.service,
  odometer: v.odometer === null ? null : Math.round(n(v.odometer)),
  odometer_at: v.odometer === null || !v.odometerAt ? null : v.odometerAt,
});

export const rowToVehicle = (r: Row): Vehicle => {
  const prep = (r.prep ?? {}) as Partial<Record<PrepKey, boolean>>;
  return {
    id: String(r.id),
    plate: String(r.plate ?? ""),
    model: String(r.model ?? ""),
    year: n(r.year),
    mode: r.mode as Mode,
    leaseNet: n(r.lease_net),
    insurance: n(r.insurance),
    serviceGross: n(r.service_gross),
    status: r.status as VehicleStatus,
    inspectionDue: String(r.inspection_due ?? ""),
    insuranceDue: String(r.insurance_due ?? ""),
    prep: Object.fromEntries(PREP.map((k) => [k, Boolean(prep[k])])) as Record<PrepKey, boolean>,
    service: normService(r.service),
    odometer: r.odometer == null ? null : n(r.odometer),
    odometerAt: r.odometer_at ? new Date(String(r.odometer_at)).toISOString() : "",
  };
};

export const driverToRow = (d: Driver): Row => ({
  id: d.id,
  name: d.name,
  phone: d.phone,
  email: d.email.trim().toLowerCase(),
  student: d.student,
  shift: d.shift,
  active: d.active,
  is_owner: d.owner,
  rate: validRate(d.rate),
});

export const rowToDriver = (r: Row): Driver => ({
  id: String(r.id),
  name: String(r.name ?? ""),
  phone: String(r.phone ?? ""),
  email: String(r.email ?? ""),
  student: Boolean(r.student),
  shift: (r.shift as Shift) ?? "flex",
  active: Boolean(r.active),
  owner: Boolean(r.is_owner),
  rate: r.rate == null ? null : validRate(n(r.rate)),
});

export const entryToRow = (e: Entry): Row => ({
  id: e.id,
  driver_id: e.driverId,
  week: e.week,
  mode: e.mode,
  student: e.student,
  is_owner: e.owner,
  rate: validRate(e.rate),
  bonus_rule: e.bonusRule === "acceptance" ? "acceptance" : "trips",
  acceptance: validRate(e.acceptance),
  vehicle_id: e.vehicleId,
  fuel_gross: e.fuelGross == null ? null : n(e.fuelGross),
  revenue: n(e.revenue),
  hours: n(e.hours),
  trips: Math.round(n(e.trips)),
  bonus: n(e.bonus),
  deduction: n(e.deduction),
  paid: e.paid,
});

export const rowToEntry = (r: Row): Entry => ({
  id: String(r.id),
  driverId: String(r.driver_id),
  week: String(r.week),
  mode: r.mode as Mode,
  student: Boolean(r.student),
  owner: Boolean(r.is_owner),
  rate: r.rate == null ? null : validRate(n(r.rate)),
  bonusRule: r.bonus_rule === "acceptance" ? "acceptance" : "trips",
  acceptance: r.acceptance == null ? null : validRate(n(r.acceptance)),
  vehicleId: r.vehicle_id == null ? null : String(r.vehicle_id),
  fuelGross: r.fuel_gross == null ? null : n(r.fuel_gross),
  revenue: n(r.revenue),
  hours: n(r.hours),
  trips: n(r.trips),
  bonus: n(r.bonus),
  deduction: n(r.deduction),
  paid: Boolean(r.paid),
});

export const assignmentToRow = (a: Assignment): Row => ({
  date: a.date,
  vehicle_id: a.vehicleId,
  duty: a.duty,
  driver_id: a.driverId,
});

export const rowToAssignment = (r: Row): Assignment => ({
  date: String(r.date).slice(0, 10),
  vehicleId: String(r.vehicle_id),
  duty: r.duty as Duty,
  driverId: String(r.driver_id),
});
