import type { BonusRule, Entry, Params, Vehicle } from "./types";

/* ==================================================================
   SILNIK WYLICZEŃ

   Czyste funkcje, bez Reacta i bez stanu. Te same wzory liczą faktyczne
   rozliczenia tygodniowe i model planistyczny, więc plan i wykonanie
   da się uczciwie porównać.

   Wszystko liczone netto: VAT od leasingu, serwisu i LPG traktujemy jako
   w pełni odliczany, a czynsz najmu przeliczamy z brutto na netto.
   To uproszczenie do potwierdzenia z księgowym, nie rozliczenie podatkowe.
   ================================================================== */

export const defaultParams: Params = {
  studentBase: 0.55,
  studentHigh: 0.6,
  regularBase: 0.45,
  regularHigh: 0.5,
  /* Bolt przyznaje bonus za akceptację powyżej 60% w tygodniu. */
  bonusRule: "acceptance",
  tripThreshold: 120,
  acceptanceThreshold: 0.6,
  rentBase: 850,
  rentReduced: 700,
  rentalFee: 0.1,
  minWage: 31.4,
  minWageTopUp: true,
  employerZus: 0.2048,
  lpgPerShiftGross: 80,
  lpgShiftHours: 12,
  admin: 1500,
  boardGross: 16305.08,
  vatStd: 0.23,
  cit: 0.09,
  weeksPerMonth: 4.33,
  targetHoursPerCar: 80,
  protocolRule: "handover",
  dayStart: 6,
  nightStart: 18,
  companyName: "",
};

const net = (gross: number, p: Params) => gross / (1 + p.vatStd);

/** Procent kierowcy jako ułamek 0-1 albo null, gdy brak lub bzdura. */
export function validRate(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
}

/** Stawka z ustawień dla kierowcy bez własnego procentu: przed progiem i po progu. */
export function defaultRates(student: boolean, p: Params) {
  return student ? { base: p.studentBase, high: p.studentHigh } : { base: p.regularBase, high: p.regularHigh };
}

/** Czy kierowca wyrobił warunek wyższej stawki według zasady z rozliczenia.
    Akceptacja musi być wyższa niż próg; bez wpisanej akceptacji warunek nie jest spełniony. */
export function bonusReached(e: Pick<Entry, "bonusRule" | "acceptance" | "trips">, p: Params): boolean {
  if (e.bonusRule === "acceptance") {
    const a = validRate(e.acceptance);
    return a !== null && a > p.acceptanceThreshold;
  }
  return e.trips >= p.tripThreshold;
}

/** Krótka nazwa warunku do podpisów: „próg 120 kursów” albo „akceptacja ponad 60%”. */
export function bonusName(rule: BonusRule, p: Params): string {
  return rule === "acceptance"
    ? `akceptacja ponad ${Math.round(p.acceptanceThreshold * 100)}%`
    : `próg ${p.tripThreshold} kursów`;
}

/* ------------------------------------------------------------------
   Rozliczenie jednego kierowcy za tydzień
   ------------------------------------------------------------------ */

export interface Settlement {
  /** Warunek wyższej stawki spełniony (kursy albo akceptacja, według rozliczenia). */
  reached: boolean;
  /** Stawka procentowa kierowcy. Dla wynajmu 0. */
  rate: number;
  /** Stawka pochodzi z karty kierowcy, a nie z ustawień. */
  customRate: boolean;
  /** Udział kierowcy w utargu. */
  share: number;
  /** Dopłata do minimalnej stawki godzinowej. */
  topUp: number;
  /** Kwota brutto do wypłaty kierowcy (prowizja). */
  payout: number;
  employerZus: number;
  /** Czynsz brutto należny od kierowcy (wynajem). */
  rentGross: number;
  /** Opłata od utargu należna od kierowcy (wynajem). */
  fee: number;
  /** Łączna kwota do zapłaty przez kierowcę (wynajem). */
  dueFromDriver: number;
  lpgNet: number;
  /** Czy koszt paliwa pochodzi z rachunków, a nie z szacunku. */
  fuelActual: boolean;
  /** Właściciel spółki: brak wypłaty, cały utarg dla spółki. */
  ownerDrive: boolean;
  /** Przychód spółki netto z tego rozliczenia. */
  income: number;
  /** Co zostaje spółce po kierowcy i paliwie, przed kosztami auta. */
  margin: number;
  ratePerHour: number;
}

/** Paliwo netto: z rachunków, jeśli wpisane, inaczej szacunek z godzin. */
export function fuelNet(e: Pick<Entry, "hours" | "fuelGross">, p: Params) {
  if (e.fuelGross !== null && e.fuelGross !== undefined && Number.isFinite(e.fuelGross))
    return net(Math.max(0, e.fuelGross), p);
  return net((e.hours / p.lpgShiftHours) * p.lpgPerShiftGross, p);
}

