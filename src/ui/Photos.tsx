import { useCallback, useEffect, useRef, useState } from "react";
import type { ClipboardEvent } from "react";
import { Camera, CaretLeft, CaretRight, ImageBroken, X } from "@phosphor-icons/react";
import { describeError, photoStore } from "../data/cloud";
import { isCloudMode } from "../data/issues";
import { MAX_PHOTOS, preparePhoto } from "../data/photos";
import type { PreparedPhoto } from "../data/photos";
import type { PhotoStore } from "../data/cloud";
import { cn } from "./kit";
import { Spinner } from "./motion";
import { toast } from "./Toast";

/* Zdjęcia w usterkach: wybór przed wysłaniem, miniatury w rozmowie
   i podgląd na cały ekran. */

/* ------------------------------------------------------------------
   Wybór zdjęć
   ------------------------------------------------------------------ */

export interface PhotoPicker {
  photos: PreparedPhoto[];
  /** Ile zdjęć jest jeszcze zmniejszanych. */
  pending: number;
  add: (files: Iterable<File>) => void;
  remove: (id: string) => void;
  clear: () => void;
  /** Wklejony zrzut ekranu trafia do zdjęć, wklejony tekst zostaje tekstem. */
  onPaste: (e: ClipboardEvent) => void;
}

export function usePhotoPicker(): PhotoPicker {
  const [photos, setPhotos] = useState<PreparedPhoto[]>([]);
  const [pending, setPending] = useState(0);
  /* Zajęte miejsca liczymy od razu, zanim zdjęcia się przygotują.
     Numer wyboru odrzuca zdjęcia gotowe dopiero po wyczyszczeniu. */
  const taken = useRef(0);
  const round = useRef(0);
  const live = useRef<PreparedPhoto[]>([]);
  live.current = photos;

  const clear = useCallback(() => {
    round.current += 1;
    taken.current = 0;
    for (const p of live.current) URL.revokeObjectURL(p.url);
    setPhotos([]);
    setPending(0);
  }, []);

  useEffect(
    () => () => {
      round.current += 1;
      taken.current = 0;
      for (const p of live.current) URL.revokeObjectURL(p.url);
    },
    [],
  );

  const add = useCallback((files: Iterable<File>) => {
    const all = [...files];
    const list = all.slice(0, Math.max(0, MAX_PHOTOS - taken.current));
    if (list.length < all.length) toast.error(`Jedna wiadomość mieści najwyżej ${MAX_PHOTOS} zdjęcia.`);
    if (list.length === 0) return;
    const mine = round.current;
    taken.current += list.length;
    setPending((n) => n + list.length);
    void (async () => {
      /* Po kolei: kilka zdjęć z aparatu naraz potrafi zapchać pamięć telefonu. */
      for (const file of list) {
        try {
          const blob = await preparePhoto(file, !isCloudMode());
          if (mine !== round.current) return;
          setPhotos((p) => [...p, { id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) }]);
        } catch (err) {
          if (mine !== round.current) return;
          taken.current -= 1;
          toast.error(describeError(err));
        }
        setPending((n) => Math.max(0, n - 1));
      }
    })();
  }, []);

  const remove = useCallback((id: string) => {
    const hit = live.current.find((p) => p.id === id);
    if (!hit) return;
    URL.revokeObjectURL(hit.url);
    taken.current -= 1;
    setPhotos((p) => p.filter((x) => x.id !== id));
  }, []);

  const onPaste = useCallback(
    (e: ClipboardEvent) => {
      const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
      if (files.length === 0) return;
      e.preventDefault();
      add(files);
    },
    [add],
  );

  return { photos, pending, add, remove, clear, onPaste };
}

/** Przycisk z aparatem. Na telefonie system sam pyta: aparat czy galeria. */
export function PhotoButton({
  picker,
  disabled,
  label,
  compact = false,
}: {
  picker: PhotoPicker;
  disabled?: boolean;
  label: string;
  /** W pasku rozmowy: napis znika, gdy brakuje miejsca, zostaje ikona. */
  compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const full = picker.photos.length + picker.pending >= MAX_PHOTOS;
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          picker.add(e.target.files ?? []);
          /* To samo zdjęcie można wybrać jeszcze raz po usunięciu. */
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={disabled || full}
        aria-label={compact ? "Dodaj zdjęcia" : undefined}
        title={full ? `Najwyżej ${MAX_PHOTOS} zdjęcia w wiadomości` : "Dodaj zdjęcia"}
        className={cn(
          "press inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-control border border-line-strong bg-surface text-[0.9375rem] font-medium text-ink hover:bg-sunken disabled:pointer-events-none disabled:opacity-45",
          compact ? "px-3" : "px-4",
        )}
      >
        <Camera size={18} />
        <span className={cn(compact && "max-sm:hidden lg:max-xl:hidden")}>{label}</span>
      </button>
    </>
  );
}

