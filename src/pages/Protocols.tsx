import { useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowsLeftRight, CaretLeft, CheckCircle, ClipboardText, DownloadSimple, FolderSimple, PencilSimple, Plus, Trash, XCircle } from "@phosphor-icons/react";
import { num, plural, toIso } from "../domain/format";
import { EQUIPMENT, KIND_LABEL, corrections, missingEquipment, previousProtocol, slotLabel } from "../domain/protocol";
import { sameCar } from "../domain/compare";
import type { Protocol } from "../domain/protocol";
import { describeError, protocolPhotos } from "../data/cloud";
import { deleteProtocol, downloadFolder, loadOlderProtocols, loadProtocol, loadProtocols, protocolTitle, useProtocols } from "../data/protocols";
import { useMissingProtocols } from "../data/missing";
import { useSession } from "../data/session";
import { EditProtocol } from "../ui/EditProtocol";
import { MissingList } from "../ui/MissingProtocols";
import { Lightbox, Photo } from "../ui/Photos";
import { toast } from "../ui/Toast";
import { Badge, Button, Empty, PageHeader, Panel, Plate, Row, Select, cn } from "../ui/kit";
import { Spinner } from "../ui/motion";

/* Protokoły zdania i odbioru: lista i szczegóły. Szef floty widzi wszystkie,
   kierowca tylko swoje. Komputer: obok siebie. Telefon: jedno albo drugie. */