export function settle(e: Entry, p: Params): Settlement {
  const reached = bonusReached(e, p);
  const ratePerHour = e.hours > 0 ? e.revenue / e.hours : 0;
  const fuelActual = e.fuelGross !== null && e.fuelGross !== undefined;

  /* Właściciel jeździ dla własnej spółki: nie dostaje udziału, dopłaty
     ani ZUS od wypłaty, nie płaci czynszu. Utarg trafia w całości do spółki,
     która płaci za paliwo. Jego wynagrodzenie to koszt zarządu w ustawieniach. */
  if (e.owner) {
    const lpgNet = fuelNet(e, p);
    return {
      reached,
      rate: 0,
      customRate: false,
      share: 0,
      topUp: 0,
      payout: 0,
      employerZus: 0,
      rentGross: 0,
      fee: 0,
      dueFromDriver: 0,
      lpgNet,
      fuelActual,
      ownerDrive: true,
      income: e.revenue,
      margin: e.revenue - lpgNet,
      ratePerHour,
    };
  }

  if (e.mode === "rental") {
    const rentGross = reached ? p.rentReduced : p.rentBase;
    const fee = e.revenue * p.rentalFee;
    const income = net(rentGross, p) + fee;
    return {
      reached,
      rate: 0,
      customRate: false,
      share: 0,
      topUp: 0,
      payout: 0,
      employerZus: 0,
      rentGross,
      fee,
      dueFromDriver: rentGross + fee + e.deduction - e.bonus,
      lpgNet: 0,
      fuelActual: false,
      ownerDrive: false,
      income,
      margin: income + e.deduction - e.bonus,
      ratePerHour,
    };
  }

  /* Własny procent z karty kierowcy wygrywa ze stawkami z ustawień,
     także po progu kursów. */
  const customRate = validRate(e.rate) !== null;
  const rate = customRate
    ? (e.rate as number)
    : e.student
      ? reached
        ? p.studentHigh
        : p.studentBase
      : reached
        ? p.regularHigh
        : p.regularBase;
  const share = e.revenue * rate;
  const topUp = p.minWageTopUp ? Math.max(0, e.hours * p.minWage - share) : 0;
  const payout = share + topUp + e.bonus - e.deduction;
  const employerZus = e.student ? 0 : (share + topUp + e.bonus) * p.employerZus;
  const lpgNet = fuelNet(e, p);

  return {
    reached,
    rate,
    customRate,
    share,
    topUp,
    payout,
    employerZus,
    rentGross: 0,
    fee: 0,
    dueFromDriver: 0,
    lpgNet,
    fuelActual,
    ownerDrive: false,
    income: e.revenue,
    margin: e.revenue - payout - employerZus - lpgNet,
    ratePerHour,
  };
}

/* ------------------------------------------------------------------
   Wynik spółki za tydzień
   ------------------------------------------------------------------ */

export function vehicleMonthlyNet(v: Vehicle, p: Params) {
  return v.leaseNet + v.insurance + net(v.serviceGross, p);
}

export interface WeekResult {
  appRevenue: number;
  income: number;
  driverCost: number;
  lpg: number;
  fixedCars: number;
  overhead: number;
  result: number;
  hours: number;
  trips: number;
  avgRate: number;
  count: number;
}

export function weekResult(entries: Entry[], vehicles: Vehicle[], p: Params): WeekResult {
  let appRevenue = 0;
  let income = 0;
  let driverCost = 0;
  let lpg = 0;
  let hours = 0;
  let trips = 0;

  for (const e of entries) {
    const s = settle(e, p);
    appRevenue += e.revenue;
    income += s.income;
    hours += e.hours;
    trips += e.trips;
    lpg += s.lpgNet;
    driverCost += s.ownerDrive
      ? 0
      : e.mode === "commission"
        ? s.payout + s.employerZus
        : e.bonus - e.deduction;
  }

  const fixedCars =
    vehicles.reduce((sum, v) => sum + vehicleMonthlyNet(v, p), 0) / p.weeksPerMonth;
  const overhead = (p.admin + p.boardGross) / p.weeksPerMonth;

  return {
    appRevenue,
    income,
    driverCost,
    lpg,
    fixedCars,
    overhead,
    result: income - driverCost - lpg - fixedCars - overhead,
    hours,
    trips,
    avgRate: hours > 0 ? appRevenue / hours : 0,
    count: entries.length,
  };
}

/* ------------------------------------------------------------------
   Model planistyczny floty
   ------------------------------------------------------------------ */

export interface Scenario {
  cars: number;
  rentalCars: number;
  hoursPerCar: number;
  ratePerHour: number;
  /** Jaka część godzin aut prowizyjnych przypada na studentów (0-1). */
  studentShare: number;
  /** Jaka część kierowców ma bonus: próg kursów albo akceptację (0-1). */
  thresholdShare: number;
  firstLease: number;
  otherLease: number;
  insurance: number;
  serviceGross: number;
  includeBoard: boolean;
}

