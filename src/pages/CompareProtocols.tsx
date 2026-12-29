import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight, CaretLeft, CheckCircle, ImageBroken, MinusCircle, XCircle } from "@phosphor-icons/react";
import { carProtocols, compareProtocols, defaultPair } from "../domain/compare";
import { num, plural } from "../domain/format";
import { KIND_LABEL } from "../domain/protocol";
import type { Protocol } from "../domain/protocol";
import { describeError, protocolPhotos } from "../data/cloud";
import { loadCarProtocols, loadProtocol, useProtocols } from "../data/protocols";
import { Lightbox, Photo } from "../ui/Photos";
import { Field, PageHeader, Panel, Plate, Row, Select, cn } from "../ui/kit";
import { Spinner } from "../ui/motion";

/* Dwa protokoły tego samego auta obok siebie: to samo ujęcie przed i po,
   różnica przebiegu i wyposażenie, które zniknęło. */

const stamp = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const when = (p: Protocol) => stamp.format(new Date(p.createdAt));

function between(ms: number) {
  const h = Math.round(ms / 3_600_000);
  if (h < 1) return `${Math.max(1, Math.round(ms / 60_000))} min`;
  if (h < 48) return `${h} h`;
  const d = Math.round(h / 24);
  return `${d} ${plural(d, "dzień", "dni", "dni")}`;
}

export function CompareProtocols() {
  const { id = "" } = useParams();
  const known = useProtocols((s) => s.list);
  const [found, setFound] = useState<Protocol[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);

  /* Pełna historia tego auta: lista na ekranie protokołów kończy się na stu najnowszych. */
  useEffect(() => {
    let alive = true;
    (async () => {
      const base = useProtocols.getState().list.find((p) => p.id === id) ?? (await loadProtocol(id));
      const list = base ? await loadCarProtocols(base) : [];
      if (alive) setFound(base ? [base, ...list.filter((p) => p.id !== base.id)] : []);
    })().catch((err: unknown) => alive && setError(describeError(err)));
    return () => {
      alive = false;
    };
  }, [id]);

  const all = useMemo(() => {
    const m = new Map([...known, ...(found ?? [])].map((p) => [p.id, p]));
    return [...m.values()];
  }, [known, found]);
  const p = all.find((x) => x.id === id);
  const others = useMemo(() => (p ? carProtocols(all, p) : []), [all, p]);
  const pair = p ? (others.find((q) => q.id === chosen) ?? defaultPair(all, p)) : null;

  const back = (
    <Link
      to={p ? `/protokoly/${p.id}` : "/protokoly"}
      className="press inline-flex h-10 items-center gap-2 rounded-control px-3 text-[0.9375rem] font-medium text-ink-2 hover:bg-sunken hover:text-ink"
    >
      <CaretLeft size={16} />
      Wróć
    </Link>
  );

  return (
    <>
      <PageHeader title="Porównanie" lead="Te same ujęcia obok siebie. Kliknij zdjęcie, a strzałkami przełączysz przed i po.">
        {back}
      </PageHeader>
      {error ? (
        <Panel>
          <p className="text-[0.875rem] text-red">{error}</p>
        </Panel>
      ) : !found ? (
        <div className="flex justify-center py-14 text-ink-3">
          <Spinner />
        </div>
      ) : !p ? (
        <Panel>
          <p className="text-[0.875rem] text-ink-2">Tego protokołu już nie ma.</p>
        </Panel>
      ) : !pair ? (
        <Panel>
          <p className="flex flex-wrap items-center gap-2 text-[0.875rem] text-ink-2">
            <Plate>{p.plate}</Plate>
            To jedyny protokół tego auta. Porównanie zadziała od następnego.
          </p>
        </Panel>
      ) : (
        <Compared p={p} pair={pair} others={others} onChoose={setChosen} />
      )}
    </>
  );
}

