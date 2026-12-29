import { Check } from "@phosphor-icons/react";
import { num } from "../domain/format";
import { EQUIPMENT } from "../domain/protocol";
import type { EquipmentKey } from "../domain/protocol";
import { TextInput, cn } from "./kit";

/* Pola protokołu wspólne dla nowego protokołu i poprawek szefa floty. */

/** Przebieg jako same cyfry, pokazany z odstępami. */
export function MileageInput({ value, onChange, placeholder = "np. 23185" }: { value: string; onChange: (digits: string) => void; placeholder?: string }) {
  return (
    <span className="relative block">
      <TextInput
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        value={value === "" ? "" : num(Number(value))}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 8))}
        className="num pr-12"
      />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[0.8125rem] text-ink-3">km</span>
    </span>
  );
}

export function EquipmentList({ value, onChange }: { value: EquipmentKey[]; onChange: (v: EquipmentKey[]) => void }) {
  return (
    <ul>
      {EQUIPMENT.map((e) => {
        const on = value.includes(e.key);
        return (
          <li key={e.key} className="border-b border-line last:border-b-0">
            <label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-sunken/60 md:px-5">
              <input
                type="checkbox"
                checked={on}
                onChange={() => onChange(on ? value.filter((k) => k !== e.key) : [...value, e.key])}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border transition-colors duration-150 peer-focus-visible:shadow-[0_0_0_3px_var(--color-green-soft)]",
                  on ? "border-green bg-green text-on-green" : "border-line-strong bg-surface",
                )}
              >
                {on ? <Check size={15} weight="bold" /> : null}
              </span>
              <span className="text-[0.9375rem] text-ink">{e.label}</span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

export function NoteInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={3}
      maxLength={1000}
      placeholder="Nowa rysa, brudne wnętrze, świecąca kontrolka"
      className="w-full resize-y rounded-control border border-line-strong bg-surface px-3 py-2 text-base text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ink-3 focus:border-green focus:shadow-[0_0_0_3px_var(--color-green-soft)] md:text-[0.9375rem] dark:bg-sunken"
    />
  );
}
