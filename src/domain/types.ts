/* Model danych floty. Wszystkie kwoty w złotych.
   Tam, gdzie ma to znaczenie, nazwa pola mówi, czy kwota jest netto czy brutto. */

/** Sposób rozliczenia auta: procent od utargu albo wynajem kierowcy. */
export type Mode = "commission" | "rental";

export type Shift = "day" | "night" | "flex";

/** Za co kierowca dostaje wyższą stawkę (a najemca niższy czynsz):
    za liczbę kursów w tygodniu albo za wskaźnik akceptacji w aplikacji. */
export type BonusRule = "trips" | "acceptance";

/** Kiedy grafik wymaga protokołu: przy zmianie kierowcy, przy każdej zmianie albo wcale. */
export type ProtocolRule = "handover" | "every" | "off";

/** Czynność serwisowa powtarzana co określony przebieg, np. olej co 10 000 km. */
export interface ServiceItem {
  id: string;
  name: string;
  everyKm: number;
  /** Przebieg, przy którym zrobiono ją ostatnio. */
  lastKm: number;
}

export type VehicleStatus = "active" | "service" | "idle";

/** Kroki przygotowania auta do pracy na taxi. */
export type PrepKey = "inspection" | "registration" | "marking" | "extract" | "meter";

export interface Vehicle {
  id: string;
  plate: string;
  model: string;
  year: number;
  mode: Mode;
  /** Rata leasingu netto za miesiąc. */
  leaseNet: number;
  /** Ubezpieczenie za miesiąc. Zwolnione z VAT, więc brutto = koszt. */
  insurance: number;
  /** Serwis brutto za miesiąc, średnio. */
  serviceGross: number;
  status: VehicleStatus;
  /** Daty w formacie RRRR-MM-DD. */
  inspectionDue: string;
  insuranceDue: string;
  prep: Record<PrepKey, boolean>;
  /** Serwis według przebiegu. */
  service: ServiceItem[];
  /** Przebieg wpisany ręcznie w karcie (null = tylko z protokołów) i kiedy. */
  odometer: number | null;
  odometerAt: string;
}

export interface Driver {
  id: string;
  name: string;
  phone: string;
  /** Adres konta kierowcy w aplikacji. Po zalogowaniu widzi grafik, flotę i swoje rozliczenia. */
  email: string;
  /** Student do 26 lat na zleceniu: wyższa stawka, bez ZUS pracodawcy. */
  student: boolean;
  /** Preferowana zmiana. Auto i dni wynikają z grafiku. */
  shift: Shift;
  active: boolean;
  /** Właściciel spółki za kierownicą: bez wypłaty, cały utarg zostaje w spółce. */
  owner: boolean;
  /** Własny procent od utargu (ułamek, np. 0.52). Zastępuje stawki z ustawień,
      także po progu kursów. Brak (null) = stawka z ustawień. */
  rate: number | null;
}

/** Zmiana w grafiku: dniówka albo nocka. */
export type Duty = "day" | "night";

/** Jedno pole grafiku: dzień, auto i zmiana, na które wpisano kierowcę. */
export interface Assignment {
  /** Data RRRR-MM-DD. Nocka należy do dnia, w którym się zaczyna. */
  date: string;
  vehicleId: string;
  duty: Duty;
  driverId: string;
}

/** Tygodniowe dane kierowcy z aplikacji. */
export interface Entry {
  id: string;
  driverId: string;
  /** Klucz tygodnia ISO, np. 2026-W46. */
  week: string;
  /* Migawka warunków z chwili rozliczenia. Zmiana auta albo statusu
     studenta nie może po cichu przepisywać historii. */
  mode: Mode;
  student: boolean;
  /** Kierowca był w tym tygodniu właścicielem spółki: bez wypłaty. */
  owner: boolean;
  /** Własny procent kierowcy w tym tygodniu. Brak (null) = stawka z ustawień. */
  rate: number | null;
  /** Zasada wyższej stawki z chwili rozliczenia: kursy albo akceptacja. */
  bonusRule: BonusRule;
  /** Wskaźnik akceptacji z aplikacji w tym tygodniu (ułamek, np. 0.72). Brak (null) = nie wpisano. */
  acceptance: number | null;
  vehicleId: string | null;
  /** Realny koszt paliwa brutto za ten tydzień. Brak (null) = szacunek z ustawień. */
  fuelGross: number | null;
  /** Utarg netto po prowizji aplikacji. */
  revenue: number;
  hours: number;
  trips: number;
  bonus: number;
  deduction: number;
  paid: boolean;
}

export interface Params {
  /* Stawki procentowe kierowców: bazowa i po przekroczeniu progu kursów. */
  studentBase: number;
  studentHigh: number;
  regularBase: number;
  regularHigh: number;
  /** Za co przysługuje wyższa stawka i niższy czynsz w nowych rozliczeniach. */
  bonusRule: BonusRule;
  tripThreshold: number;
  /** Wyższa stawka, gdy akceptacja jest wyższa niż ten próg (ułamek). */
  acceptanceThreshold: number;

  /* Wynajem: czynsz tygodniowy brutto i opłata od utargu. */
  rentBase: number;
  rentReduced: number;
  rentalFee: number;

  /* Koszty pracy. */
  minWage: number;
  minWageTopUp: boolean;
  employerZus: number;

  /* Paliwo aut prowizyjnych: koszt LPG brutto na jedną zmianę. */
  lpgPerShiftGross: number;
  /** Długość zmiany w grafiku w godzinach. Z niej liczymy obłożenie aut
      (zmiany razy długość) i szacunek paliwa (godziny online na zmiany). */
  lpgShiftHours: number;

  /* Koszty stałe spółki za miesiąc. */
  admin: number;
  boardGross: number;

  vatStd: number;
  cit: number;
  weeksPerMonth: number;
  /** Kiedy grafik wymaga protokołu odbioru i zdania. */
  protocolRule: ProtocolRule;
  /** Godzina rozpoczęcia dniówki i nocki (6.5 = 6:30). */
  dayStart: number;
  nightStart: number;
  /** Nazwa firmy na rozliczeniach PDF. Puste = bez nazwy. */
  companyName: string;
  /** Docelowa liczba godzin w grafiku na auto w tygodniu, do liczenia obłożenia. */
  targetHoursPerCar: number;
}
