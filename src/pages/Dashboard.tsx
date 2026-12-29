import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import {
  ClipboardText,
  ArrowRight,
  CaretDown,
  CalendarBlank,
  CalendarCheck,
  Moon,
  Sun,
  Car,
  CheckCircle,
  IdentificationCard,
  Receipt,
  UploadSimple,
  Wrench,
} from "@phosphor-icons/react";
import { readLocalCopy, useSession } from "../data/session";
import { useIssues } from "../data/issues";
import { useMissingProtocols } from "../data/missing";
import { useProtocols } from "../data/protocols";
import { toast } from "../ui/Toast";
import type { Icon } from "@phosphor-icons/react";
import { RateTrack, WeekBars } from "../charts/charts";
import { breakEvenRate, scenarioFromFleet, settle, weekResult } from "../domain/engine";
import { daysUntil, num1, pct, plural, toIso, zl } from "../domain/format";
import { PREP_STEPS, STATUS_LABEL } from "../domain/labels";
import { mileageOf, serviceStates } from "../domain/service";
import type { Vehicle } from "../domain/types";
import { LOW_OCCUPANCY, SHIFTS_PER_WEEK, carWeeks, checkEntry, driverPlan, fleetOccupancy } from "../domain/occupancy";
import type { CarWeek } from "../domain/occupancy";
import { DUTIES, DUTY_LABEL, addDays, dayLabel, driverWeeks, inWeek as inWeekSchedule, keyOf, slotKey } from "../domain/schedule";
import { currentWeek, lastFullWeek, shiftWeek, weekNumber, weekRange } from "../domain/week";
import { useFleet } from "../store/useFleet";
import { MissingList, kindGenitive, shiftName } from "../ui/MissingProtocols";
import { PushHint } from "../ui/PushPanel";
import { leftText } from "../ui/ServiceEditor";
import { WeekSwitcher } from "../ui/WeekSwitcher";
import { Button, Empty, PageHeader, Panel, Plate, cn } from "../ui/kit";
import { Tween } from "../ui/motion";

interface Task {
  icon: Icon;
  text: string;
  detail?: string;
  to: string;
  tone?: "amber" | "red";
}

export function Dashboard() {
  const role = useSession((s) => s.role);
  return role === "admin" ? <FleetDashboard /> : <DriverHome />;
}

