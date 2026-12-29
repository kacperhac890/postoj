import { useState } from "react";
import { ArrowCounterClockwise, Plus, Trash } from "@phosphor-icons/react";
import { num, plural } from "../domain/format";
import { SERVICE_PRESETS, kmPerDay, mileageOf, serviceStates } from "../domain/service";
import type { ServiceState } from "../domain/service";
import type { ServiceItem, Vehicle } from "../domain/types";
import { useProtocols } from "../data/protocols";
import { newId } from "../store/useFleet";
import { Badge, Button, Field, TextInput } from "./kit";
import { MileageInput } from "./ProtocolFields";

const day = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short" });

/** „za 800 km”, „240 km po terminie”. */
export const leftText = (s: Pick<ServiceState, "left">) =>
  s.left > 0 ? `za ${num(s.left)} km` : s.left === 0 ? "teraz" : `${num(-s.left)} km po terminie`;

export const serviceTone = (s: Pick<ServiceState, "level">) => (s.level === "due" ? "red" : s.level === "soon" ? "amber" : "neutral");

const km = (digits: string) => (digits === "" ? 0 : Math.min(3_000_000, Number(digits)));

/** Serwis według przebiegu w karcie auta. */
export function ServiceEditor({ v, onChange }: { v: Vehicle; onChange: (p: Partial<Vehicle>) => void }) {
  const list = useProtocols((s) => s.list);
  const latest = useProtocols((s) => s.mileage);
  const now = mileageOf(v, list, latest[v.id]);
  /* Po skasowaniu pole ma zostać puste, a nie wrócić do przebiegu z protokołu. */
  const [cleared, setCleared] = useState(false);
  const states = new Map(serviceStates(v, now?.km ?? null, kmPerDay(v, list)).map((s) => [s.item.id, s]));
  const set = (id: string, p: Partial<ServiceItem>) => onChange({ service: v.service.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  const free = SERVICE_PRESETS.filter((n) => !v.service.some((x) => x.name === n));

  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-[0.8125rem] font-medium text-ink-2">Serwis według przebiegu</legend>
      <Field
        label="Aktualny przebieg"
        hint={
          now?.from === "protocol"
            ? `Z protokołu z ${day.format(new Date(now.at))}. Aktualizuje się sam, ręcznie wpisujesz tylko wtedy, gdy się różni.`
            : "Po pierwszym protokole auta będzie się aktualizował sam."
        }
      >
        <MileageInput
          value={now && !cleared ? String(now.km) : ""}
          onChange={(d) => {
            setCleared(d === "");
            onChange(d === "" ? { odometer: null, odometerAt: "" } : { odometer: km(d), odometerAt: new Date().toISOString() });
          }}
        />
      </Field>

      {v.service.length > 0 ? (
        <ul className="mt-3 overflow-hidden rounded-control border border-line">
          {v.service.map((item) => {
            const s = states.get(item.id);
            return (
              <li key={item.id} className="border-b border-line p-3 last:border-b-0">
                <div className="flex items-center gap-2">
                  <TextInput
                    value={item.name}
                    onChange={(e) => set(item.id, { name: e.target.value })}
                    maxLength={60}
                    aria-label="Nazwa czynności"
                    placeholder="Co trzeba zrobić"
                  />
                  <button
                    type="button"
                    onClick={() => onChange({ service: v.service.filter((x) => x.id !== item.id) })}
                    aria-label={`Usuń: ${item.name || "czynność"}`}
                    className="press flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-ink-3 hover:bg-red-soft hover:text-red"
                  >
                    <Trash size={17} />
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Field label="Co ile">
                    <MileageInput
                      placeholder="np. 10 000"
                      value={item.everyKm ? String(item.everyKm) : ""}
                      onChange={(d) => set(item.id, { everyKm: km(d) })}
                    />
                  </Field>
                  <Field label="Ostatnio przy">
                    <MileageInput value={item.lastKm ? String(item.lastKm) : ""} onChange={(d) => set(item.id, { lastKm: km(d) })} />
                  </Field>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {s ? (
                    <>
                      <Badge tone={serviceTone(s)}>{leftText(s)}</Badge>
                      {s.days !== null ? (
                        <span className="num text-[0.75rem] text-ink-3">
                          około {s.days} {plural(s.days, "dzień", "dni", "dni")} jazdy
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-[0.75rem] text-ink-3">{now ? "Wpisz, co ile kilometrów." : "Wpisz aktualny przebieg."}</span>
                  )}
                  {now && item.lastKm !== now.km ? (
                    <Button size="sm" variant="quiet" className="ml-auto" onClick={() => set(item.id, { lastKm: now.km })}>
                      <ArrowCounterClockwise size={15} />
                      Zrobione teraz
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        {[...free, "Inne"].map((name) => (
          <Button
            key={name}
            size="sm"
            onClick={() =>
              onChange({ service: [...v.service, { id: newId(), name: name === "Inne" ? "" : name, everyKm: 0, lastKm: now?.km ?? 0 }] })
            }
          >
            <Plus size={14} />
            {name}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}