const time = new Intl.DateTimeFormat("pl-PL", { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short" });
const long = new Intl.DateTimeFormat("pl-PL", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function when(iso: string) {
  const d = new Date(iso);
  if (toIso(d) === toIso(new Date())) return `dziś ${time.format(d)}`;
  if (toIso(d) === toIso(new Date(Date.now() - 86_400_000))) return `wczoraj ${time.format(d)}`;
  return `${day.format(d)}, ${time.format(d)}`;
}

export function Protocols() {
  const { id } = useParams();
  const navigate = useNavigate();
  const admin = useSession((s) => s.role) === "admin";
  const { ready, error, list, more } = useProtocols();
  const missing = useMissingProtocols();
  const [plate, setPlate] = useState("");
  const [older, setOlder] = useState(false);
  /* Protokół z linku, starszy niż wczytana lista. */
  const [single, setSingle] = useState<Protocol | null>(null);
  const [looking, setLooking] = useState(false);

  useEffect(() => {
    void loadProtocols();
    const refresh = () => {
      if (document.visibilityState === "visible") void loadProtocols();
    };
    const t = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const plates = useMemo(() => [...new Set(list.map((p) => p.plate))].sort(), [list]);
  const shown = plate ? list.filter((p) => p.plate === plate) : list;
  const listed = id ? list.find((p) => p.id === id) : undefined;
  const current = listed ?? (single?.id === id ? single : undefined);

  useEffect(() => {
    if (!id || !ready || listed) return;
    let alive = true;
    setLooking(true);
    loadProtocol(id)
      .then((p) => alive && setSingle(p))
      .catch(() => undefined)
      .finally(() => alive && setLooking(false));
    return () => {
      alive = false;
    };
  }, [id, ready, listed]);

  async function loadMore() {
    setOlder(true);
    try {
      await loadOlderProtocols();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setOlder(false);
    }
  }

  const start = (
    <Link
      to="/protokoly/nowy"
      className="press inline-flex h-10 items-center gap-2 rounded-control bg-green px-4 text-[0.9375rem] font-medium text-on-green hover:bg-green-hover"
    >
      <Plus size={16} weight="bold" />
      Nowy protokół
    </Link>
  );

  return (
    <>
      <div className={cn(id && "max-lg:hidden")}>
        <PageHeader
          title="Protokoły"
          lead={
            admin
              ? "Odbiór i zdanie aut przez kierowców: zdjęcia, przebieg i wyposażenie."
              : "Przy odbiorze i zdaniu auta zrób zdjęcia, wpisz przebieg i zaznacz wyposażenie."
          }
        >
          {start}
        </PageHeader>
        <MissingList list={missing} admin={admin} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-start">
        <div className={cn(id && "max-lg:hidden")}>
          <Panel flush>
            {plates.length > 1 ? (
              <div className="border-b border-line p-3">
                <Select value={plate} onChange={(e) => setPlate(e.target.value)} aria-label="Pokaż auto">
                  <option value="">Wszystkie auta</option>
                  {plates.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
            {!ready ? (
              <div className="flex justify-center py-10 text-ink-3">
                <Spinner />
              </div>
            ) : error ? (
              <p className="px-4 py-5 text-[0.875rem] text-red md:px-5">{error}</p>
            ) : shown.length === 0 ? (
              <Empty icon={<ClipboardText size={20} />} title="Brak protokołów">
                {admin
                  ? "Gdy kierowca odbierze albo zda auto, protokół ze zdjęciami pojawi się tutaj."
                  : "Zanim ruszysz autem, zrób protokół odbioru. Zajmie kilka minut i chroni Cię przy cudzych rysach."}
              </Empty>
            ) : (
              <ul>
                {shown.map((p, i) => (
                  <ProtocolRow key={p.id} p={p} index={i} active={p.id === id} who={admin} />
                ))}
              </ul>
            )}
            {more ? (
              <div className="border-t border-line p-3">
                <Button variant="quiet" onClick={() => void loadMore()} disabled={older} className="w-full">
                  {older ? <Spinner /> : null}
                  Wczytaj starsze
                </Button>
              </div>
            ) : null}
          </Panel>
        </div>

        <div className={cn(!id && "max-lg:hidden")}>
          {current ? (
            <Details
              key={current.id}
              p={current}
              previous={previousProtocol(list, current)}
              comparable={more || list.some((q) => q.id !== current.id && sameCar(q, current))}
              admin={admin}
              onSaved={setSingle}
              onGone={() => navigate("/protokoly", { replace: true })}
            />
          ) : id && (!ready || looking) ? (
            <div className="flex justify-center py-14 text-ink-3">
              <Spinner />
            </div>
          ) : id ? (
            <Panel>
              <p className="text-[0.875rem] text-ink-2">
                Tego protokołu już nie ma.{" "}
                <Link to="/protokoly" className="font-medium text-green-ink hover:underline">
                  Wróć do listy
                </Link>
              </p>
            </Panel>
          ) : (
            <Panel>
              <div className="flex flex-col items-center gap-2 py-14 text-center">
                <ClipboardText size={28} className="text-ink-3" />
                <p className="text-[0.875rem] text-ink-2">Wybierz protokół z listy, żeby zobaczyć zdjęcia.</p>
              </div>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}

function ProtocolRow({ p, index, active, who }: { p: Protocol; index: number; active: boolean; who: boolean }) {
  const lacking = missingEquipment(p.equipment).length;
  return (
    <li className="stagger-item border-b border-line last:border-b-0" style={{ "--i": Math.min(index, 12) } as CSSProperties}>
      <Link
        to={`/protokoly/${p.id}`}
        aria-current={active ? "page" : undefined}
        className={cn("block px-4 py-3 transition-colors duration-150 md:px-5", active ? "bg-green-soft" : "hover:bg-sunken/60")}
      >
        <span className="flex items-center gap-2">
          <Plate>{p.plate}</Plate>
          <span className="num ml-auto shrink-0 text-[0.75rem] text-ink-3">{when(p.createdAt)}</span>
        </span>
        <span className="mt-1.5 flex items-baseline gap-2 text-[0.875rem] text-ink">
          <span className="font-medium">{KIND_LABEL[p.kind]}</span>
          <span className="num text-ink-2">{num(p.mileage)} km</span>
        </span>
        <span className="mt-1 flex items-center gap-2">
          {who ? <span className="min-w-0 truncate text-[0.75rem] text-ink-3">{p.driverName}</span> : null}
          {lacking > 0 ? (
            <Badge tone="amber">
              {lacking} {plural(lacking, "brak", "braki", "braków")}
            </Badge>
          ) : null}
        </span>
      </Link>
    </li>
  );
}

function Details({
  p,
  previous,
  comparable,
  admin,
  onSaved,
  onGone,
}: {
  p: Protocol;
  previous: Protocol | null;
  /** Jest (albo może być) drugi protokół tego auta. */
  comparable: boolean;
  admin: boolean;
  onSaved: (p: Protocol) => void;
  onGone: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState<"zip" | "delete" | null>(null);
  const lacking = missingEquipment(p.equipment).length;
  const driven = previous ? p.mileage - previous.mileage : null;

  async function save() {
    setBusy("zip");
    try {
      await downloadFolder(p);
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!window.confirm(`Usunąć protokół (${protocolTitle(p).toLowerCase()}) razem ze zdjęciami? Tego nie da się cofnąć.`)) return;
    setBusy("delete");
    try {
      await deleteProtocol(p);
      toast.ok("Protokół usunięty.");
      onGone();
    } catch (err) {
      toast.error(describeError(err));
      setBusy(null);
    }
  }

  return (
    <section className="enter flex flex-col gap-4">
      <Panel>
        <div className="flex items-center gap-2">
          <Link
            to="/protokoly"
            aria-label="Wróć do listy"
            className="press -ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-ink-2 hover:bg-sunken lg:hidden"
          >
            <CaretLeft size={18} />
          </Link>
          <Plate>{p.plate}</Plate>
          {admin ? (
            <Button variant="quiet" onClick={() => setEditing(true)} disabled={busy !== null} className="ml-auto">
              <PencilSimple size={16} />
              Edytuj
            </Button>
          ) : null}
          {admin ? (
            <button
              type="button"
              onClick={() => void remove()}
              disabled={busy !== null}
              aria-label="Usuń protokół"
              title="Usuń protokół"
              className="press flex h-9 w-9 items-center justify-center rounded-control text-ink-3 hover:bg-red-soft hover:text-red"
            >
              <Trash size={17} />
            </button>
          ) : null}
        </div>
        <h2 className="mt-2 text-[1.125rem] font-semibold text-ink">{KIND_LABEL[p.kind]} auta</h2>
        <p className="mt-0.5 text-[0.8125rem] text-ink-3">
          {p.driverName}, {long.format(new Date(p.createdAt))}, {time.format(new Date(p.createdAt))}
        </p>
        <div className="mt-4 border-t border-line pt-2">
          <Row label="Przebieg" value={`${num(p.mileage)} km`} strong />
          {previous && driven !== null ? (
            <Row
              label={`Od poprzedniego protokołu (${KIND_LABEL[previous.kind].toLowerCase()}, ${when(previous.createdAt)})`}
              value={`${driven >= 0 ? "+" : ""}${num(driven)} km`}
              tone={driven < 0 ? "red" : undefined}
            />
          ) : null}
        </div>
        {comparable ? (
          <Link
            to={`/protokoly/${p.id}/porownaj`}
            className="press mt-3 inline-flex h-10 items-center gap-2 rounded-control border border-line-strong bg-surface px-4 text-[0.9375rem] font-medium text-ink hover:bg-sunken"
          >
            <ArrowsLeftRight size={17} />
            Porównaj z innym protokołem
          </Link>
        ) : null}
        {p.note ? <p className="mt-3 rounded-control bg-sunken px-3 py-2.5 text-[0.875rem] whitespace-pre-wrap text-ink">{p.note}</p> : null}
        {p.editedAt ? (
          <div className="mt-3 text-[0.8125rem] leading-relaxed text-ink-2">
            <p>Poprawione przez szefa floty, {when(p.editedAt)}</p>
            <ul className="mt-0.5 text-ink-3">
              {corrections(p).map((c) => (
                <li key={c} className="break-words">
                  {c}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Panel>

      <Panel
        title="Zdjęcia"
        aside={
          <span className="flex items-center gap-1.5">
            <FolderSimple size={15} className="shrink-0" />
            <span className="num break-all">{p.folder}</span>
          </span>
        }
      >
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {p.photos.map((x, i) => (
            <li key={x.slot} className="min-w-0">
              <button type="button" onClick={() => setOpen(i)} aria-label={`Powiększ: ${slotLabel(x.slot)}`} className="press block w-full text-left">
                <span className="block aspect-[4/3] overflow-hidden rounded-control bg-sunken ring-1 ring-line">
                  <Photo photo={x.src} alt="" store={protocolPhotos} className="h-full w-full object-cover" />
                </span>
                <span className="mt-1.5 block text-[0.8125rem] leading-snug text-ink-2">{slotLabel(x.slot)}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4 border-t border-line pt-4">
          <Button onClick={() => void save()} disabled={busy !== null}>
            {busy === "zip" ? <Spinner /> : <DownloadSimple size={17} />}
            Pobierz folder (ZIP)
          </Button>
        </div>
      </Panel>

      <Panel
        title="Wyposażenie"
        aside={lacking === 0 ? "komplet" : `${lacking} ${plural(lacking, "brak", "braki", "braków")}`}
        flush
      >
        <ul>
          {EQUIPMENT.map((e) => {
            const has = p.equipment.includes(e.key);
            return (
              <li key={e.key} className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0 md:px-5">
                {has ? (
                  <CheckCircle size={18} weight="fill" className="shrink-0 text-green-ink" />
                ) : (
                  <XCircle size={18} weight="fill" className="shrink-0 text-red" />
                )}
                <span className={cn("text-[0.875rem]", has ? "text-ink" : "font-medium text-red")}>{e.label}</span>
                <span className={cn("ml-auto text-[0.8125rem]", has ? "text-ink-3" : "text-red")}>{has ? "jest" : "brak"}</span>
              </li>
            );
          })}
        </ul>
      </Panel>

      {editing ? <EditProtocol p={p} onClose={() => setEditing(false)} onSaved={onSaved} /> : null}
      {open !== null ? (
        <Lightbox
          photos={p.photos.map((x) => x.src)}
          labels={p.photos.map((x) => slotLabel(x.slot))}
          store={protocolPhotos}
          start={open}
          from={protocolTitle(p)}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </section>
  );
}