function Compared({ p, pair, others, onChoose }: { p: Protocol; pair: Protocol; others: Protocol[]; onChoose: (id: string) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const c = compareProtocols(p, pair);

  /* Do podglądu na cały ekran: przed i po na zmianę, potem zdjęcia dodatkowe. */
  const slides = [
    ...c.shots.flatMap((s) => [
      { src: s.before, label: `Przed: ${s.label}` },
      { src: s.after, label: `Po: ${s.label}` },
    ]),
    ...c.extraBefore.map((src) => ({ src, label: "Przed: zdjęcie dodatkowe" })),
    ...c.extraAfter.map((src) => ({ src, label: "Po: zdjęcie dodatkowe" })),
  ].filter((s): s is { src: string; label: string } => s.src !== null);
  const show = (src: string) => setOpen(slides.findIndex((s) => s.src === src));

  const tile = (src: string | null, label: string) =>
    src ? (
      <button type="button" onClick={() => show(src)} aria-label={`Powiększ: ${label}`} className="press block w-full">
        <span className="block aspect-[4/3] overflow-hidden rounded-control bg-sunken ring-1 ring-line">
          <Photo photo={src} alt="" store={protocolPhotos} className="h-full w-full object-cover" />
        </span>
      </button>
    ) : (
      <span className="flex aspect-[4/3] flex-col items-center justify-center gap-1 rounded-control bg-sunken text-[0.75rem] text-ink-3">
        <ImageBroken size={20} />
        Brak zdjęcia
      </span>
    );

  const extras = c.extraBefore.length + c.extraAfter.length > 0;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
        <Panel title={<Plate>{p.plate}</Plate>} aside={`w odstępie ${between(c.ms)}`}>
          <Row label="Przejechane" value={`${c.km > 0 ? "+" : ""}${num(c.km)} km`} strong tone={c.km < 0 ? "red" : undefined} />
          <Row label="Licznik" value={`${num(c.before.mileage)} → ${num(c.after.mileage)} km`} />
          {c.km < 0 ? (
            <p className="mt-1 text-[0.8125rem] leading-snug text-red">Późniejszy przebieg jest mniejszy. Ktoś źle przepisał licznik.</p>
          ) : null}
          {others.length > 1 ? (
            <div className="mt-3 border-t border-line pt-4">
              <Field label={`${KIND_LABEL[p.kind]}, ${when(p)}, porównaj z`}>
                <Select value={pair.id} onChange={(e) => onChoose(e.target.value)}>
                  {others.map((q) => (
                    <option key={q.id} value={q.id}>
                      {KIND_LABEL[q.kind]}, {when(q)}, {q.driverName}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : null}
        </Panel>

        <Panel title="Wyposażenie">
          {c.lost.length + c.found.length === 0 ? (
            <p className="flex items-center gap-2 text-[0.875rem] text-ink">
              <CheckCircle size={18} weight="fill" className="shrink-0 text-green-ink" />
              Bez zmian między protokołami
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {c.lost.map((x) => (
                <Change key={x} icon={<XCircle size={18} weight="fill" className="text-red" />} text={x} note="zniknęło" tone="text-red" />
              ))}
              {c.found.map((x) => (
                <Change key={x} icon={<CheckCircle size={18} weight="fill" className="text-green-ink" />} text={x} note="wróciło" tone="text-green-ink" />
              ))}
            </ul>
          )}
          {c.still.length > 0 ? (
            <p className="mt-3 flex items-start gap-2 border-t border-line pt-3 text-[0.8125rem] leading-snug text-ink-2">
              <MinusCircle size={16} className="mt-px shrink-0 text-ink-3" />
              <span>Brakowało już wcześniej: {c.still.join(", ")}</span>
            </p>
          ) : null}
        </Panel>
      </div>

      <Panel flush>
        {/* Kto i kiedy: zostaje na górze przy przewijaniu zdjęć. */}
        <div className="sticky top-14 z-10 grid grid-cols-2 gap-3 rounded-t-panel border-b border-line bg-surface px-4 py-3 md:top-0 md:gap-5 md:px-5">
          {[c.before, c.after].map((q, i) => (
            <Link key={q.id} to={`/protokoly/${q.id}`} className="group min-w-0">
              <span className="flex items-center gap-1.5 text-[0.9375rem] font-semibold text-ink group-hover:underline">
                {i === 0 ? "Przed" : "Po"}
                {i === 0 ? <ArrowRight size={14} className="text-ink-3" /> : null}
              </span>
              <span className="block truncate text-[0.8125rem] text-ink-2">
                {KIND_LABEL[q.kind]}, {q.driverName}
              </span>
              <span className="num block text-[0.75rem] text-ink-3">{when(q)}</span>
            </Link>
          ))}
        </div>
        <ul className="flex flex-col gap-5 p-4 md:p-5">
          {c.shots.map((s) => (
            <li key={s.slot}>
              <p className="mb-1.5 text-[0.8125rem] font-medium text-ink-2">{s.label}</p>
              <div className="grid grid-cols-2 gap-3 md:gap-5">
                {tile(s.before, `${s.label}, przed`)}
                {tile(s.after, `${s.label}, po`)}
              </div>
            </li>
          ))}
          {extras ? (
            <li>
              <p className="mb-1.5 text-[0.8125rem] font-medium text-ink-2">Zdjęcia dodatkowe</p>
              <div className="grid grid-cols-2 items-start gap-3 md:gap-5">
                {[c.extraBefore, c.extraAfter].map((list, i) => (
                  <div key={i} className="grid gap-3 sm:grid-cols-2">
                    {list.length === 0 ? <span className="text-[0.8125rem] text-ink-3">Brak</span> : null}
                    {list.map((src) => (
                      <div key={src.slice(-60)}>{tile(src, `zdjęcie dodatkowe, ${i === 0 ? "przed" : "po"}`)}</div>
                    ))}
                  </div>
                ))}
              </div>
            </li>
          ) : null}
        </ul>
        {c.before.note || c.after.note ? (
          <div className="grid grid-cols-2 gap-3 border-t border-line px-4 py-4 md:gap-5 md:px-5">
            {[c.before, c.after].map((q) => (
              <p key={q.id} className={cn("text-[0.875rem] break-words whitespace-pre-wrap", q.note ? "text-ink" : "text-ink-3")}>
                {q.note || "Bez uwag"}
              </p>
            ))}
          </div>
        ) : null}
      </Panel>

      {open !== null && open >= 0 ? (
        <Lightbox
          photos={slides.map((s) => s.src)}
          labels={slides.map((s) => s.label)}
          store={protocolPhotos}
          start={open}
          from={`porównanie protokołów ${p.plate}`}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  );
}

function Change({ icon, text, note, tone }: { icon: ReactNode; text: string; note: string; tone: string }) {
  return (
    <li className="flex items-center gap-2 text-[0.875rem]">
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 font-medium text-ink">{text}</span>
      <span className={cn("ml-auto shrink-0 text-[0.8125rem]", tone)}>{note}</span>
    </li>
  );
}