function FleetDashboard() {
  const schedule = useFleet((s) => s.schedule);
  const vehicles = useFleet((s) => s.vehicles);
  const drivers = useFleet((s) => s.drivers);
  const entries = useFleet((s) => s.entries);
  const params = useFleet((s) => s.params);
  const scenario = useFleet((s) => s.scenario);
  const loadDemo = useFleet((s) => s.loadDemo);
  const importData = useFleet((s) => s.importData);
  const mode = useSession((s) => s.mode);
  const issues = useIssues((s) => s.issues);
  const missingDocs = useMissingProtocols();
  const protocols = useProtocols((s) => s.list);
  const latest = useProtocols((s) => s.mileage);
  /* Pierwsze logowanie: dane wpisane wcześniej bez konta można przenieść. */
  const localCopy = useMemo(() => (mode === "cloud" ? readLocalCopy() : null), [mode]);

  const [week, setWeek] = useState(lastFullWeek);

  const inWeek = useMemo(() => entries.filter((e) => e.week === week), [entries, week]);
  const r = useMemo(() => weekResult(inWeek, vehicles, params), [inWeek, vehicles, params]);

  /* Obłożenie aut liczymy z grafiku (obsadzone zmiany razy długość zmiany),
     nie z rozliczeń: jest znane od razu i trafia na właściwe auto. */
  const cars = useMemo(
    () => carWeeks(vehicles, schedule, entries, week, params.lpgShiftHours),
    [vehicles, schedule, entries, week, params.lpgShiftHours],
  );
  const occ = useMemo(() => fleetOccupancy(cars, vehicles), [cars, vehicles]);

  /* Próg rentowności dla tej floty i tych godzin: przy jakiej stawce
     z aplikacji tydzień wychodzi na zero. Przybliżenie, bo model zakłada
     te same godziny na każdym aucie. */
  const breakEven = useMemo(() => {
    if (vehicles.length === 0) return null;
    const commission = inWeek.filter((e) => e.mode === "commission");
    const cHours = commission.reduce((s, e) => s + e.hours, 0);
    const studentHours = commission.filter((e) => e.student).reduce((s, e) => s + e.hours, 0);
    const reached = inWeek.filter((e) => settle(e, params).reached).length;
    return breakEvenRate(
      {
        ...scenarioFromFleet(vehicles, scenario),
        hoursPerCar: r.hours > 0 ? r.hours / vehicles.length : params.targetHoursPerCar,
        studentShare: cHours > 0 ? studentHours / cHours : scenario.studentShare,
        thresholdShare: inWeek.length > 0 ? reached / inWeek.length : scenario.thresholdShare,
        includeBoard: true,
      },
      params,
    );
  }, [vehicles, inWeek, params, scenario, r.hours]);

  const trend = useMemo(
    () =>
      Array.from({ length: 8 }, (_, i) => {
        const key = shiftWeek(week, i - 7);
        const list = entries.filter((e) => e.week === key);
        return { week: key, value: weekResult(list, vehicles, params).result, empty: list.length === 0 };
      }),
    [entries, vehicles, params, week],
  );

  const tasks = useMemo<Task[]>(() => {
    const list: Task[] = [];
    const plateOf = new Map(vehicles.map((v) => [v.id, v.plate]));

    /* Usterki zgłoszone przez kierowców: auto stoi na samej górze. */
    const openIssues = issues
      .filter((i) => i.status !== "resolved" && plateOf.has(i.vehicleId))
      .sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.lastMessageAt.localeCompare(a.lastMessageAt));
    for (const i of openIssues.slice(0, 3))
      list.push({
        icon: Wrench,
        text: `${plateOf.get(i.vehicleId)}: ${i.title}`,
        detail: i.urgent ? "auto stoi" : i.status === "progress" ? "w naprawie" : "zgłoszone",
        to: `/usterki/${i.id}`,
        tone: i.urgent ? "red" : "amber",
      });
    if (openIssues.length > 3)
      list.push({
        icon: Wrench,
        text: `Jeszcze ${openIssues.length - 3} ${plural(openIssues.length - 3, "otwarta usterka", "otwarte usterki", "otwartych usterek")}`,
        to: "/usterki",
      });

    /* Zmiany z grafiku bez protokołu odbioru albo zdania. */
    for (const m of missingDocs.slice(0, 3))
      list.push({
        icon: ClipboardText,
        text: `Brak protokołu ${kindGenitive(m)}: ${plateOf.get(m.vehicleId) ?? "auto"}, ${shiftName(m)}`,
        detail: drivers.find((d) => d.id === m.driverId)?.name,
        to: "/protokoly",
        tone: "amber",
      });
    if (missingDocs.length > 3)
      list.push({
        icon: ClipboardText,
        text: `Jeszcze ${missingDocs.length - 3} ${plural(missingDocs.length - 3, "brakujący protokół", "brakujące protokoły", "brakujących protokołów")}`,
        to: "/protokoly",
      });

    let toPay = 0;
    let payCount = 0;
    let toCollect = 0;
    let collectCount = 0;
    for (const e of entries) {
      if (e.paid || e.owner) continue;
      const s = settle(e, params);
      if (e.mode === "commission") {
        toPay += s.payout;
        payCount += 1;
      } else {
        toCollect += s.dueFromDriver;
        collectCount += 1;
      }
    }
    if (payCount > 0)
      list.push({
        icon: Receipt,
        text: `${payCount} ${plural(payCount, "wypłata", "wypłaty", "wypłat")} dla kierowców`,
        detail: zl(toPay),
        to: "/rozliczenia",
      });
    if (collectCount > 0)
      list.push({
        icon: Receipt,
        text: `${collectCount} ${plural(collectCount, "czynsz", "czynsze", "czynszów")} do pobrania`,
        detail: zl(toCollect),
        to: "/rozliczenia",
      });

    /* Kto jeździł według grafiku, a nie ma jeszcze rozliczenia. */
    const worked = driverWeeks(schedule, week);
    const missing = [...worked.keys()].filter((id) => !inWeek.some((e) => e.driverId === id)).length;
    if (missing > 0)
      list.push({
        icon: Receipt,
        text: `${missing} ${plural(missing, "kierowca", "kierowców", "kierowców")} z grafiku bez danych za tydzień ${weekNumber(week)}`,
        to: "/rozliczenia",
        tone: "amber",
      });

    /* Rozliczenia, które nie zgadzają się z grafikiem albo same ze sobą. */
    const doubtful = inWeek.filter((e) =>
      checkEntry(
        e,
        driverPlan(schedule, week, e.driverId, params.lpgShiftHours),
        vehicles,
        params,
        (id) => plateOf.get(id) ?? "usunięte auto",
      ).some((c) => c.level === "warn"),
    ).length;
    if (doubtful > 0)
      list.push({
        icon: Receipt,
        text: `${doubtful} ${plural(doubtful, "rozliczenie", "rozliczenia", "rozliczeń")} do sprawdzenia w tygodniu ${weekNumber(week)}`,
        detail: "sprawdź dane",
        to: "/rozliczenia",
        tone: "amber",
      });

    /* Wolne zmiany w najbliższych siedmiu dniach na jeżdżących autach. */
    const today = toIso(new Date());
    const next = Array.from({ length: 7 }, (_, i) => addDays(today, i));
    const taken = new Set(schedule.filter((a) => next.includes(a.date)).map(keyOf));
    let free = 0;
    for (const v of vehicles)
      if (v.status === "active")
        for (const date of next) for (const duty of DUTIES) if (!taken.has(slotKey(date, v.id, duty))) free += 1;
    if (free > 0)
      list.push({
        icon: CalendarBlank,
        text: `${free} ${plural(free, "wolna zmiana", "wolne zmiany", "wolnych zmian")} w grafiku na 7 dni`,
        to: "/grafik",
      });
    const thisWeek = driverWeeks(schedule, currentWeek());

    for (const v of vehicles) {
      for (const [label, iso] of [
        ["Przegląd", v.inspectionDue],
        ["OC", v.insuranceDue],
      ] as const) {
        const days = daysUntil(iso);
        if (days === null || days > 30) continue;
        list.push({
          icon: CalendarCheck,
          text: `${label} ${v.plate}`,
          detail: days < 0 ? "po terminie" : `za ${days} ${plural(days, "dzień", "dni", "dni")}`,
          to: "/flota",
          tone: days < 0 ? "red" : "amber",
        });
      }
      /* Serwis według przebiegu: najpilniejsza czynność każdego auta. */
      const [service] = serviceStates(v, mileageOf(v, protocols, latest[v.id])?.km ?? null);
      if (service && service.level !== "ok")
        list.push({
          icon: Wrench,
          text: `${service.item.name || "Serwis"}: ${v.plate}`,
          detail: leftText(service),
          to: `/flota?id=${v.id}`,
          tone: service.level === "due" ? "red" : "amber",
        });
      const done = PREP_STEPS.filter((s) => v.prep[s.key]).length;
      if (done < PREP_STEPS.length)
        list.push({
          icon: Wrench,
          text: `${v.plate} nie jest gotowe do taxi`,
          detail: `${done} z ${PREP_STEPS.length} kroków`,
          to: "/flota",
          tone: "amber",
        });
      if (v.status === "active" && !inWeekSchedule(schedule, currentWeek()).some((a) => a.vehicleId === v.id))
        list.push({ icon: Car, text: `${v.plate} nie ma nikogo w grafiku w tym tygodniu`, to: "/grafik", tone: "amber" });
    }

    const benched = drivers.filter((d) => d.active && !thisWeek.has(d.id)).length;
    if (benched > 0)
      list.push({
        icon: IdentificationCard,
        text: `${benched} ${plural(benched, "aktywny kierowca", "aktywnych kierowców", "aktywnych kierowców")} bez zmian w tym tygodniu`,
        to: "/grafik",
      });

    return list;
  }, [entries, drivers, vehicles, params, inWeek, week, schedule, issues, missingDocs, protocols, latest]);

  if (vehicles.length === 0 && drivers.length === 0) {
    return (
      <>
        <PageHeader title="Pulpit" />
        <Panel flush>
          <Empty
            icon={<Car size={20} />}
            title="Zacznij od dodania aut"
            action={
              <div className="flex flex-wrap gap-2">
                <Link
                  to="/flota"
                  className="press inline-flex h-10 items-center rounded-control bg-green px-4 text-[0.9375rem] font-medium text-on-green hover:bg-green-hover"
                >
                  Dodaj auto
                </Link>
                {localCopy ? (
                  <Button
                    onClick={() => {
                      importData(localCopy);
                      toast.ok("Dane z tej przeglądarki są teraz na Twoim koncie.");
                    }}
                  >
                    <UploadSimple size={16} />
                    Przenieś dane z tej przeglądarki
                  </Button>
                ) : null}
                <Button variant="quiet" onClick={loadDemo}>
                  Wczytaj dane przykładowe
                </Button>
              </div>
            }
          >
            Gdy dodasz auta, kierowców i pierwsze rozliczenie, zobaczysz tu wynik tygodnia, stawkę na
            godzinę na tle progu rentowności i listę spraw do załatwienia. Zanim to zrobisz, możesz
            policzyć warianty w kalkulatorze.
          </Empty>
        </Panel>
      </>
    );
  }

  /* Ile rozliczeń z paliwem ma koszt z rachunków, a ile szacunek. */
  const fuelEntries = inWeek.filter((e) => e.mode === "commission" || e.owner);
  const fuelReal = fuelEntries.filter((e) => e.fuelGross !== null).length;
  const fuelHint =
    fuelEntries.length === 0
      ? "auta na procent"
      : fuelReal === 0
        ? "szacunek z godzin"
        : fuelReal === fuelEntries.length
          ? "z rachunków"
          : `${fuelReal} z ${fuelEntries.length} z rachunków, reszta szacunek`;

  const ledger = [
    { label: "Przychód spółki", hint: "utarg aut na procent, czynsze i opłaty najmu", value: r.income, kind: "in" },
    { label: "Kierowcy", hint: "wypłaty, dopłaty do minimum, ZUS", value: -r.driverCost, kind: "out" },
    { label: "Paliwo", hint: fuelHint, value: -r.lpg, kind: "out" },
    { label: "Auta", hint: "leasing, ubezpieczenie, serwis", value: -r.fixedCars, kind: "out" },
    { label: "Spółka", hint: "zarząd, księgowość", value: -r.overhead, kind: "out" },
  ] as const;
  const above = breakEven !== null && r.avgRate >= breakEven;
  const urgent = tasks.filter((t) => t.tone === "red").length;

  return (
    <>
      <PageHeader
        title="Pulpit"
        lead={
          r.count > 0
            ? `${r.count} ${plural(r.count, "rozliczenie", "rozliczenia", "rozliczeń")}, ${num1(r.hours)} godzin online i ${r.trips} kursów w tym tygodniu.`
            : "W tym tygodniu nie ma jeszcze rozliczeń. Koszty stałe liczą się mimo to."
        }
      >
        <WeekSwitcher week={week} onChange={setWeek} />
      </PageHeader>
      <PushHint />

      <WeekLedger
        week={week}
        result={r.result}
        income={r.income}
        rows={ledger.slice(1).map((l) => ({ label: l.label, hint: l.hint, value: -l.value }))}
        rate={r.avgRate}
        breakEven={breakEven}
        weeksPerMonth={params.weeksPerMonth}
      />

      {/* Na telefonie jedna kolumna w kolejności ważności: wynik (pasmo wyżej),
          sprawy, wskaźniki, trend. Na komputerze dwie kolumny. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start">
        <div className="contents lg:flex lg:flex-col lg:gap-4">
          <Panel
            title="Do załatwienia"
            aside={
              tasks.length > 0 ? (
                <span className={cn("num", urgent > 0 && "font-medium text-red")}>
                  {urgent > 0 ? `${urgent} po terminie, ` : ""}
                  {tasks.length} {plural(tasks.length, "sprawa", "sprawy", "spraw")}
                </span>
              ) : null
            }
            flush
            className="order-2 lg:order-none"
          >
            {tasks.length === 0 ? (
              <p className="flex items-center gap-2.5 px-4 py-5 text-[0.875rem] text-ink-2 md:px-5">
                <CheckCircle size={18} weight="fill" className="text-green" />
                Nic nie czeka. Rozliczenia zamknięte, terminy odległe.
              </p>
            ) : (
              <ul>
                {tasks.map((t, i) => (
                  <li
                    key={`${t.text}-${i}`}
                    className="stagger-item border-b border-line last:border-b-0"
                    style={{ "--i": i } as CSSProperties}
                  >
                    <Link
                      to={t.to}
                      className="group flex items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-sunken md:px-5"
                    >
                      <span
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-control",
                          t.tone === "red"
                            ? "bg-red-soft text-red"
                            : t.tone === "amber"
                              ? "bg-amber-soft text-amber"
                              : "bg-sunken text-ink-2",
                        )}
                      >
                        <t.icon size={17} />
                      </span>
                      <span className="min-w-0 flex-1 text-[0.875rem] text-ink">{t.text}</span>
                      {t.detail ? (
                        <span
                          className={cn(
                            "num shrink-0 text-[0.8125rem] font-medium",
                            t.tone === "red" ? "text-red" : t.tone === "amber" ? "text-amber" : "text-ink",
                          )}
                        >
                          {t.detail}
                        </span>
                      ) : null}
                      <ArrowRight
                        size={14}
                        className="shrink-0 text-ink-3 transition-transform duration-200 ease-[var(--ease-out)] group-hover:translate-x-0.5"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

        </div>

        <div className="contents lg:flex lg:flex-col lg:gap-4">
          <Panel title="Stawka na godzinę" aside="netto, po prowizji" className="order-3 lg:order-none">
            <div className="flex items-baseline justify-between gap-3">
              <span className="figure text-[2rem] leading-none font-[620] text-ink">
                {r.avgRate > 0 ? <Tween value={r.avgRate} format={(v) => `${num1(v)} zł`} /> : "brak"}
              </span>
              {r.avgRate > 0 && breakEven !== null ? (
                <span className={cn("num text-[0.8125rem] font-medium", above ? "text-green-ink" : "text-red")}>
                  {above ? "+" : "−"}
                  {num1(Math.abs(r.avgRate - breakEven))} zł {above ? "nad progiem" : "pod progiem"}
                </span>
              ) : null}
            </div>
            <RateTrack actual={r.avgRate} breakEven={breakEven} plan={scenario.ratePerHour} />
            <p className="text-[0.75rem] leading-snug text-ink-3">
              Próg to stawka, przy której ta flota wychodzi na zero przy godzinach z tego tygodnia.
            </p>
          </Panel>

          <Panel title="Obłożenie aut" aside="z grafiku" className="order-4 lg:order-none">
            <div className="flex items-baseline justify-between gap-3">
              <span className="figure text-[2rem] leading-none font-[620] text-ink">
                <Tween value={occ.plannedPerCar} format={(v) => `${num1(v)} h`} />
              </span>
              <span className="num text-[0.8125rem] text-ink-2">{pct(occ.occupancy)} tygodnia</span>
            </div>
            <div
              className="mt-4 h-2 overflow-hidden rounded-full bg-sunken"
              role="img"
              aria-label={`Obłożenie ${pct(occ.occupancy)} zmian tygodnia`}
            >
              <div
                className="bar-grow h-full w-full rounded-full bg-green"
                style={{ transform: `scaleX(${Math.min(1, occ.occupancy)})`, "--i": 3 } as CSSProperties}
              />
            </div>
            <p className="mt-2.5 text-[0.75rem] leading-snug text-ink-3">
              {occ.cars > 0
                ? `Średnio na auto: ${num1(occ.shifts / occ.cars)} z ${SHIFTS_PER_WEEK} zmian po ${num1(params.lpgShiftHours)} h, ${occ.cars} ${plural(occ.cars, "auto", "auta", "aut")}.`
                : "Żadne auto nie jeździ w tym tygodniu."}
            </p>
            {occ.onlinePerCar !== null ? (
              <p className="mt-1 text-[0.75rem] leading-snug text-ink-3">
                Online z rozliczeń:{" "}
                <span
                  className={cn(
                    "num font-medium",
                    occ.onlinePerCar < params.targetHoursPerCar ? "text-amber" : "text-green-ink",
                  )}
                >
                  {num1(occ.onlinePerCar)} h na auto
                </span>{" "}
                przy celu {params.targetHoursPerCar} h
                {occ.onlineShare !== null ? `, ${pct(occ.onlineShare)} czasu zmian` : ""}.
              </p>
            ) : occ.shifts > 0 ? (
              <p className="mt-1 text-[0.75rem] leading-snug text-ink-3">Godziny online dojdą z rozliczeń.</p>
            ) : null}
            <CarHours rows={cars} vehicles={vehicles} low={occ.low} />
          </Panel>

          <Panel title="Ostatnie osiem tygodni" aside="wynik przed CIT" className="order-5 lg:order-none">
            <WeekBars items={trend} selected={week} onSelect={setWeek} />
          </Panel>
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------
   Pulpit kierowcy: najbliższe zmiany i ostatnie rozliczenie.
   ------------------------------------------------------------------ */

function DriverHome() {
  const missing = useMissingProtocols();
  const meId = useSession((s) => s.meId);
  const drivers = useFleet((s) => s.drivers);
  const vehicles = useFleet((s) => s.vehicles);
  const schedule = useFleet((s) => s.schedule);
  const entries = useFleet((s) => s.entries);
  const params = useFleet((s) => s.params);

  const me = drivers.find((d) => d.id === meId);
  const today = toIso(new Date());
  const plates = new Map(vehicles.map((v) => [v.id, v.plate]));
  const upcoming = schedule
    .filter((a) => a.driverId === meId && a.date >= today && a.date <= addDays(today, 13))
    .sort((a, b) => (a.date + (a.duty === "day" ? 0 : 1)).localeCompare(b.date + (b.duty === "day" ? 0 : 1)));
  const last = [...entries].filter((e) => e.driverId === meId).sort((a, b) => (a.week < b.week ? 1 : -1))[0];
  const s = last ? settle(last, params) : null;

  return (
    <>
      <PageHeader
        title={me ? `Cześć, ${me.name.split(" ")[0]}` : "Pulpit"}
        lead="Twoje zmiany w grafiku i ostatnie rozliczenie. Zmiany wprowadza szef floty."
      >
        <Link
          to="/protokoly/nowy"
          className="press inline-flex h-10 items-center gap-2 rounded-control bg-green px-4 text-[0.9375rem] font-medium text-on-green hover:bg-green-hover"
        >
          <ClipboardText size={16} />
          Odbierz lub zdaj auto
        </Link>
        <Link
          to="/usterki?nowe=1"
          className="press inline-flex h-10 items-center gap-2 rounded-control border border-line-strong bg-surface px-4 text-[0.9375rem] font-medium text-ink hover:bg-sunken"
        >
          <Wrench size={16} />
          Zgłoś usterkę
        </Link>
      </PageHeader>
      <PushHint />
      <MissingList list={missing} admin={false} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start">
        <Panel
          title="Najbliższe zmiany"
          aside={<Link to="/grafik" className="font-medium text-green-ink hover:underline">cały grafik</Link>}
          flush
        >
          {upcoming.length === 0 ? (
            <p className="px-4 py-5 text-[0.875rem] text-ink-2 md:px-5">Na najbliższe dwa tygodnie nie masz zmian w grafiku.</p>
          ) : (
            <ul>
              {upcoming.map((a, i) => (
                <li
                  key={`${a.date}-${a.duty}`}
                  style={{ "--i": i } as CSSProperties}
                  className={cn(
                    "stagger-item flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0 md:px-5",
                    a.date === today && "bg-green-soft/50",
                  )}
                >
                  {a.duty === "day" ? (
                    <Sun size={16} weight="fill" className="shrink-0 text-amber" />
                  ) : (
                    <Moon size={16} weight="fill" className="shrink-0 text-green-deep-2" />
                  )}
                  <span className="min-w-0 flex-1 text-[0.875rem] text-ink">
                    <span className="font-medium capitalize">{a.date === today ? "dziś" : dayLabel(a.date).long}</span>
                    <span className="num ml-1.5 text-ink-3">{dayLabel(a.date).date}</span>
                    <span className="ml-2 text-ink-2">{DUTY_LABEL[a.duty]}</span>
                  </span>
                  {plates.get(a.vehicleId) ? <Plate>{plates.get(a.vehicleId)}</Plate> : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Ostatnie rozliczenie"
          aside={<Link to="/rozliczenia" className="font-medium text-green-ink hover:underline">wszystkie</Link>}
        >
          {last && s ? (
            <div className="flex flex-col gap-2">
              <div className="text-[0.8125rem] text-ink-3">
                Tydzień {weekNumber(last.week)}, {weekRange(last.week)}
              </div>
              <div className="figure text-[2.25rem] leading-none font-[620] text-ink">
                {s.ownerDrive ? "—" : <Tween value={last.mode === "rental" ? s.dueFromDriver : s.payout} format={zl} />}
              </div>
              <div className="text-[0.8125rem] text-ink-2">
                {s.ownerDrive ? "właściciel, bez wypłaty" : last.mode === "rental" ? "do zapłaty za wynajem" : "wypłata brutto"}
                {" · "}
                {last.paid ? "rozliczone" : "czeka na rozliczenie"}
              </div>
              <div className="num mt-2 border-t border-line pt-2 text-[0.8125rem] text-ink-2">
                {zl(last.revenue)} utargu · {num1(last.hours)} h · {last.trips} kursów
              </div>
            </div>
          ) : (
            <p className="text-[0.875rem] text-ink-2">Nie masz jeszcze rozliczeń.</p>
          )}
        </Panel>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------
   Wynik tygodnia: ciemne pasmo na górze pulpitu. Jeden pasek pokazuje,
   gdzie idzie przychód: kierowcy, paliwo, auta, spółka, a reszta to wynik.
   Przy stracie koszty wychodzą poza przychód, a nadwyżka jest czerwona.
   ------------------------------------------------------------------ */

const SEGMENT_TONES = [
  "bg-on-deep/60",
  "bg-on-deep/42",
  "bg-on-deep/28",
  "bg-on-deep/17",
];

function WeekLedger({
  week,
  result,
  income,
  rows,
  rate,
  breakEven,
  weeksPerMonth,
}: {
  week: string;
  result: number;
  income: number;
  rows: Array<{ label: string; hint: string; value: number }>;
  rate: number;
  breakEven: number | null;
  weeksPerMonth: number;
}) {
  const costs = rows.reduce((sum, r) => sum + r.value, 0);
  const total = Math.max(income, costs, 1);
  const loss = result < 0;
  const share = (v: number) => `${(Math.max(0, v) / total) * 100}%`;
  const margin = income > 0 ? result / income : 0;

  const verdict =
    income <= 0
      ? "Bez przychodu w tym tygodniu. Koszty stałe aut i spółki liczą się mimo to."
      : loss
        ? `Tydzień na minusie. Koszty przewyższyły przychód o ${zl(-result)}.`
        : `Na czysto zostaje ${pct(margin)} przychodu${
            rate > 0 && breakEven !== null
              ? `, przy stawce ${num1(rate)} zł/h ${rate >= breakEven ? `o ${num1(rate - breakEven)} zł nad progiem` : `o ${num1(breakEven - rate)} zł pod progiem`} rentowności`
              : ""
          }.`;

  return (
    <section
      aria-label={`Wynik tygodnia ${weekNumber(week)}`}
      className="relative mb-4 overflow-hidden rounded-panel bg-green-deep text-on-deep shadow-pop md:mb-5 dark:ring-1 dark:ring-line"
    >
      {/* Faktura: delikatna siatka pól postoju, jak w znaku aplikacji. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(to_right,var(--color-on-deep)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-on-deep)_1px,transparent_1px)] [background-size:28px_28px] [mask-image:linear-gradient(105deg,black,transparent_62%)]"
      />
      <div className="relative grid gap-6 p-5 md:p-7 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-10">
        <div className="flex min-w-0 flex-col justify-between gap-5">
          <div>
            <div className="flex items-center gap-2 text-[0.8125rem] font-medium text-on-deep-2">
              <span className={cn("h-2 w-2 rounded-full", loss ? "bg-[oklch(0.72_0.16_25)]" : "bg-signal")} />
              Wynik tygodnia {weekNumber(week)}, przed CIT
            </div>
            <div
              className={cn(
                "figure mt-3 text-[2.75rem] leading-[0.95] font-[620] sm:text-[3.5rem] lg:text-[4rem]",
                loss ? "text-[oklch(0.78_0.14_25)]" : "text-signal",
              )}
            >
              <Tween value={result} format={zl} ms={640} />
            </div>
          </div>
          <p className="max-w-[46ch] text-[0.9375rem] leading-relaxed text-pretty text-on-deep-2">{verdict}</p>
        </div>

        <div className="flex min-w-0 flex-col justify-end gap-4">
          <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
            <span className="text-on-deep-2">Przychód spółki netto</span>
            <span className="num text-[1rem] font-semibold text-on-deep">
              <Tween value={income} format={zl} />
            </span>
          </div>

          {/* Pasek przepływu: koszty po kolei, potem wynik. */}
          <div className="relative">
            <div className="flex h-4 gap-[2px] overflow-hidden rounded-[5px] bg-on-deep/8" role="img" aria-label="Podział przychodu na koszty i wynik">
              {rows.map((r, i) => (
                <div
                  key={r.label}
                  className={cn("h-full shrink-0 transition-[width] duration-500 ease-[var(--ease-out)]", SEGMENT_TONES[i])}
                  style={{ width: share(r.value) }}
                  title={`${r.label}: ${zl(r.value)}`}
                />
              ))}
              {!loss ? (
                <div
                  className="h-full shrink-0 bg-signal transition-[width] duration-500 ease-[var(--ease-out)]"
                  style={{ width: share(result) }}
                  title={`Wynik: ${zl(result)}`}
                />
              ) : null}
            </div>
            {loss && income > 0 ? (
              <>
                {/* Za tą kreską koszty nie mają już pokrycia w przychodzie. */}
                <div
                  aria-hidden="true"
                  className="absolute -top-1 -bottom-1 w-[2px] rounded-full bg-[oklch(0.78_0.14_25)]"
                  style={{ left: share(income) }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 right-0 rounded-r-[5px] bg-[repeating-linear-gradient(135deg,oklch(0.7_0.16_25/0.55)_0_4px,transparent_4px_8px)]"
                  style={{ left: share(income) }}
                />
              </>
            ) : null}
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-2.5 sm:grid-cols-4">
            {rows.map((r, i) => (
              <div key={r.label} className="min-w-0">
                <dt className="flex items-center gap-1.5 text-[0.75rem] text-on-deep-2" title={r.hint}>
                  <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-[2px]", SEGMENT_TONES[i])} />
                  {r.label}
                </dt>
                <dd className="num mt-0.5 text-[0.9375rem] font-medium text-on-deep">
                  <Tween value={-r.value} format={zl} />
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-[0.6875rem] text-on-deep-2/80">
            Kwoty netto. Koszty miesięczne aut i spółki podzielone przez {num1(weeksPerMonth)} tygodnia.
          </p>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------
   Obłożenie poszczególnych aut: rozwijana lista w panelu „Obłożenie aut”.
   Godziny z grafiku (obsadzone zmiany razy długość zmiany) na tle 14 zmian,
   obok godziny online z rozliczeń, rozdzielone według zmian kierowców.
   Klik w auto otwiera jego kartę.
   ------------------------------------------------------------------ */

const OPEN_KEY = "postoj-dash-car-hours";

function CarHours({
  rows: data,
  vehicles,
  low,
}: {
  rows: CarWeek[];
  vehicles: Vehicle[];
  low: number;
}) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggle = () =>
    setOpen((v) => {
      try {
        localStorage.setItem(OPEN_KEY, v ? "0" : "1");
      } catch {
        /* bez pamięci przeglądarki stan trwa do odświeżenia */
      }
      return !v;
    });

  const rows = useMemo(() => {
    const byId = new Map(data.map((r) => [r.vehicleId, r]));
    return vehicles
      .map((v) => ({ v, c: byId.get(v.id)! }))
      .filter((r) => r.c)
      .sort(
        (a, b) =>
          Number(b.v.status === "active") - Number(a.v.status === "active") ||
          a.c.planned - b.c.planned ||
          a.v.plate.localeCompare(b.v.plate, "pl"),
      );
  }, [data, vehicles]);

  if (vehicles.length === 0) return null;

  return (
    <div className="-mx-4 mt-4 border-t border-line md:-mx-5">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="car-hours"
        className="group flex w-full items-center gap-2 px-4 py-3 text-left text-[0.875rem] font-medium text-ink hover:bg-sunken md:px-5"
      >
        <span className="flex-1">
          {open ? "Ukryj auta" : "Pokaż obłożenie każdego auta"}
          {low > 0 ? (
            <span className="ml-2 font-normal text-amber">
              {low} {plural(low, "auto", "auta", "aut")} poniżej {pct(LOW_OCCUPANCY)} zmian
            </span>
          ) : null}
        </span>
        <CaretDown
          size={15}
          className={cn("shrink-0 text-ink-3 transition-transform duration-200 ease-[var(--ease-out)]", open && "rotate-180")}
        />
      </button>

      <div
        id="car-hours"
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-[var(--ease-out)] motion-reduce:transition-none",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
        inert={!open}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.75rem] items-center gap-x-3 px-4 pb-1 text-[0.6875rem] text-ink-3 md:px-5">
            <span>Auto</span>
            <span>Z grafiku</span>
            <span className="text-right">Online</span>
          </div>
          <ul className="pb-2">
            {rows.map(({ v, c }) => {
              const share = c.shifts / SHIFTS_PER_WEEK;
              const active = v.status === "active";
              const thin = active && share < LOW_OCCUPANCY;
              const tone = !active ? "bg-ink-3/40" : thin ? "bg-amber" : "bg-green";
              const idle = !active && c.shifts === 0;
              return (
                <li key={v.id}>
                  <Link
                    to={`/flota?id=${v.id}`}
                    title={`${v.plate}: ${c.shifts} z ${SHIFTS_PER_WEEK} zmian (${c.day} ${plural(c.day, "dniówka", "dniówki", "dniówek")}, ${c.night} ${plural(c.night, "nocka", "nocki", "nocek")}), ${c.crew} ${plural(c.crew, "kierowca", "kierowców", "kierowców")}. Otwórz kartę auta.`}
                    className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.75rem] items-center gap-x-3 px-4 py-2 transition-colors duration-150 hover:bg-sunken md:px-5"
                  >
                    <Plate>{v.plate}</Plate>
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2 text-[0.8125rem]">
                        <span className={cn("num font-medium", active ? "text-ink" : "text-ink-3")}>
                          {idle ? STATUS_LABEL[v.status] : c.shifts > 0 ? `${num1(c.planned)} h` : "brak w grafiku"}
                        </span>
                        {!idle ? (
                          <span className={cn("num text-[0.75rem] whitespace-nowrap", thin ? "text-amber" : "text-ink-3")}>
                            {c.shifts}/{SHIFTS_PER_WEEK}
                          </span>
                        ) : null}
                      </div>
                      <div
                        className="relative mt-1 h-1.5 overflow-hidden rounded-full bg-sunken"
                        role="img"
                        aria-label={`${v.plate}: ${c.shifts} z ${SHIFTS_PER_WEEK} zmian, ${num1(c.planned)} h w grafiku`}
                      >
                        <div
                          className={cn("h-full rounded-full transition-[width] duration-500 ease-[var(--ease-out)]", tone)}
                          style={{ width: `${Math.min(100, share * 100)}%` }}
                        />
                      </div>
                    </div>
                    <span
                      className={cn("num text-right text-[0.75rem] whitespace-nowrap", c.settled ? "text-ink-2" : "text-ink-3")}
                      title={
                        c.settled
                          ? `Godziny online z rozliczeń, ${c.planned > 0 ? `${pct(c.online / c.planned)} czasu z grafiku` : "auto bez zmian w grafiku"}`
                          : "Brak rozliczeń z godzinami na tym aucie"
                      }
                    >
                      {c.settled ? `${num1(c.online)} h` : "–"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="flex gap-4 border-t border-line px-4 py-2.5 text-[0.8125rem] md:px-5">
            <Link to="/grafik" className="font-medium text-green-ink hover:underline">
              Uzupełnij grafik
            </Link>
            <Link to="/flota" className="font-medium text-green-ink hover:underline">
              Cała flota
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
