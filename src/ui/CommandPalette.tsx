import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowElbowDownLeft,
  CalendarBlank,
  Calculator,
  Car,
  ClipboardText,
  GearSix,
  Gauge,
  IdentificationCard,
  MagnifyingGlass,
  Plus,
  Receipt,
  Wrench,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { useIssues } from "../data/issues";
import { useSession } from "../data/session";
import { STATUS_LABEL } from "../domain/labels";
import { useFleet } from "../store/useFleet";
import { fold } from "./Filters";
import { Plate, cn } from "./kit";

/* ------------------------------------------------------------------
   Wyszukiwarka: Ctrl+K (Cmd+K na Macu) albo „/” z dowolnego ekranu.
   Jedno pole przenosi do ekranu, auta, kierowcy, usterki albo akcji,
   bez szukania w menu. Na telefonie otwiera ją lupa w górnym pasku.
   ------------------------------------------------------------------ */

type Group = "Akcje" | "Ekrany" | "Auta" | "Kierowcy" | "Usterki";

interface Item {
  id: string;
  group: Group;
  label: string;
  detail?: string;
  /** Dodatkowe słowa, po których da się znaleźć pozycję. */
  keywords?: string;
  icon: Icon;
  plate?: string;
  to: string;
}

const listeners = new Set<(open: boolean) => void>();
/** Otwiera wyszukiwarkę z dowolnego miejsca (przycisk w menu, lupa). */
export function openPalette() {
  listeners.forEach((l) => l(true));
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const PALETTE_SHORTCUT = isMac ? "⌘K" : "Ctrl K";

const GROUP_ORDER: Group[] = ["Akcje", "Ekrany", "Auta", "Kierowcy", "Usterki"];

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const role = useSession((s) => s.role);
  const vehicles = useFleet((s) => s.vehicles);
  const drivers = useFleet((s) => s.drivers);
  const issues = useIssues((s) => s.issues);
  const admin = role === "admin";

  /* Skrót klawiszowy i otwieranie z zewnątrz. */
  useEffect(() => {
    const set = (v: boolean) => setOpen(v);
    listeners.add(set);
    const onKey = (e: globalThis.KeyboardEvent) => {
      const typing =
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      listeners.delete(set);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      setQuery("");
      setActive(0);
      el.showModal();
      input.current?.focus();
    }
    if (!open && el.open) el.close();
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const list: Item[] = [];
    const plateOf = new Map(vehicles.map((v) => [v.id, v.plate]));

    if (admin) {
      list.push(
        { id: "a-entry", group: "Akcje", label: "Wpisz rozliczenie tygodnia", keywords: "utarg wypłata", icon: Receipt, to: "/rozliczenia" },
        { id: "a-car", group: "Akcje", label: "Dodaj auto", keywords: "nowe samochód", icon: Plus, to: "/flota?nowe=1" },
        { id: "a-driver", group: "Akcje", label: "Dodaj kierowcę", keywords: "nowy zaproś", icon: Plus, to: "/kierowcy?nowe=1" },
      );
    }
    list.push({ id: "a-protocol", group: "Akcje", label: "Odbierz albo zdaj auto", keywords: "protokół przebieg wyposażenie zdjęcia", icon: ClipboardText, to: "/protokoly/nowy" });
    list.push({ id: "a-issue", group: "Akcje", label: "Zgłoś usterkę", keywords: "awaria zepsute", icon: Wrench, to: "/usterki?nowe=1" });

    const pages: Array<[string, string, Icon, string?]> = admin
      ? [
          ["/", "Pulpit", Gauge, "wynik tydzień"],
          ["/grafik", "Grafik", CalendarBlank, "zmiany dniówki nocki"],
          ["/flota", "Flota", Car, "auta samochody przeglądy oc"],
          ["/protokoly", "Protokoły", ClipboardText, "odbiór zdanie auta przebieg wyposażenie"],
          ["/usterki", "Usterki", Wrench, "awarie czat"],
          ["/kierowcy", "Kierowcy", IdentificationCard, "zaproszenia"],
          ["/rozliczenia", "Rozliczenia", Receipt, "wypłaty czynsze"],
          ["/kalkulator", "Kalkulator", Calculator, "symulacja próg rentowności"],
          ["/ustawienia", "Ustawienia", GearSix, "stawki procent motyw ciemny konto"],
        ]
      : [
          ["/", "Pulpit", Gauge],
          ["/grafik", "Grafik", CalendarBlank, "zmiany"],
          ["/flota", "Flota", Car, "auta"],
          ["/protokoly", "Protokoły", ClipboardText, "odbiór zdanie auta"],
          ["/usterki", "Usterki", Wrench],
          ["/rozliczenia", "Moje rozliczenia", Receipt, "wypłaty"],
          ["/ustawienia", "Konto", GearSix, "hasło motyw"],
        ];
    for (const [to, label, icon, keywords] of pages) list.push({ id: `p-${to}`, group: "Ekrany", label, icon, to, keywords });

    if (admin) {
      for (const v of vehicles)
        list.push({
          id: `v-${v.id}`,
          group: "Auta",
          label: v.model,
          plate: v.plate,
          detail: STATUS_LABEL[v.status],
          keywords: `${v.plate} ${v.plate.replace(/\s/g, "")}`,
          icon: Car,
          to: `/flota?id=${v.id}`,
        });
      for (const d of drivers)
        list.push({
          id: `d-${d.id}`,
          group: "Kierowcy",
          label: d.name,
          detail: d.active ? (d.student ? "student" : undefined) : "nieaktywny",
          keywords: d.email ?? "",
          icon: IdentificationCard,
          to: `/kierowcy?id=${d.id}`,
        });
    }

    for (const i of issues) {
      if (i.status === "resolved" || !plateOf.has(i.vehicleId)) continue;
      list.push({
        id: `i-${i.id}`,
        group: "Usterki",
        label: i.title,
        plate: plateOf.get(i.vehicleId),
        detail: i.urgent ? "auto stoi" : i.status === "progress" ? "w naprawie" : "zgłoszona",
        keywords: plateOf.get(i.vehicleId),
        icon: Wrench,
        to: `/usterki/${i.id}`,
      });
    }
    return list;
  }, [admin, vehicles, drivers, issues]);

  /* Każde słowo zapytania musi się gdzieś znaleźć, bez polskich znaków
     i wielkości liter: „zs50” znajdzie ZS 5093L, „mart” Martę W. */
  const results = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const found = words.length
      ? items.filter((it) => {
          const hay = fold(`${it.label} ${it.plate ?? ""} ${it.detail ?? ""} ${it.keywords ?? ""} ${it.group}`).replace(/\s/g, " ");
          const compact = hay.replace(/\s/g, "");
          return words.every((w) => hay.includes(w) || compact.includes(w));
        })
      : items.filter((it) => it.group === "Akcje" || it.group === "Ekrany");
    const limited: Item[] = [];
    for (const g of GROUP_ORDER) limited.push(...found.filter((it) => it.group === g).slice(0, words.length ? 6 : 12));
    return limited;
  }, [items, query]);

  useEffect(() => setActive(0), [query]);

  /* Zaznaczona pozycja zawsze na widoku przy chodzeniu strzałkami. */
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function go(item: Item | undefined) {
    if (!item) return;
    setOpen(false);
    navigate(item.to);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(results[active]);
    }
  }

  let lastGroup: Group | null = null;
  const rows: ReactNode[] = [];
  results.forEach((it, i) => {
    if (it.group !== lastGroup) {
      lastGroup = it.group;
      rows.push(
        <div key={`g-${it.group}`} className="px-3 pt-3 pb-1 text-[0.75rem] font-medium text-ink-3" role="presentation">
          {it.group}
        </div>,
      );
    }
    const on = i === active;
    rows.push(
      <button
        key={it.id}
        type="button"
        role="option"
        aria-selected={on}
        data-index={i}
        onMouseMove={() => setActive(i)}
        onClick={() => go(it)}
        className={cn(
          "flex w-full items-center gap-3 rounded-control px-3 py-2 text-left text-[0.9375rem]",
          on ? "bg-sunken text-ink" : "text-ink-2",
        )}
      >
        <span
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-control transition-colors duration-100",
            on ? "bg-green text-on-green" : "bg-sunken text-ink-2",
          )}
        >
          <it.icon size={16} />
        </span>
        {it.plate ? <Plate>{it.plate}</Plate> : null}
        <span className="min-w-0 flex-1 truncate font-medium text-ink">{it.label}</span>
        {it.detail ? <span className="shrink-0 text-[0.8125rem] text-ink-3">{it.detail}</span> : null}
        {on ? <ArrowElbowDownLeft size={14} className="shrink-0 text-ink-3" aria-hidden="true" /> : null}
      </button>,
    );
  });

  return (
    <dialog
      ref={dialog}
      aria-label="Szukaj w aplikacji"
      onClose={() => setOpen(false)}
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
      className="palette m-0 h-full max-h-none w-full max-w-none bg-transparent p-0"
    >
      <div className="pointer-events-none flex h-full items-start justify-center px-3 pt-[min(14vh,120px)] sm:px-6">
        <div className="palette-panel pointer-events-auto flex max-h-[min(560px,72dvh)] w-full max-w-[600px] flex-col overflow-hidden rounded-panel border border-line bg-surface shadow-pop">
          <div className="flex items-center gap-3 border-b border-line px-4">
            <MagnifyingGlass size={18} className="shrink-0 text-ink-3" />
            <input
              ref={input}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={admin ? "Szukaj auta, kierowcy, ekranu…" : "Szukaj ekranu albo usterki…"}
              aria-label="Szukaj"
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-list"
              className="h-14 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-3"
              autoComplete="off"
              spellCheck={false}
            />
            <kbd className="hidden rounded-[5px] border border-line px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink-3 sm:inline">Esc</kbd>
          </div>
          <div ref={listRef} id="palette-list" role="listbox" className="overflow-y-auto overscroll-contain p-1.5 pb-2">
            {results.length > 0 ? (
              rows
            ) : (
              <p className="px-3 py-8 text-center text-[0.875rem] text-ink-2">Nic nie pasuje do „{query.trim()}”.</p>
            )}
          </div>
          <div className="hidden items-center gap-4 border-t border-line px-4 py-2 text-[0.75rem] text-ink-3 sm:flex">
            <span>
              <kbd className="font-mono">↑ ↓</kbd> wybór
            </span>
            <span>
              <kbd className="font-mono">Enter</kbd> otwórz
            </span>
            <span className="ml-auto">
              Z dowolnego ekranu: <kbd className="font-mono">{PALETTE_SHORTCUT}</kbd> albo <kbd className="font-mono">/</kbd>
            </span>
          </div>
        </div>
      </div>
    </dialog>
  );
}
