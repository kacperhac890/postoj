import { useEffect, useRef, useState } from "react";
import { ArrowCounterClockwise, Camera as CameraIcon, Check, DeviceMobileCamera, Gauge, Lightning, X } from "@phosphor-icons/react";
import { describeError } from "../data/cloud";
import { isCloudMode } from "../data/issues";
import { photoFromVideo, preparePhoto } from "../data/photos";
import type { Slot } from "../domain/protocol";
import { cn } from "./kit";
import { Spinner } from "./motion";
import { toast } from "./Toast";

/* Aparat w aplikacji: prowadzi przez kolejne ujęcia i po każdym pyta, czy
   zdjęcie jest dobre. Gdy telefon nie da dostępu, zostaje jego własny aparat. */

export interface Shot {
  slot: Slot;
  label: string;
  hint: string;
}

/** Auto z góry i miejsce, w którym ma stanąć fotografujący. */
export function ShotDiagram({ slot, className }: { slot: Slot; className?: string }) {
  if (slot === "licznik") return <Gauge className={className} weight="regular" />;
  /* Przód auta jest u góry, więc strona kierowcy to lewa strona rysunku. */
  const spot: Partial<Record<Slot, [number, number]>> = {
    "przod-lewy": [9, 8],
    "przod-prawy": [55, 8],
    "tyl-prawy": [55, 56],
    "tyl-lewy": [9, 56],
  };
  const at = spot[slot];
  if (!at) return <CameraIcon className={className} />;
  const [x, y] = at;
  const [cx, cy] = [x < 32 ? 24 : 40, y < 32 ? 19 : 45];
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <rect x="21" y="12" width="22" height="40" rx="7" stroke="currentColor" strokeWidth="2" />
      <path d="M25 24c4.5-2 9.5-2 14 0M25.5 43c4.2 1.5 8.8 1.5 13 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d={`M${x} ${y}L${cx} ${cy}`} stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 3" strokeLinecap="round" />
      <circle cx={x} cy={y} r="5" className="fill-green" />
    </svg>
  );
}

type Trouble = "denied" | "none";

