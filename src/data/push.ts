import { create } from "zustand";
import { describeError, supabase } from "./cloud";

/* Powiadomienia na tym urządzeniu. Zgodę daje przeglądarka, adres urządzenia
   trafia do bazy (postoj_push_save), a wysyła funkcja Edge postoj-push. */

export type PushState =
  /** Jeszcze nie wiadomo. */
  | "unknown"
  /** Przeglądarka nie obsługuje powiadomień. */
  | "unsupported"
  /** iPhone: działa dopiero po dodaniu do ekranu początkowego. */
  | "install"
  /** Zablokowane w ustawieniach przeglądarki. */
  | "blocked"
  | "off"
  | "on";

export const usePush = create<{ state: PushState }>(() => ({ state: "unknown" }));

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/* iPad przedstawia się jak Mac, poznajemy go po dotyku. */
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Aplikacja otwarta z ikony na ekranie głównym. */
export const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

function db() {
  if (!supabase) throw new Error("Baza danych nie jest skonfigurowana.");
  return supabase;
}

const subscription = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null;

async function save(sub: PushSubscription) {
  const { keys } = sub.toJSON();
  const { error } = await db().rpc("postoj_push_save", {
    p_endpoint: sub.endpoint,
    p_p256dh: keys?.p256dh ?? "",
    p_auth: keys?.auth ?? "",
  });
  if (error) throw error;
}

async function call<T>(action: "key" | "test"): Promise<T> {
  const { data, error } = await db().functions.invoke("postoj-push", { body: { action } });
  if (!error) return data as T;
  let message = "";
  try {
    message = ((await (error as { context?: Response }).context?.json()) as { error?: string } | undefined)?.error ?? "";
  } catch {
    /* odpowiedź bez JSON: funkcji nie ma na serwerze */
  }
  throw new Error(message || "Powiadomienia nie są jeszcze włączone na serwerze (funkcja postoj-push).");
}

/** Po zalogowaniu: stan tego urządzenia. Włączone urządzenie przypisuje się
    do obecnego konta, na wypadek wspólnego telefonu. */
export async function checkPush() {
  if (!supported()) return usePush.setState({ state: isIos() && !isInstalled() ? "install" : "unsupported" });
  if (Notification.permission === "denied") return usePush.setState({ state: "blocked" });
  try {
    const sub = Notification.permission === "granted" ? await subscription() : null;
    if (sub) await save(sub);
    usePush.setState({ state: sub ? "on" : "off" });
  } catch {
    usePush.setState({ state: "off" });
  }
}

const bytes = (key: string) => Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** Włącza powiadomienia. Pytanie o zgodę musi iść zaraz po kliknięciu, przed czymkolwiek innym. */
export async function enablePush() {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    usePush.setState({ state: permission === "denied" ? "blocked" : "off" });
    throw new Error("Bez zgody przeglądarki nie możemy wysyłać powiadomień.");
  }
  const { key } = await call<{ key: string }>("key");
  await navigator.serviceWorker.register("./sw.js");
  const worker = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: bytes(key) };
  let sub: PushSubscription;
  try {
    sub = await worker.pushManager.subscribe(options);
  } catch {
    /* Zapisany wcześniej z innym kluczem: zaczynamy od nowa. */
    await (await worker.pushManager.getSubscription())?.unsubscribe();
    try {
      sub = await worker.pushManager.subscribe(options);
    } catch {
      throw new Error("Przeglądarka nie włączyła powiadomień. Sprawdź jej ustawienia i spróbuj jeszcze raz.");
    }
  }
  await save(sub);
  usePush.setState({ state: "on" });
}

/** Wyłącza powiadomienia na tym urządzeniu, także przy wylogowaniu. */
export async function disablePush() {
  if (!supported()) return;
  const sub = await subscription();
  if (sub) {
    /* Najpierw baza, potem przeglądarka. Gdy baza nie odpowie, martwy adres usunie funkcja przy wysyłce. */
    await db().rpc("postoj_push_remove", { p_endpoint: sub.endpoint });
    await sub.unsubscribe();
  }
  usePush.setState({ state: "off" });
}

export async function testPush(): Promise<string> {
  try {
    const { devices, sent } = await call<{ devices: number; sent: number }>("test");
    if (devices === 0) throw new Error("To urządzenie nie jest zapisane. Wyłącz i włącz powiadomienia.");
    if (sent === 0) throw new Error("Powiadomienie nie wyszło. Wyłącz i włącz powiadomienia, potem spróbuj ponownie.");
    return "Wysłane. Powiadomienie powinno przyjść za chwilę.";
  } catch (err) {
    throw new Error(describeError(err));
  }
}

/** Kliknięte powiadomienie otwiera swój ekran w działającej aplikacji. */
export function listenForPushClicks() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (e: MessageEvent<{ type?: string; url?: string }>) => {
    if (e.data?.type === "open" && e.data.url?.startsWith("#/")) window.location.hash = e.data.url;
  });
}
