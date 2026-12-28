import { useSyncExternalStore } from "react";

/* Motyw: jasny, ciemny albo za ustawieniem systemu (domyślnie).
   Wybór zostaje w tej przeglądarce. Atrybut data-theme na <html>
   przełącza tokeny kolorów w styles.css. */

export type ThemePref = "system" | "light" | "dark";

const KEY = "postoj-theme";
const media = () => window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

let pref: ThemePref = typeof window === "undefined" ? "system" : readPref();

function resolved(): "light" | "dark" {
  if (pref !== "system") return pref;
  return media().matches ? "dark" : "light";
}

function apply() {
  const theme = resolved();
  const root = document.documentElement;
  root.dataset.theme = theme;
  /* Pasek przeglądarki na telefonie w kolorze płótna. */
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#0f1513" : "#f4f6f5");
  listeners.forEach((l) => l());
}

export function initTheme() {
  apply();
  media().addEventListener("change", () => {
    if (pref === "system") apply();
  });
}

export function setThemePref(next: ThemePref) {
  pref = next;
  try {
    if (next === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    /* Bez dostępu do pamięci przeglądarki wybór działa do zamknięcia karty. */
  }
  apply();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useTheme() {
  const p = useSyncExternalStore(subscribe, () => pref);
  const theme = useSyncExternalStore(subscribe, resolved);
  return { pref: p, theme };
}
