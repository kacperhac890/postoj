import { useState } from "react";
import { Link } from "react-router-dom";
import { ClockCountdown } from "@phosphor-icons/react";
import type { MissingProtocol } from "../domain/expected";
import { plural, toIso } from "../domain/format";
import { DUTY_LABEL, addDays, dayLabel } from "../domain/schedule";
import { useFleet } from "../store/useFleet";
import { Panel, Plate } from "./kit";

export const kindGenitive = (m: Pick<MissingProtocol, "kind">) => (m.kind === "odbior" ? "odbioru" : "zdania");

/** „dzisiejsza dniówka”, „wczorajsza nocka”, „nocka 27.12”. */
export function shiftName(m: Pick<MissingProtocol, "date" | "duty">) {
  const today = toIso(new Date());
  const duty = DUTY_LABEL[m.duty].toLowerCase();
  if (m.date === today) return `dzisiejsza ${duty}`;
  if (m.date === addDays(today, -1)) return `wczorajsza ${duty}`;
  return `${duty} ${dayLabel(m.date).date}`;
}

const SHORT = 4;

/** Lista braków nad protokołami. Kierowca dostaje od razu link do nowego protokołu. */
export function MissingList({ list, admin }: { list: MissingProtocol[]; admin: boolean }) {
  const vehicles = useFleet((s) => s.vehicles);
  const drivers = useFleet((s) => s.drivers);
  const [all, setAll] = useState(false);
  if (list.length === 0) return null;
  const plate = (id: string) => vehicles.find((v) => v.id === id)?.plate ?? "auto";
  const name = (id: string) => drivers.find((d) => d.id === id)?.name ?? "kierowca";
  return (
    <Panel
      title="Brakuje według grafiku"
      aside={`${list.length} ${plural(list.length, "protokół", "protokoły", "protokołów")}`}
      flush
      className="mb-4"
    >
      <ul>
        {(all ? list : list.slice(0, SHORT)).map((m) => (
          <li key={m.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2.5 last:border-b-0 md:px-5">
            <ClockCountdown size={17} className="shrink-0 text-amber" />
            <Plate>{plate(m.vehicleId)}</Plate>
            <span className="min-w-0 text-[0.875rem] text-ink">
              Brak protokołu {kindGenitive(m)}
              <span className="text-ink-2">
                , {shiftName(m)}
                {admin ? `, ${name(m.driverId)}` : ""}
              </span>
            </span>
            {admin ? null : (
              <Link to="/protokoly/nowy" className="ml-auto text-[0.8125rem] font-medium text-green-ink hover:underline">
                Zrób teraz
              </Link>
            )}
          </li>
        ))}
      </ul>
      {list.length > SHORT ? (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="w-full border-t border-line px-4 py-2.5 text-left text-[0.8125rem] font-medium text-green-ink hover:bg-sunken/60 md:px-5"
        >
          {all ? "Pokaż mniej" : `Pokaż wszystkie (${list.length})`}
        </button>
      ) : null}
    </Panel>
  );
}
