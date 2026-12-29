import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Camera as CameraIcon, CaretLeft, Check, PaperPlaneRight, Plus, X } from "@phosphor-icons/react";
import { num, toIso } from "../domain/format";
import { EQUIPMENT, EXTRA_SLOTS, SHOTS, lastMileage, missingEquipment, slotLabel } from "../domain/protocol";
import type { EquipmentKey, ProtocolKind, Slot } from "../domain/protocol";
import { mainVehicle } from "../domain/schedule";
import { currentWeek } from "../domain/week";
import { describeError } from "../data/cloud";
import {
  discardDraft,
  draftTouched,
  loadProtocols,
  ownDraft,
  patchDraft,
  setDraftPhoto,
  startDraft,
  submitDraft,
  useDraft,
  useProtocols,
} from "../data/protocols";
import { useSession } from "../data/session";
import { useFleet } from "../store/useFleet";
import { Camera, ShotDiagram } from "../ui/Camera";
import type { Shot } from "../ui/Camera";
import { toast } from "../ui/Toast";
import { Button, Empty, Field, PageHeader, Panel, Segmented, Select, TextInput, cn } from "../ui/kit";
import { Spinner } from "../ui/motion";

/* Protokół auta: rodzaj i auto, zdjęcia dookoła, przebieg, wyposażenie.
   Wypełnia go kierowca z telefonem w ręku, przy aucie. */

const extraShot = (slot: Slot): Shot => ({ slot, label: slotLabel(slot), hint: "Rysa, wgniecenie, wnętrze albo coś, co warto pokazać." });