export const planScenario: Scenario = {
  cars: 20,
  rentalCars: 8,
  hoursPerCar: 80,
  ratePerHour: 55,
  studentShare: 2 / 3,
  thresholdShare: 0.6,
  firstLease: 850,
  otherLease: 1100,
  insurance: 550,
  serviceGross: 400,
  includeBoard: true,
};

export interface ModelResult {
  commissionCars: number;
  commissionRevenue: number;
  rentNet: number;
  rentalFee: number;
  revenue: number;
  driverShare: number;
  topUp: number;
  employerZus: number;
  lease: number;
  insurance: number;
  service: number;
  lpg: number;
  admin: number;
  board: number;
  costs: number;
  preTax: number;
  cit: number;
  netProfit: number;
  perCar: number;
}

export function model(s: Scenario, p: Params): ModelResult {
  const cars = Math.max(0, Math.round(s.cars));
  const rentalCars = Math.min(cars, Math.max(0, Math.round(s.rentalCars)));
  const commissionCars = cars - rentalCars;
  const hoursPerCarMonth = s.hoursPerCar * p.weeksPerMonth;

  /* Auta prowizyjne */
  const cHours = commissionCars * hoursPerCarMonth;
  const commissionRevenue = cHours * s.ratePerHour;
  const t = s.thresholdShare;

  const groups = [
    { part: s.studentShare, student: true, base: p.studentBase, high: p.studentHigh },
    { part: 1 - s.studentShare, student: false, base: p.regularBase, high: p.regularHigh },
  ];

  let driverShare = 0;
  let topUp = 0;
  let employerZus = 0;

  for (const g of groups) {
    const hours = cHours * g.part;
    const avgRate = t * g.high + (1 - t) * g.base;
    const share = hours * s.ratePerHour * avgRate;

    /* Dopłatę liczymy osobno poniżej i powyżej progu, bo średnia stawka
       ukryłaby kierowców, którym do minimum brakuje. */
    const gap = (rate: number) => Math.max(0, p.minWage - rate * s.ratePerHour);
    const groupTopUp = p.minWageTopUp
      ? hours * (t * gap(g.high) + (1 - t) * gap(g.base))
      : 0;

    driverShare += share;
    topUp += groupTopUp;
    if (!g.student) employerZus += (share + groupTopUp) * p.employerZus;
  }

  const lpg = net((cHours / p.lpgShiftHours) * p.lpgPerShiftGross, p);

  /* Auta wynajmowane */
  const avgRentGross = t * p.rentReduced + (1 - t) * p.rentBase;
  const rentNet = rentalCars * net(avgRentGross, p) * p.weeksPerMonth;
  const rentalFee = rentalCars * hoursPerCarMonth * s.ratePerHour * p.rentalFee;

  /* Koszty aut */
  const lease = cars > 0 ? s.firstLease + (cars - 1) * s.otherLease : 0;
  const insurance = cars * s.insurance;
  const service = cars * net(s.serviceGross, p);
  const board = s.includeBoard ? p.boardGross : 0;

  const revenue = commissionRevenue + rentNet + rentalFee;
  const costs =
    driverShare + topUp + employerZus + lease + insurance + service + lpg + p.admin + board;
  const preTax = revenue - costs;
  const cit = Math.max(0, preTax) * p.cit;
  const netProfit = preTax - cit;

  return {
    commissionCars,
    commissionRevenue,
    rentNet,
    rentalFee,
    revenue,
    driverShare,
    topUp,
    employerZus,
    lease,
    insurance,
    service,
    lpg,
    admin: p.admin,
    board,
    costs,
    preTax,
    cit,
    netProfit,
    perCar: cars > 0 ? netProfit / cars : 0,
  };
}

/** Stawka z aplikacji, przy której spółka wychodzi na zero. Bisekcja. */
export function breakEvenRate(s: Scenario, p: Params): number | null {
  const at = (rate: number) => model({ ...s, ratePerHour: rate }, p).preTax;
  let lo = 0;
  let hi = 400;
  if (at(hi) < 0) return null;
  if (at(lo) >= 0) return 0;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (at(mid) >= 0) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** Scenariusz oparty na autach, które faktycznie są we flocie. */
export function scenarioFromFleet(vehicles: Vehicle[], base: Scenario): Scenario {
  if (vehicles.length === 0) return base;
  const avg = (pick: (v: Vehicle) => number) =>
    Math.round(vehicles.reduce((sum, v) => sum + pick(v), 0) / vehicles.length);
  const lease = avg((v) => v.leaseNet);
  return {
    ...base,
    cars: vehicles.length,
    rentalCars: vehicles.filter((v) => v.mode === "rental").length,
    firstLease: lease,
    otherLease: lease,
    insurance: avg((v) => v.insurance),
    serviceGross: avg((v) => v.serviceGross),
  };
}