export function Camera({
  shots,
  onShot,
  onClose,
}: {
  /** Kolejne ujęcia do zrobienia. */
  shots: Shot[];
  onShot: (slot: Slot, blob: Blob) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const native = useRef<HTMLInputElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [at, setAt] = useState(0);
  const [ready, setReady] = useState(false);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [busy, setBusy] = useState(false);
  const [taken, setTaken] = useState<{ blob: Blob; url: string } | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [round, setRound] = useState(0);
  const shot = shots[at];

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  useEffect(() => {
    let alive = true;
    setReady(false);
    setTorch(null);
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setTrouble("none");
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1920 } },
        });
        if (!alive) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        setTrouble(null);
        const caps = s.getVideoTracks()[0]?.getCapabilities?.() as { torch?: boolean } | undefined;
        if (caps?.torch) setTorch(false);
        const v = video.current;
        if (v) {
          v.srcObject = s;
          await v.play().catch(() => undefined);
        }
      } catch (err) {
        if (alive) setTrouble((err as Error)?.name === "NotAllowedError" ? "denied" : "none");
      }
    })();
    return () => {
      alive = false;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, [round]);

  /* Telefon potrafi zabrać aparat, gdy aplikacja była w tle. */
  useEffect(() => {
    const back = () => {
      if (document.visibilityState !== "visible") return;
      const track = stream.current?.getVideoTracks()[0];
      if (track?.readyState === "ended") setRound((n) => n + 1);
      else void video.current?.play().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);

  const takenUrl = taken?.url;
  useEffect(() => {
    if (takenUrl) return () => URL.revokeObjectURL(takenUrl);
  }, [takenUrl]);

  async function hold(make: () => Promise<Blob>) {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await make();
      setTaken({ blob, url: URL.createObjectURL(blob) });
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  function accept() {
    if (!taken) return;
    onShot(shot.slot, taken.blob);
    setTaken(null);
    if (at + 1 < shots.length) setAt(at + 1);
    else dialog.current?.close();
  }

  async function toggleTorch() {
    const track = stream.current?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  }

  const round11 = "press flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/70";
  const side = "press flex h-12 min-w-0 items-center justify-center gap-2 rounded-control bg-white/12 px-3 text-[0.8125rem] font-medium text-white hover:bg-white/20";

  return (
    <dialog ref={dialog} className="lightbox" aria-label={`Aparat: ${shot.label}`} onClose={onClose}>
      <div className="relative flex h-full flex-col bg-black text-white">
        <header className="flex shrink-0 items-start gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
          <ShotDiagram slot={shot.slot} className="h-12 w-12 shrink-0 text-white [&_circle]:fill-signal" />
          <div className="min-w-0 flex-1" aria-live="polite">
            <p className="text-[1rem] font-semibold">
              {shot.label}
              {shots.length > 1 ? <span className="num ml-2 font-normal text-white/70">{at + 1} z {shots.length}</span> : null}
            </p>
            <p className="mt-0.5 text-[0.8125rem] leading-snug text-white/80">{shot.hint}</p>
          </div>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Zamknij aparat" className={round11}>
            <X size={20} />
          </button>
        </header>

        <div className="relative min-h-0 flex-1 overflow-hidden">
          <video
            ref={video}
            muted
            playsInline
            onPlaying={() => setReady(true)}
            className={cn("h-full w-full object-contain", (taken || trouble) && "invisible")}
          />
          {taken ? <img src={taken.url} alt={`Zrobione zdjęcie: ${shot.label}`} className="absolute inset-0 h-full w-full object-contain" /> : null}
          {!taken && trouble ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center">
              <DeviceMobileCamera size={36} className="text-white/70" />
              <p className="max-w-[36ch] text-[0.9375rem] leading-relaxed text-white/90">
                {trouble === "denied"
                  ? "Przeglądarka nie ma zgody na aparat. Zezwól na niego w ustawieniach strony albo zrób zdjęcie aparatem telefonu."
                  : "Nie udało się włączyć podglądu. Zrób zdjęcie aparatem telefonu."}
              </p>
              <button type="button" onClick={() => setRound((n) => n + 1)} className={side}>
                Spróbuj ponownie
              </button>
            </div>
          ) : null}
          {!taken && !trouble && !ready ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <Spinner />
            </div>
          ) : null}
          {torch !== null && !taken ? (
            <button
              type="button"
              onClick={() => void toggleTorch()}
              aria-pressed={torch}
              aria-label="Latarka"
              className={cn(round11, "absolute top-3 right-3", torch && "bg-white text-black hover:bg-white")}
            >
              <Lightning size={20} weight={torch ? "fill" : "regular"} />
            </button>
          ) : null}
        </div>

        <input
          ref={native}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void hold(() => preparePhoto(file, !isCloudMode()));
          }}
        />
        <footer className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {taken ? (
            <>
              <button type="button" onClick={() => setTaken(null)} className={side}>
                <ArrowCounterClockwise size={18} />
                Powtórz
              </button>
              <span className="h-[4.25rem]" />
              <button
                type="button"
                onClick={accept}
                className="press flex h-12 items-center justify-center gap-2 rounded-control bg-white px-3 text-[0.9375rem] font-semibold text-black"
              >
                <Check size={18} weight="bold" />
                {at + 1 < shots.length ? "Dalej" : "Gotowe"}
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => native.current?.click()} disabled={busy} className={side} title="Lepszy w nocy">
                <DeviceMobileCamera size={18} className="shrink-0" />
                <span className="text-left leading-tight">Aparat telefonu</span>
              </button>
              <button
                type="button"
                onClick={() => video.current && void hold(() => photoFromVideo(video.current!, !isCloudMode()))}
                disabled={!ready || busy || trouble !== null}
                aria-label="Zrób zdjęcie"
                className="press flex h-[4.25rem] w-[4.25rem] items-center justify-center rounded-full border-[3px] border-white disabled:opacity-35"
              >
                <span className="flex h-[3.25rem] w-[3.25rem] items-center justify-center rounded-full bg-white text-black">
                  {busy ? <Spinner /> : null}
                </span>
              </button>
              <span className="text-center text-[0.75rem] leading-snug text-white/70">W nocy lepszy jest aparat telefonu</span>
            </>
          )}
        </footer>
      </div>
    </dialog>
  );
}