export function NewProtocol() {
  const navigate = useNavigate();
  const vehicles = useFleet((s) => s.vehicles);
  const schedule = useFleet((s) => s.schedule);
  const meId = useSession((s) => s.meId);
  const driver = useSession((s) => s.role) === "driver";
  const list = useProtocols((s) => s.list);
  const ready = useProtocols((s) => s.ready);
  const draft = useDraft((s) => s.draft);
  const [camera, setCamera] = useState<Shot[] | null>(null);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    void loadProtocols();
  }, []);

  /* Po odbiorze podpowiadamy zdanie tego samego auta. Bez wcześniejszego
     protokołu: auto z dzisiejszego grafiku albo z tego tygodnia. */
  useEffect(() => {
    if (!ready || vehicles.length === 0 || ownDraft()) return;
    const last = list.find((p) => p.mine);
    const open = last?.kind === "odbior" && vehicles.some((v) => v.id === last.vehicleId) ? last : null;
    const today = toIso(new Date());
    const planned = meId
      ? (schedule.find((a) => a.driverId === meId && a.date === today)?.vehicleId ?? mainVehicle(schedule, currentWeek(), meId))
      : null;
    startDraft(open ? "zdanie" : "odbior", open?.vehicleId ?? planned ?? "");
  }, [ready, vehicles, list, schedule, meId, draft]);

  const touched = draft ? draftTouched(draft) : false;
  useEffect(() => {
    if (!touched) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [touched]);

  const header = (
    <PageHeader title="Protokół auta" lead="Obejdź auto dookoła, zrób zdjęcia, wpisz przebieg i zaznacz, co jest w środku.">
      <Button variant="quiet" onClick={cancel} disabled={progress !== null}>
        <CaretLeft size={16} />
        {touched ? "Porzuć" : "Wróć"}
      </Button>
    </PageHeader>
  );

  function cancel() {
    if (touched && !window.confirm("Porzucić protokół? Zdjęcia i wpisane dane znikną.")) return;
    discardDraft();
    navigate("/protokoly", { replace: true });
  }

  if (vehicles.length === 0)
    return (
      <>
        {header}
        <Panel flush>
          <Empty icon={<CameraIcon size={20} />} title="Brak aut we flocie">
            Protokół dotyczy konkretnego auta. Najpierw musi się ono pojawić we Flocie.
          </Empty>
        </Panel>
      </>
    );
  if (!draft)
    return (
      <>
        {header}
        <div className="flex justify-center py-14 text-ink-3">
          <Spinner />
        </div>
      </>
    );

  const car = vehicles.find((v) => v.id === draft.vehicleId);
  const missingShots = SHOTS.filter((s) => !draft.photos[s.slot]);
  const done = SHOTS.length - missingShots.length;
  const extras = EXTRA_SLOTS.filter((s) => draft.photos[s]);
  const freeExtra = EXTRA_SLOTS.find((s) => !draft.photos[s]);
  const lacking = missingEquipment(draft.equipment);
  const km = draft.mileage === "" ? null : Number(draft.mileage);
  const known = car ? lastMileage(list, car.plate) : null;
  const sending = progress !== null;
  const sorted = [...vehicles].sort((a, b) => a.plate.localeCompare(b.plate));

  const toggle = (key: EquipmentKey) =>
    patchDraft({
      equipment: draft.equipment.includes(key) ? draft.equipment.filter((k) => k !== key) : [...draft.equipment, key],
    });

  async function submit() {
    if (sending) return;
    if (!car) return setProblem("Wybierz auto z listy.");
    if (missingShots.length > 0)
      return setProblem(`Brakuje zdjęć: ${missingShots.map((s) => s.label.toLowerCase()).join("; ")}.`);
    if (km === null) return setProblem("Wpisz przebieg z licznika.");
    if (km > 3_000_000) return setProblem("Przebieg jest za duży. Sprawdź, czy nie ma w nim dodatkowej cyfry.");
    setProblem(null);
    setProgress([0, 0]);
    try {
      const id = await submitDraft((n, all) => setProgress([n, all]));
      toast.ok(driver ? "Protokół zapisany. Szef floty już go widzi." : "Protokół zapisany.");
      navigate(`/protokoly/${id}`, { replace: true });
    } catch (err) {
      setProblem(`${describeError(err)} Nic nie zginęło: zdjęcia i dane zostają na tym ekranie.`);
      setProgress(null);
    }
  }

  return (
    <>
      {header}
      <fieldset disabled={sending} className="mx-auto flex max-w-[760px] min-w-0 flex-col gap-4">
        <Panel>
          <div className="flex flex-col gap-5">
            <Segmented<ProtocolKind>
              label="Rodzaj protokołu"
              value={draft.kind}
              onChange={(kind) => patchDraft({ kind })}
              options={[
                { value: "odbior", label: "Odbieram auto" },
                { value: "zdanie", label: "Zdaję auto" },
              ]}
            />
            <Field label="Numer rejestracyjny">
              <Select value={draft.vehicleId} onChange={(e) => patchDraft({ vehicleId: e.target.value })}>
                <option value="" disabled>
                  Wybierz auto
                </option>
                {sorted.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate}
                    {v.model ? `, ${v.model}` : ""}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Panel>

        <Panel title="Zdjęcia auta" aside={<span className="num">{done} z {SHOTS.length}</span>}>
          {missingShots.length > 0 ? (
            <Button variant="primary" onClick={() => setCamera([...missingShots])} className="mb-4 w-full sm:w-auto">
              <CameraIcon size={18} />
              {done === 0 ? "Włącz aparat" : "Zrób brakujące"}
            </Button>
          ) : null}
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {SHOTS.map((s) => (
              <Tile key={s.slot} label={s.label} url={draft.photos[s.slot]?.url} onClick={() => setCamera([s])}>
                <ShotDiagram slot={s.slot} className="h-14 w-14" />
              </Tile>
            ))}
            {extras.map((slot) => (
              <Tile
                key={slot}
                label={slotLabel(slot)}
                url={draft.photos[slot]?.url}
                onClick={() => setCamera([extraShot(slot)])}
                onRemove={() => setDraftPhoto(slot, null)}
              />
            ))}
            {freeExtra ? (
              <Tile label="Dodatkowe, jeśli trzeba" onClick={() => setCamera([extraShot(freeExtra)])}>
                <Plus size={26} />
              </Tile>
            ) : null}
          </ul>
        </Panel>

        <Panel title="Przebieg">
          <Field
            label="Stan licznika"
            hint={
              km !== null && known !== null && km < known ? (
                <span className="text-amber">To mniej niż w poprzednim protokole tego auta ({num(known)} km). Sprawdź licznik.</span>
              ) : (
                "Przepisz cały przebieg z licznika, bez liczby kilometrów zasięgu."
              )
            }
          >
            <span className="relative block">
              <TextInput
                inputMode="numeric"
                autoComplete="off"
                placeholder="np. 23185"
                value={draft.mileage === "" ? "" : num(Number(draft.mileage))}
                onChange={(e) => patchDraft({ mileage: e.target.value.replace(/\D/g, "").slice(0, 8) })}
                className="num pr-12"
              />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[0.8125rem] text-ink-3">km</span>
            </span>
          </Field>
        </Panel>

        <Panel title="Wyposażenie w aucie" aside={<span className="num">{draft.equipment.length} z {EQUIPMENT.length}</span>} flush>
          <ul>
            {EQUIPMENT.map((e) => {
              const on = draft.equipment.includes(e.key);
              return (
                <li key={e.key} className="border-b border-line last:border-b-0">
                  <label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-sunken/60 md:px-5">
                    <input type="checkbox" checked={on} onChange={() => toggle(e.key)} className="peer sr-only" />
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
        </Panel>

        <Panel>
          <Field label="Uwagi (nieobowiązkowe)">
            <textarea
              value={draft.note}
              onChange={(e) => patchDraft({ note: e.target.value })}
              rows={3}
              maxLength={1000}
              placeholder="Nowa rysa, brudne wnętrze, świecąca kontrolka"
              className="w-full resize-y rounded-control border border-line-strong bg-surface px-3 py-2 text-base text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ink-3 focus:border-green focus:shadow-[0_0_0_3px_var(--color-green-soft)] md:text-[0.9375rem] dark:bg-sunken"
            />
          </Field>
        </Panel>

        <div className="flex flex-col gap-3">
          {lacking.length > 0 ? (
            <p className="text-[0.8125rem] leading-relaxed text-ink-2">
              Zapisze się jako brak: {lacking.map((e) => e.label.toLowerCase().replace("taxi", "TAXI")).join(", ")}.
            </p>
          ) : null}
          {problem ? (
            <p role="alert" className="rounded-control bg-red-soft px-3 py-2.5 text-[0.875rem] text-red">
              {problem}
            </p>
          ) : null}
          <Button variant="primary" onClick={() => void submit()} disabled={sending} className="h-12 w-full">
            {sending ? <Spinner /> : <PaperPlaneRight size={17} weight="fill" />}
            {progress && progress[1] > 0 && progress[0] < progress[1]
              ? `Wysyłam zdjęcie ${progress[0] + 1} z ${progress[1]}`
              : sending
                ? "Zapisuję"
                : "Zapisz protokół"}
          </Button>
          <p className="text-[0.75rem] leading-snug text-ink-3">Zapisanego protokołu nie da się już zmienić.</p>
        </div>
      </fieldset>

      {camera ? <Camera shots={camera} onShot={setDraftPhoto} onClose={() => setCamera(null)} /> : null}
    </>
  );
}

function Tile({
  label,
  url,
  onClick,
  onRemove,
  children,
}: {
  label: string;
  url?: string;
  onClick: () => void;
  onRemove?: () => void;
  children?: ReactNode;
}) {
  return (
    <li className="relative min-w-0">
      <button type="button" onClick={onClick} className="press block w-full text-left" title={url ? "Zrób to zdjęcie jeszcze raz" : "Zrób zdjęcie"}>
        <span
          className={cn(
            "flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-control",
            url ? "ring-1 ring-line" : "border border-dashed border-line-strong bg-sunken/60 text-ink-2",
          )}
        >
          {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : children}
        </span>
        <span className="mt-1.5 flex items-start gap-1.5 text-[0.8125rem] leading-snug text-ink">
          {url ? <Check size={14} weight="bold" className="mt-0.5 shrink-0 text-green-ink" /> : null}
          <span>
            {label}
            {url ? <span className="sr-only">, zrobione. Kliknij, żeby powtórzyć.</span> : null}
          </span>
        </span>
      </button>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Usuń zdjęcie: ${label}`}
          className="absolute -top-2 -right-2 flex h-9 w-9 items-center justify-center"
        >
          <span className="press flex h-6 w-6 items-center justify-center rounded-full bg-ink text-bg shadow-pop">
            <X size={12} weight="bold" />
          </span>
        </button>
      ) : null}
    </li>
  );
}
