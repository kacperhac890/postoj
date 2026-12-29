import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CloudCheck, DownloadSimple, HardDrives, SignIn, SignOut, UploadSimple } from "@phosphor-icons/react";
import { cloudConfigured, describeError } from "../data/cloud";
import { leaveGuest, setNewPassword, signOut, useSession } from "../data/session";
import { PushPanel } from "../ui/PushPanel";
import { toast } from "../ui/Toast";
import { Spinner } from "../ui/motion";
import { pct, plural } from "../domain/format";
import type { Params, ProtocolRule } from "../domain/types";
import { exportSnapshot, useFleet } from "../store/useFleet";
import { Button, Field, NumberInput, PageHeader, Panel, Segmented, Select, TextInput, Toggle } from "../ui/kit";
import { setThemePref, useTheme } from "../ui/theme";
import type { ThemePref } from "../ui/theme";
import { OwnersPanel } from "./Owners";

export function Settings() {
  const params = useFleet((s) => s.params);
  const setParams = useFleet((s) => s.setParams);
  const resetParams = useFleet((s) => s.resetParams);
  const demo = useFleet((s) => s.demo);
  const counts = useFleet((s) => [s.vehicles.length, s.drivers.length, s.entries.length].join("/"));
  const loadDemo = useFleet((s) => s.loadDemo);
  const clearAll = useFleet((s) => s.clearAll);
  const importData = useFleet((s) => s.importData);
  const allDrivers = useFleet((s) => s.drivers);
  const ownRates = allDrivers.filter((d) => d.active && !d.owner && d.rate !== null);

  const mode = useSession((s) => s.mode);
  const role = useSession((s) => s.role);
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [vehicles, drivers, entries] = counts.split("/").map(Number);

  const num = (key: keyof Params, label: string, suffix?: string, hint?: string, percent?: boolean) => (
    <Field label={label} hint={hint}>
      <NumberInput
        value={params[key] as number}
        onChange={(v) => setParams({ [key]: v } as Partial<Params>)}
        suffix={suffix}
        percent={percent}
      />
    </Field>
  );

  function download() {
    const blob = new Blob([JSON.stringify(exportSnapshot(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `flotbase-kopia-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage({ ok: true, text: "Kopia zapisana do pliku." });
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    try {
      const ok = importData(JSON.parse(await file.text()));
      setMessage(
        ok
          ? { ok: true, text: "Dane wczytane z pliku." }
          : { ok: false, text: "Ten plik nie wygląda na kopię z tej aplikacji." },
      );
    } catch {
      setMessage({ ok: false, text: "Nie udało się odczytać pliku." });
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  /* Konto kierowcy: tylko własne konto, bez stawek i danych floty. */
  if (role !== "admin")
    return (
      <>
        <PageHeader title="Konto" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
          <AccountPanel />
          <PushPanel />
          <ThemePanel />
        </div>
      </>
    );

  return (
    <>
      <PageHeader
        title="Ustawienia"
        lead="Stawki i koszty, według których liczone są rozliczenia, pulpit i kalkulator. Zmiana działa od razu, także wstecz."
      >
        <Button
          size="sm"
          onClick={() => {
            if (window.confirm("Przywrócić stawki i koszty z biznesplanu?")) resetParams();
          }}
        >
          Przywróć wartości z biznesplanu
        </Button>
      </PageHeader>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
        {cloudConfigured ? <AccountPanel /> : null}
        <OwnersPanel />
        <PushPanel />
        <ThemePanel />

        <Panel title="Kierowcy na procent">
          <div className="mb-4 flex flex-col gap-3">
            <div>
              <span className="mb-1.5 block text-[0.8125rem] font-medium text-ink-2">
                Wyższa stawka i niższy czynsz za
              </span>
              <Segmented
                label="Warunek wyższej stawki"
                value={params.bonusRule}
                onChange={(bonusRule) => setParams({ bonusRule })}
                options={[
                  { value: "acceptance", label: "Akceptację" },
                  { value: "trips", label: "Liczbę kursów" },
                ]}
              />
              <span className="mt-1.5 block text-[0.75rem] leading-snug text-ink-3">
                {params.bonusRule === "acceptance"
                  ? "Zasady Bolta: kierowca z akceptacją wyższą niż próg w danym tygodniu dostaje stawkę po progu, a najemca niższy czynsz. Akceptację wpisujesz w rozliczeniu."
                  : "Wyższa stawka i niższy czynsz od określonej liczby kursów w tygodniu."}{" "}
                Zmiana dotyczy nowych rozliczeń. Wpisane wcześniej zostają przy swojej zasadzie; w każdym można ją
                przełączyć.
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {params.bonusRule === "acceptance"
                ? num("acceptanceThreshold", "Próg akceptacji", "%", "Wyższa stawka powyżej tego progu.", true)
                : num("tripThreshold", "Próg kursów w tygodniu", undefined, "Od tylu kursów.")}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {num("studentBase", "Student", "%", undefined, true)}
            {num("studentHigh", "Student z bonusem", "%", undefined, true)}
            {num("regularBase", "Pozostali", "%", undefined, true)}
            {num("regularHigh", "Pozostali z bonusem", "%", undefined, true)}
            {num("employerZus", "ZUS pracodawcy", "%", "Od wypłaty kierowców bez statusu studenta.", true)}
          </div>
          <div className="mt-4 border-t border-line pt-3 text-[0.8125rem] leading-snug text-ink-2">
            {ownRates.length > 0 ? (
              <>
                <span className="font-medium text-ink">Własny procent: </span>
                {ownRates.map((d, i) => (
                  <span key={d.id} className="num">
                    {i > 0 ? ", " : ""}
                    {d.name} {pct(d.rate as number, 1)}
                  </span>
                ))}
                . Tych kierowców stawki powyżej nie dotyczą.{" "}
              </>
            ) : (
              "Stawki dotyczą wszystkich kierowców na procent. "
            )}
            Indywidualny procent ustawisz w{" "}
            <Link to="/kierowcy" className="font-medium text-green-ink underline underline-offset-2">
              karcie kierowcy
            </Link>
            .
          </div>
        </Panel>

        <Panel title="Wynajem auta">
          <div className="grid grid-cols-2 gap-3">
            {num("rentBase", "Czynsz tygodniowy brutto", "zł")}
            {num("rentReduced", "Czynsz z bonusem", "zł")}
            {num("rentalFee", "Opłata od utargu", "%", "Od utargu netto najemcy.", true)}
            {num("vatStd", "VAT na czynsz i koszty", "%", undefined, true)}
          </div>
        </Panel>

        <Panel title="Minimalna stawka godzinowa">
          <div className="flex flex-col gap-4">
            <Toggle
              checked={params.minWageTopUp}
              onChange={(minWageTopUp) => setParams({ minWageTopUp })}
              label="Dopłacaj do minimum"
              hint="Gdy procent od utargu daje mniej niż minimalna stawka za godzinę online, spółka dopłaca różnicę."
            />
            <div className="grid grid-cols-2 gap-3">{num("minWage", "Stawka brutto za godzinę", "zł")}</div>
            <p className="rounded-control bg-amber-soft px-3 py-2.5 text-[0.8125rem] leading-snug text-amber">
              Wyłączenie dopłaty zakłada, że wynagrodzenie czysto prowizyjne zwalnia z minimalnej stawki.
              Przy grafiku ustalanym przez spółkę to założenie jest wątpliwe. Potwierdź je z prawnikiem,
              zanim na nim oprzesz plan.
            </p>
          </div>
        </Panel>

        <Panel title="Grafik i obłożenie aut">
          <div className="grid grid-cols-2 gap-3">
            {num("lpgShiftHours", "Długość zmiany", "h", "Dniówka i nocka w grafiku.")}
            {num("targetHoursPerCar", "Cel online na auto", "h", "Godzin online tygodniowo, jak w biznesplanie.")}
          </div>
          <p className="mt-3 text-[0.8125rem] leading-snug text-ink-3">
            Obłożenie auta to obsadzone zmiany w grafiku (7 dniówek i 7 nocek w tygodniu) razy długość zmiany,
            niezależnie od rozliczeń. Godziny online z rozliczeń porównujemy z czasem zmian i z celem.
          </p>
        </Panel>

        <Panel title="Protokoły według grafiku">
          <div className="flex flex-col gap-4">
            <Field
              label="Kiedy potrzebny jest protokół"
              hint={
                params.protocolRule === "handover"
                  ? "Odbiór, gdy na poprzedniej zmianie jeździł ktoś inny, i zdanie, gdy na następnej pojedzie ktoś inny."
                  : params.protocolRule === "every"
                    ? "Odbiór i zdanie na każdej zmianie z grafiku."
                    : "Aplikacja nie sprawdza, czy ktoś zapomniał o protokole."
              }
            >
              <Select value={params.protocolRule} onChange={(e) => setParams({ protocolRule: e.target.value as ProtocolRule })}>
                <option value="handover">Przy zmianie kierowcy</option>
                <option value="every">Na każdej zmianie</option>
                <option value="off">Nie pilnuj</option>
              </Select>
            </Field>
            {params.protocolRule !== "off" ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Początek dniówki">
                  <TimeInput value={params.dayStart} onChange={(dayStart) => setParams({ dayStart })} />
                </Field>
                <Field label="Początek nocki">
                  <TimeInput value={params.nightStart} onChange={(nightStart) => setParams({ nightStart })} />
                </Field>
              </div>
            ) : null}
          </div>
          <p className="mt-3 text-[0.8125rem] leading-snug text-ink-3">
            Brak pokazujemy dwie godziny po początku albo końcu zmiany, przez trzy dni. Pilnowanie zaczyna się od dnia po
            pierwszym protokole we flocie.
          </p>
        </Panel>

        <Panel title="Rozliczenie PDF">
          <Field label="Nazwa firmy" hint="Pojawi się na górze rozliczenia, które wysyłasz kierowcy. Może zostać puste.">
            <TextInput
              value={params.companyName}
              maxLength={80}
              onChange={(e) => setParams({ companyName: e.target.value })}
              autoComplete="organization"
            />
          </Field>
        </Panel>

        <Panel title="Szacunek paliwa">
          <div className="grid grid-cols-2 gap-3">
            {num("lpgPerShiftGross", "LPG brutto na zmianę", "zł", "Liczone proporcjonalnie do godzin online.")}
          </div>
          <p className="mt-3 text-[0.8125rem] leading-snug text-ink-3">
            Używany, gdy w rozliczeniu tygodnia nie wpiszesz realnego kosztu paliwa z rachunków. Kalkulator zawsze
            liczy szacunkiem.
          </p>
        </Panel>

        <Panel title="Spółka i podatki">
          <div className="grid grid-cols-2 gap-3">
            {num("boardGross", "Zarząd, koszt miesięczny", "zł", "Pełny koszt wynagrodzenia z powołania.")}
            {num("admin", "Księgowość i administracja", "zł", "Miesięcznie.")}
            {num("cit", "CIT", "%", undefined, true)}
            {num("weeksPerMonth", "Tygodni w miesiącu")}
          </div>
        </Panel>

        <Panel title="Dane">
          <p className="text-[0.875rem] text-ink-2">
            {mode === "cloud"
              ? "Dane są zapisane na Twoim koncie w bazie i widać je na każdym urządzeniu po zalogowaniu. "
              : "Wszystko zapisuje się w tej przeglądarce i nie jest nigdzie wysyłane. "}
            W aplikacji jest teraz{" "}
            {vehicles} {plural(vehicles, "auto", "auta", "aut")}, {drivers}{" "}
            {plural(drivers, "kierowca", "kierowców", "kierowców")} i {entries}{" "}
            {plural(entries, "rozliczenie", "rozliczenia", "rozliczeń")}.
            {demo ? " To dane przykładowe, wymyślone na potrzeby pokazu." : ""}
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={download}>
              <DownloadSimple size={16} />
              Zapisz kopię
            </Button>
            <Button onClick={() => fileRef.current?.click()}>
              <UploadSimple size={16} />
              Wczytaj kopię
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              aria-label="Plik z kopią danych"
              onChange={(e) => void upload(e.target.files?.[0])}
            />
          </div>

          {message ? (
            <p
              role="status"
              className={`mt-3 text-[0.8125rem] font-medium ${message.ok ? "text-green-ink" : "text-red"}`}
            >
              {message.text}
            </p>
          ) : null}

          <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
            <Button
              variant="danger"
              className="border border-line-strong"
              onClick={() => {
                if (
                  window.confirm(
                    demo
                      ? "Usunąć dane przykładowe i zacząć od pustej floty?"
                      : "Usunąć wszystkie auta, kierowców i rozliczenia? Tego nie da się cofnąć. Najpierw zapisz kopię.",
                  )
                ) {
                  clearAll();
                  setMessage({ ok: true, text: "Dane usunięte. Zaczynasz od pustej floty." });
                }
              }}
            >
              {demo ? "Usuń dane przykładowe" : "Usuń wszystkie dane"}
            </Button>
            {!demo ? (
              <Button
                variant="quiet"
                onClick={() => {
                  if (
                    vehicles + drivers + entries === 0 ||
                    window.confirm("Zastąpić obecne dane przykładowymi? Obecne dane znikną.")
                  ) {
                    loadDemo();
                    setMessage({ ok: true, text: "Wczytano dane przykładowe." });
                  }
                }}
              >
                Wczytaj dane przykładowe
              </Button>
            ) : null}
          </div>
        </Panel>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------
   Konto
   ------------------------------------------------------------------ */

function AccountPanel() {
  const mode = useSession((s) => s.mode);
  const user = useSession((s) => s.user);
  const pending = useSession((s) => s.pending);
  const syncError = useSession((s) => s.syncError);
  const [changing, setChanging] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (mode === "guest")
    return (
      <Panel title="Konto" className="lg:col-span-2">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-sunken text-ink-2">
              <HardDrives size={19} />
            </span>
            <p className="max-w-[60ch] text-[0.875rem] text-ink-2">
              Korzystasz z aplikacji bez konta, dane są tylko w tej przeglądarce. Po zalogowaniu zapiszą się w bazie
              i zobaczysz je na telefonie i komputerze. Przy pierwszym logowaniu przeniesiesz je jednym kliknięciem.
            </p>
          </div>
          <Button variant="primary" onClick={leaveGuest}>
            <SignIn size={16} />
            Zaloguj się
          </Button>
        </div>
      </Panel>
    );

  if (!user) return null;

  async function save() {
    setError(null);
    if (password.length < 8) {
      setError("Hasło musi mieć co najmniej 8 znaków.");
      return;
    }
    setBusy(true);
    try {
      await setNewPassword(password);
      toast.ok("Hasło zmienione.");
      setChanging(false);
      setPassword("");
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Konto" className="lg:col-span-2">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-soft text-[0.9375rem] font-semibold text-green-ink">
            {user.email.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <div className="truncate text-[0.9375rem] font-medium text-ink">{user.email}</div>
            <div className="flex items-center gap-1.5 text-[0.8125rem] text-ink-3" aria-live="polite">
              {syncError ? (
                <span className="text-red">{syncError}</span>
              ) : pending > 0 ? (
                <>
                  <Spinner className="h-3.5 w-3.5" />
                  Zapisywanie zmian
                </>
              ) : (
                <>
                  <CloudCheck size={15} className="text-green" />
                  Wszystko zapisane w bazie
                </>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setChanging((v) => !v)} aria-expanded={changing}>
            Zmień hasło
          </Button>
          <Button variant="quiet" onClick={() => void signOut()}>
            <SignOut size={16} />
            Wyloguj
          </Button>
        </div>
      </div>

      {changing ? (
        <form
          className="enter mt-4 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="Nowe hasło" hint="Co najmniej 8 znaków." className="sm:w-72">
            <TextInput
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
            />
          </Field>
          <Button type="submit" variant="primary" disabled={busy} className="sm:mb-[1.4rem]">
            {busy ? <Spinner /> : null}
            Zapisz hasło
          </Button>
          {error ? (
            <p role="alert" className="text-[0.8125rem] text-red sm:mb-[1.9rem]">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
    </Panel>
  );
}

const toTime = (h: number) => {
  const m = Math.round(h * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** Godzina jako ułamek doby w godzinach: 6.5 to 06:30. */
function TimeInput({ value, onChange }: { value: number; onChange: (h: number) => void }) {
  return (
    <TextInput
      type="time"
      required
      value={toTime(value)}
      onChange={(e) => {
        const [h, m] = e.target.value.split(":").map(Number);
        if (Number.isFinite(h) && Number.isFinite(m)) onChange(h + m / 60);
      }}
      className="num"
    />
  );
}

/** Wygląd: jasny na dzień, ciemny na wieczór, albo jak w systemie. */
function ThemePanel() {
  const { pref, theme } = useTheme();
  return (
    <Panel title="Wygląd" aside={theme === "dark" ? "teraz ciemny" : "teraz jasny"}>
      <Segmented<ThemePref>
        label="Motyw"
        value={pref}
        onChange={setThemePref}
        options={[
          { value: "system", label: "Jak w systemie" },
          { value: "light", label: "Jasny" },
          { value: "dark", label: "Ciemny" },
        ]}
      />
      <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-2">
        „Jak w systemie” przełącza się sam, gdy telefon albo komputer przechodzi w tryb ciemny wieczorem. Wybór
        zostaje w tej przeglądarce.
      </p>
    </Panel>
  );
}