/** Wybrane zdjęcia przed wysłaniem. */
export function PhotoTray({ picker, disabled }: { picker: PhotoPicker; disabled?: boolean }) {
  if (picker.photos.length + picker.pending === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Wybrane zdjęcia">
      {picker.photos.map((p, i) => (
        <li key={p.id} className="relative h-[4.5rem] w-[4.5rem]">
          <img src={p.url} alt={`Wybrane zdjęcie ${i + 1}`} className="h-full w-full rounded-control object-cover ring-1 ring-line" />
          <button
            type="button"
            onClick={() => picker.remove(p.id)}
            disabled={disabled}
            aria-label={`Usuń zdjęcie ${i + 1}`}
            className="absolute -top-2 -right-2 flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-0"
          >
            <span className="press flex h-6 w-6 items-center justify-center rounded-full bg-ink text-bg shadow-pop">
              <X size={12} weight="bold" />
            </span>
          </button>
        </li>
      ))}
      {Array.from({ length: picker.pending }, (_, i) => (
        <li
          key={`p${i}`}
          aria-label="Przygotowuję zdjęcie"
          className="flex h-[4.5rem] w-[4.5rem] items-center justify-center rounded-control bg-sunken text-ink-3"
        >
          <Spinner />
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------
   Zdjęcia w rozmowie
   ------------------------------------------------------------------ */

type UrlSource = Pick<PhotoStore, "url">;

export function Photo({
  photo,
  alt,
  className,
  store = photoStore,
}: {
  photo: string;
  alt: string;
  className: string;
  /** Skąd brać adres: domyślnie magazyn usterek. */
  store?: UrlSource;
}) {
  const local = photo.startsWith("data:");
  const [url, setUrl] = useState<string | null>(local ? photo : null);
  const [failed, setFailed] = useState(false);
  const retried = useRef(false);

  useEffect(() => {
    if (local) return;
    let alive = true;
    void store.url(photo).then((u) => {
      if (!alive) return;
      setUrl(u);
      setFailed(!u);
    });
    return () => {
      alive = false;
    };
  }, [photo, local, store]);

  if (failed)
    return (
      <span className={cn("flex flex-col items-center justify-center gap-1 text-center text-[0.6875rem] text-ink-3", className)}>
        <ImageBroken size={20} />
        Nie wczytano
      </span>
    );
  if (!url)
    return (
      <span className={cn("flex items-center justify-center text-ink-3", className)}>
        <Spinner />
      </span>
    );
  return (
    <img
      src={url}
      alt={alt}
      decoding="async"
      className={className}
      onError={() => {
        /* Adres wygasł: prosimy raz o nowy. */
        if (local || retried.current) return setFailed(true);
        retried.current = true;
        void store.url(photo, true).then((u) => (u ? setUrl(u) : setFailed(true)));
      }}
    />
  );
}

/** Miniatury w stałym rozmiarze: rozmowa nie skacze, gdy zdjęcia się wczytują. */
export function PhotoGrid({ photos, from }: { photos: string[]; from: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const one = photos.length === 1;
  return (
    <>
      <div className={cn("grid max-w-full gap-1", one ? "w-64 grid-cols-1" : "w-[18.25rem] grid-cols-2")}>
        {photos.map((p, i) => (
          <button
            key={p.slice(-60) + i}
            type="button"
            onClick={() => setOpen(i)}
            aria-label={`Powiększ zdjęcie ${i + 1} z ${photos.length}, ${from}`}
            className={cn(
              "press overflow-hidden rounded-[14px] bg-sunken ring-1 ring-line",
              one ? "h-52 w-full" : "aspect-square w-full",
            )}
          >
            <Photo photo={p} alt="" className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
      {open !== null ? <Lightbox photos={photos} start={open} from={from} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

export function Lightbox({
  photos,
  start,
  from,
  labels,
  store,
  onClose,
}: {
  photos: string[];
  start: number;
  from: string;
  /** Podpisy zdjęć, np. „Przód, strona kierowcy”. */
  labels?: string[];
  store?: UrlSource;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState(start);
  const many = photos.length > 1;
  const go = (by: number) => setAt((i) => (i + by + photos.length) % photos.length);

  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);

  const round = "press flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/70";
  return (
    <dialog
      ref={ref}
      className="lightbox"
      aria-label={`Zdjęcie ${at + 1} z ${photos.length}, ${from}`}
      onClose={onClose}
      onKeyDown={(e) => {
        if (many && e.key === "ArrowLeft") go(-1);
        if (many && e.key === "ArrowRight") go(1);
      }}
    >
      {/* Klik obok zdjęcia zamyka podgląd. */}
      <div
        className="flex h-full w-full items-center justify-center p-3 sm:p-10"
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.close();
        }}
      >
        <Photo
          key={at}
          photo={photos[at]}
          store={store}
          alt={`Zdjęcie ${at + 1} z ${photos.length}, ${from}`}
          className="max-h-full min-h-10 max-w-full min-w-10 rounded-control object-contain"
        />
      </div>
      <button type="button" onClick={() => ref.current?.close()} aria-label="Zamknij" className={cn(round, "absolute top-3 right-3")}>
        <X size={20} />
      </button>
      {labels?.[at] ? (
        <span className="absolute top-5 left-4 max-w-[calc(100%-6rem)] rounded-full bg-black/45 px-3 py-1 text-[0.8125rem] font-medium text-white">
          {labels[at]}
        </span>
      ) : null}
      {many ? (
        <>
          <button type="button" onClick={() => go(-1)} aria-label="Poprzednie" className={cn(round, "absolute bottom-4 left-4 sm:top-1/2 sm:bottom-auto")}>
            <CaretLeft size={20} />
          </button>
          <button type="button" onClick={() => go(1)} aria-label="Następne" className={cn(round, "absolute right-4 bottom-4 sm:top-1/2 sm:bottom-auto")}>
            <CaretRight size={20} />
          </button>
          <span className="num absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-black/45 px-3 py-1 text-[0.8125rem] text-white">
            {at + 1} / {photos.length}
          </span>
        </>
      ) : null}
    </dialog>
  );
}
