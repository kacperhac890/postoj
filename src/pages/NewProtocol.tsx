import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Camera as CameraIcon, CaretLeft, Check, PaperPlaneRight, Plus, X } from "@phosphor-icons/react";
import { num, toIso } from "../domain/format";
import { EQUIPMENT, EXTRA_SLOTS, SHOTS, lastMileage, missingEquipment, slotLabel } from "../domain/protocol";
import type { ProtocolKind, Slot } from "../domain/protocol";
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
import { SendStatus } from "../ui/SendStatus";
import type { SendPhase } from "../ui/SendStatus";
import { toast } from "../ui/Toast";
import { Button, Empty, Field, PageHeader, Panel, Segmented, Select, cn } from "../ui/kit";
import { Spinner } from "../ui/motion";
import { EquipmentList, MileageInput, NoteInput } from "../ui/ProtocolFields";

/* Protokół auta: rodzaj i auto, zdjęcia dookoła, przebieg, wyposażenie.
   Wypełnia go kierowca z telefonem w ręku, przy aucie. */

const extraShot = (slot: Slot): Shot => ({ slot, label: slotLabel(slot), hint: "Rysa, wgniecenie, wnętrze albo coś, co warto pokazać." });

/* Kółko ma być widać także przy błyskawicznym zapisie, a ptaszka zdążyć zauważyć. */
const MIN_LOADING_MS = 700;
const OK_MS = 1400;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Sending {
  phase: SendPhase;
  done: number;
  all: number;
  message?: string;
}

/** Formularz i wysyłka. Po udanym zapisie sam wraca do listy protokołów. */
export function NewProtocol() {
  const navigate = useNavigate();
  const driver = useSession((s) => s.role) === "driver";
  const [state, setState] = useState<Sending | null>(null);
  const here = useRef(false);

  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  async function send() {
    setState({ phase: "sending", done: 0, all: 0 });
    const shown = pause(MIN_LOADING_MS);
    try {
      await submitDraft((done, all) => setState({ phase: "sending", done, all }));
      await shown;
      /* Ktoś cofnął się przyciskiem przeglądarki: wynik mówi dymek, bez przenoszenia. */
      if (!here.current) return toast.ok("Protokół zapisany.");
      setState((s) => ({ done: 1, all: 1, ...s, phase: "ok" }));
      await pause(OK_MS);
      if (here.current) navigate("/protokoly", { replace: true });
    } catch (err) {
      await shown;
      const message = describeError(err);
      if (here.current) setState((s) => ({ done: 0, all: 0, ...s, phase: "error", message }));
      else toast.error(`Protokół nie został wysłany. ${message}`);
    }
  }

  return (
    <>
      <ProtocolForm sending={state !== null} onSend={() => void send()} />
      {state ? (
        <SendStatus
          phase={state.phase}
          progress={state.all > 0 ? state.done / state.all : 0}
          title={state.phase === "ok" ? "Protokół zapisany" : state.phase === "error" ? "Protokół nie został wysłany" : "Wysyłam protokół"}
          onRetry={() => void send()}
          onBack={() => setState(null)}
        >
          {state.phase === "ok" ? (
            driver ? "Szef floty już go widzi." : null
          ) : state.phase === "error" ? (
            `${state.message} Zdjęcia i wpisane dane zostały.`
          ) : state.all === 0 ? null : state.done < state.all ? (
            <span className="num">
              Zdjęcie {state.done + 1} z {state.all}
            </span>
          ) : (
            "Zapisuję dane"
          )}
        </SendStatus>
      ) : null}
    </>
  );
}

function ProtocolForm({ sending, onSend }: { sending: boolean; onSend: () => void }) {
  const navigate = useNavigate();
  const vehicles = useFleet((s) => s.vehicles);
  const schedule = useFleet((s) => s.schedule);
  const meId = useSession((s) => s.meId);
  const driver = useSession((s) => s.role) === "driver";
  const list = useProtocols((s) => s.list);
  const ready = useProtocols((s) => s.ready);
  const draft = useDraft((s) => s.draft);
  const [camera, setCamera] = useState<Shot[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    void loadProtocols();
  }, []);

  /* Po odbiorze podpowiadamy zdanie tego samego auta. Bez wcześniejszego
     protokołu: auto z dzisiejszego grafiku albo z tego tygodnia. */
  useEffect(() => {
    /* Po zapisie szkic znika, ale ekran jeszcze pokazuje wynik: nie zaczynamy nowego. */
    if (sending || !ready || vehicles.length === 0 || ownDraft()) return;
    const last = list.find((p) => p.mine);
    const open = last?.kind === "odbior" && vehicles.some((v) => v.id === last.vehicleId) ? last : null;
    const today = toIso(new Date());
    const planned = meId
      ? (schedule.find((a) => a.driverId === meId && a.date === today)?.vehicleId ?? mainVehicle(schedule, currentWeek(), meId))
      : null;
    startDraft(open ? "zdanie" : "odbior", open?.vehicleId ?? planned ?? "");
  }, [sending, ready, vehicles, list, schedule, meId, draft]);

  const touched = draft ? draftTouched(draft) : false;
  useEffect(() => {
    if (!touched) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [touched]);

  const header = (
    <PageHeader title="Protokół auta" lead="Obejdź auto dookoła, zrób zdjęcia, wpisz przebieg i zaznacz, co jest w środku.">
      <Button variant="quiet" onClick={cancel} disabled={sending}>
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
  if (!draft && sending) return null;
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
  const sorted = [...vehicles].sort((a, b) => a.plate.localeCompare(b.plate));

  function submit() {
    if (sending) return;
    if (!car) return setProblem("Wybierz auto z listy.");
    if (missingShots.length > 0)
      return setProblem(`Brakuje zdjęć: ${missingShots.map((s) => s.label.toLowerCase()).join("; ")}.`);
    if (km === null) return setProblem("Wpisz przebieg z licznika.");
    if (km > 3_000_000) return setProblem("Przebieg jest za duży. Sprawdź, czy nie ma w nim dodatkowej cyfry.");
    setProblem(null);
    onSend();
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
            <MileageInput value={draft.mileage} onChange={(mileage) => patchDraft({ mileage })} />
          </Field>
        </Panel>

        <Panel title="Wyposażenie w aucie" aside={<span className="num">{draft.equipment.length} z {EQUIPMENT.length}</span>} flush>
          <EquipmentList value={draft.equipment} onChange={(equipment) => patchDraft({ equipment })} />
        </Panel>

        <Panel>
          <Field label="Uwagi (nieobowiązkowe)">
            <NoteInput value={draft.note} onChange={(note) => patchDraft({ note })} />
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
          <Button variant="primary" onClick={submit} disabled={sending} className="h-12 w-full">
            <PaperPlaneRight size={17} weight="fill" />
            Zapisz protokół
          </Button>
          <p className="text-[0.75rem] leading-snug text-ink-3">{driver ? "Po zapisaniu poprawić go może tylko szef floty." : "Po zapisaniu możesz go jeszcze poprawić."}</p>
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
