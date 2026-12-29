import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { useLocation } from "react-router-dom";
import type { Location } from "react-router-dom";
import { slideBetween } from "./slide";
import type { Slide } from "./slide";

/* Przejście między ekranami: przeglądarka robi zdjęcie starego ekranu,
   a nowy wjeżdża na nie jak płachta (View Transitions). Ruch jest w styles.css.
   Bez tej funkcji w przeglądarce albo przy ograniczonym ruchu zostaje
   zwykłe, krótkie pojawienie się ekranu. */

const SlideContext = createContext<Slide | null>(null);

/** Czy bieżący ekran właśnie wjechał (i w którą stronę). */
export const useSlide = () => useContext(SlideContext);

const matches = (query: string) => window.matchMedia(query).matches;

/** Podaje adres z opóźnieniem jednej klatki: tyle trwa zdjęcie starego ekranu. */
export function PageSlide({ children }: { children: (shown: Location) => ReactNode }) {
  const location = useLocation();
  const [state, setState] = useState<{ shown: Location; slide: Slide | null }>({ shown: location, slide: null });
  const last = useRef(location);

  useLayoutEffect(() => {
    if (last.current === location) return;
    const from = last.current.pathname;
    last.current = location;
    /* Ten sam ekran, zmienił się tylko dopisek w adresie: nic się nie rusza. */
    if (from === location.pathname) {
      setState((s) => ({ ...s, shown: location }));
      return;
    }
    const slide = slideBetween(from, location.pathname, matches("(min-width: 1024px)"));
    const plain = () => setState({ shown: location, slide: null });
    if (!slide || document.hidden || !document.startViewTransition || matches("(prefers-reduced-motion: reduce)")) {
      plain();
      return;
    }
    const root = document.documentElement;
    root.dataset.slide = slide;
    const run = document.startViewTransition(() => flushSync(() => setState({ shown: location, slide })));
    current = run;
    /* Szybkie kliknięcie w kolejną zakładkę przerywa ruch: to nie błąd. */
    run.ready.catch(() => undefined);
    run.finished
      .catch(() => undefined)
      .then(() => {
        if (current !== run) return;
        current = null;
        delete root.dataset.slide;
      });
  }, [location]);

  useEffect(() => {
    window.addEventListener("click", clickThrough);
    return () => window.removeEventListener("click", clickThrough);
  }, []);

  return <SlideContext.Provider value={state.slide}>{children(state.shown)}</SlideContext.Provider>;
}

let current: ViewTransition | null = null;

/* W trakcie ruchu przeglądarka pokazuje obrazy ekranów i klik trafia w pustkę.
   Klik w menu, które stoi w miejscu, kończy ruch i działa od razu. Kliku
   w jadący ekran nie powtarzamy: pod palcem mógłby już być inny przycisk. */
function clickThrough(e: MouseEvent) {
  const run = current;
  if (!run || e.target !== document.documentElement) return;
  const { clientX, clientY } = e;
  run.skipTransition();
  void run.finished
    .catch(() => undefined)
    .then(() =>
      requestAnimationFrame(() => {
        const hit = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("a, button");
        if (hit?.closest(".stay-side, .stay-top, .stay-bottom")) hit.click();
      }),
    );
}

const LETTER_MS = 26;

/** Tytuł ekranu: po wjeździe rozwija się litera po literze, potem jest zwykłym tekstem. */
export function SlideTitle({ children }: { children: string }) {
  const slide = useSlide();
  const [moving, setMoving] = useState(slide !== null);
  /* Tylko pierwszy tytuł: późniejsza zmiana tekstu nie powtarza ruchu. */
  const length = useRef(children.length).current;

  useEffect(() => {
    if (!moving) return;
    const t = window.setTimeout(() => setMoving(false), 900 + length * LETTER_MS);
    return () => window.clearTimeout(t);
  }, [moving, length]);

  if (!moving) return children;
  let i = 0;
  return (
    <>
      <span className="sr-only">{children}</span>
      <span aria-hidden="true" className="title-letters">
        {children.split(" ").map((word, w) => (
          <span key={w}>
            {w > 0 ? " " : null}
            <span className="inline-block whitespace-nowrap">
              {[...word].map((letter, l) => (
                <span key={l} className="title-letter" style={{ "--i": i++ } as React.CSSProperties}>
                  {letter}
                </span>
              ))}
            </span>
          </span>
        ))}
      </span>
    </>
  );
}
