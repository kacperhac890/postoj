import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button, cn } from "./kit";

/* Wynik wysyłki na cały ekran: kółko ładowania domyka się i pojawia się
   w nim ptaszek albo X. Nie da się go przeoczyć z telefonem w ręku. */

export type SendPhase = "sending" | "ok" | "error";

const SLOW_MS = 15_000;

export function SendStatus({
  phase,
  progress,
  title,
  children,
  onRetry,
  onBack,
}: {
  phase: SendPhase;
  /** Jaka część już dotarła, od 0 do 1. */
  progress: number;
  title: string;
  children?: ReactNode;
  onRetry: () => void;
  onBack: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);

  /* Słaby zasięg: po chwili bez postępu mówimy, że to nadal trwa. */
  useEffect(() => {
    setSlow(false);
    if (phase !== "sending") return;
    const t = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(t);
  }, [phase, progress]);

  const shown = phase === "sending" ? 0.14 + 0.72 * progress : 1;

  return (
    <dialog
      ref={ref}
      className="send-status"
      aria-labelledby="send-status-title"
      /* Esc nie chowa wysyłki. Przy błędzie znaczy to samo co powrót. */
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        if (phase === "error") onBack();
      }}
      onCancel={(e) => e.preventDefault()}
    >
      <div className="flex h-full flex-col items-center justify-center gap-6 px-6 text-center">
        <svg viewBox="0 0 96 96" className={cn("h-28 w-28", phase === "error" && "send-shake")} fill="none" aria-hidden="true">
          <circle cx="48" cy="48" r="42" strokeWidth="5" className="stroke-line" />
          <g className={cn("send-ring", phase === "sending" && "is-turning")}>
            <circle
              cx="48"
              cy="48"
              r="42"
              strokeWidth="5"
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray="1 1"
              strokeDashoffset={1 - shown}
              transform="rotate(-90 48 48)"
              className={cn("send-arc", phase === "error" ? "stroke-red" : "stroke-green")}
            />
          </g>
          {phase === "ok" ? (
            <path d="M31 49.5 43 61.5 66 36.5" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" pathLength={1} className="send-draw stroke-green" />
          ) : null}
          {phase === "error" ? (
            <>
              <path d="M35 35 61 61" strokeWidth="6" strokeLinecap="round" pathLength={1} className="send-draw stroke-red" />
              <path d="M61 35 35 61" strokeWidth="6" strokeLinecap="round" pathLength={1} className="send-draw second stroke-red" />
            </>
          ) : null}
        </svg>

        <div role={phase === "error" ? "alert" : "status"} className="flex min-h-[4.5rem] flex-col items-center gap-1.5">
          <h2 id="send-status-title" className="text-[1.25rem] font-semibold text-ink">
            {title}
          </h2>
          <div className="max-w-[38ch] text-[0.9375rem] leading-relaxed text-pretty text-ink-2">
            {phase === "sending" && slow ? "To trwa dłużej niż zwykle, pewnie przez słaby zasięg. Nie zamykaj strony." : children}
          </div>
        </div>

        {phase === "error" ? (
          <div className="enter flex w-full max-w-[20rem] flex-col gap-2">
            <Button variant="primary" onClick={onRetry} autoFocus className="h-12">
              Spróbuj ponownie
            </Button>
            <Button variant="quiet" onClick={onBack} className="h-11">
              Wróć do protokołu
            </Button>
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
