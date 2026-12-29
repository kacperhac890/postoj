import { useState } from "react";
import { Bell, X } from "@phosphor-icons/react";
import { Link } from "react-router-dom";
import { describeError } from "../data/cloud";
import { disablePush, enablePush, testPush, usePush } from "../data/push";
import { useSession } from "../data/session";
import { Button, Panel, Toggle } from "./kit";
import { Spinner } from "./motion";
import { toast } from "./Toast";

/** Ustawienia powiadomień na tym urządzeniu. Tylko dla zalogowanych. */
export function PushPanel() {
  const { state } = usePush();
  const mode = useSession((s) => s.mode);
  const admin = useSession((s) => s.role) === "admin";
  const [busy, setBusy] = useState<"switch" | "test" | null>(null);
  if (mode !== "cloud" || state === "unknown") return null;

  async function run(what: "switch" | "test", job: () => Promise<string | null>) {
    setBusy(what);
    try {
      const text = await job();
      if (text) toast.ok(text);
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Panel title="Powiadomienia" aside={state === "on" ? "włączone na tym urządzeniu" : undefined}>
      {state === "on" || state === "off" ? (
        <div className="flex flex-col gap-4">
          <Toggle
            checked={state === "on"}
            onChange={(on) => {
              if (busy) return;
              void run("switch", async () => {
                if (on) await enablePush();
                else await disablePush();
                return on ? "Powiadomienia włączone." : "Powiadomienia wyłączone.";
              });
            }}
            label="Powiadamiaj na tym urządzeniu"
            hint={
              admin
                ? "Nowa usterka, wiadomość od kierowcy, protokół auta i brak protokołu według grafiku."
                : "Odpowiedź szefa floty, jutrzejsza zmiana (wieczorem) i przypomnienie o protokole auta."
            }
          />
          {busy === "switch" ? (
            <p role="status" className="flex items-center gap-2 text-[0.8125rem] text-ink-2">
              <Spinner className="h-3.5 w-3.5" />
              Chwila, zapisuję
            </p>
          ) : state === "on" ? (
            <div>
              <Button size="sm" onClick={() => void run("test", testPush)} disabled={busy !== null}>
                {busy === "test" ? <Spinner /> : <Bell size={16} />}
                Wyślij próbne
              </Button>
            </div>
          ) : null}
        </div>
      ) : state === "install" ? (
        <div className="text-[0.875rem] leading-relaxed text-ink-2">
          <p>Na iPhonie powiadomienia działają po dodaniu FlotBase do ekranu początkowego:</p>
          <ol className="mt-2 list-decimal pl-5">
            <li>W Safari stuknij Udostępnij.</li>
            <li>Wybierz „Do ekranu początkowego” i zatwierdź.</li>
            <li>Otwórz FlotBase z nowej ikony, zaloguj się i włącz powiadomienia tutaj.</li>
          </ol>
        </div>
      ) : (
        <p className="text-[0.875rem] leading-relaxed text-ink-2">
          {state === "blocked"
            ? "Powiadomienia z tej strony są zablokowane. Odblokuj je w ustawieniach przeglądarki albo telefonu przy FlotBase i odśwież stronę."
            : "Ta przeglądarka nie obsługuje powiadomień. Na telefonie z Androidem użyj Chrome, na iPhonie Safari."}
        </p>
      )}
    </Panel>
  );
}

const HINT_KEY = "postoj-push-hint";

/** Jednorazowa zachęta na pulpicie. Zamknięta nie wraca na tym urządzeniu. */
export function PushHint() {
  const { state } = usePush();
  const mode = useSession((s) => s.mode);
  const admin = useSession((s) => s.role) === "admin";
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HINT_KEY) === "1";
    } catch {
      return false;
    }
  });
  if (hidden || mode !== "cloud" || (state !== "off" && state !== "install")) return null;
  return (
    <div className="mb-4 flex items-center gap-3 rounded-panel border border-line bg-surface py-2.5 pr-2 pl-4 shadow-panel">
      <Bell size={19} className="shrink-0 text-green-ink" />
      <p className="min-w-0 flex-1 text-[0.875rem] leading-snug text-ink-2">
        {admin
          ? "Usterki i protokoły mogą przychodzić od razu na telefon. "
          : "Odpowiedzi szefa i jutrzejsze zmiany mogą przychodzić na telefon. "}
        <Link to="/ustawienia" className="font-medium whitespace-nowrap text-green-ink hover:underline">
          Włącz powiadomienia
        </Link>
      </p>
      <button
        type="button"
        onClick={() => {
          setHidden(true);
          try {
            localStorage.setItem(HINT_KEY, "1");
          } catch {
            /* pamięć wyłączona: podpowiedź wróci po odświeżeniu */
          }
        }}
        aria-label="Ukryj podpowiedź"
        className="press flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-ink-3 hover:bg-sunken hover:text-ink"
      >
        <X size={16} />
      </button>
    </div>
  );
}
