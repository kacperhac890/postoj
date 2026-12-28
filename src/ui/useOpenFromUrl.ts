import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";

/* Wejście na listę z linku: ?id=… otwiera kartę rekordu, ?nowe=1 pusty
   formularz. Parametr znika z adresu od razu, żeby odświeżenie strony
   albo powrót nie otwierały karty drugi raz. Używa tego wyszukiwarka
   i lista godzin na pulpicie. */
export function useOpenFromUrl<T extends { id: string }>(
  list: T[],
  open: (item: T) => void,
  create: () => void,
  enabled = true,
) {
  const [search, setSearch] = useSearchParams();
  const id = search.get("id");
  const fresh = search.get("nowe") === "1";

  useEffect(() => {
    if (!id && !fresh) return;
    if (enabled) {
      const item = id ? list.find((x) => x.id === id) : undefined;
      if (item) open(item);
      else if (fresh) create();
    }
    setSearch({}, { replace: true });
    // Tylko przy wejściu z parametrem: lista zmienia się przy każdej edycji.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, fresh]);
}
