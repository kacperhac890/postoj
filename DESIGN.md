# FlotBase: zasady wyglądu

Scena: rano monitor w biurze przy rozliczeniach, w dzień telefon w aucie w słońcu, wieczorem telefon w ciemnym wnętrzu. Dlatego dwa motywy: jasny i ciemny, domyślnie za ustawieniem systemu, z wyborem w Ustawieniach (Wygląd) i szybkim przełącznikiem w panelu bocznym. Wybór zostaje w przeglądarce (`postoj-theme`), atrybut `data-theme` na `<html>` przełącza tokeny.

## Kolor (strategia: powściągliwa plus sygnał)
- Tokeny w OKLCH w `src/styles.css`. Komponenty używają tylko nazw (`bg-surface`, `text-ink`, `bg-green`, `text-on-green`), nigdy surowych kolorów. Wyjątek: tablica rejestracyjna, która wygląda tak samo w obu motywach, bo to przedmiot.
- Neutralne odcienie lekko podbarwione w stronę zieleni marki (nie krem, nie beż).
- Jasny: płótno prawie białe, panele białe z linią 1 px i bardzo miękkim cieniem. Ciemny: grafit z zielonym odcieniem, głębia z jasności powierzchni zamiast cieni.
- Akcja: butelkowa zieleń w jasnym motywie, limonka w ciemnym (`--color-green`), tekst na niej zawsze `on-green`.
- Sygnał: limonka (`--color-signal`) tylko na ciemnych pasmach: aktywna ikona nawigacji, znak, wynik tygodnia, zaznaczenie tekstu. Nigdy jako tło dużych powierzchni w jasnym motywie.
- Ciemne pasma (`green-deep`): panel nawigacji, wynik tygodnia na pulpicie, lewa kolumna logowania, powiadomienia.
- Czerwień tylko dla strat i błędów, bursztyn tylko dla terminów.

## Typografia
- Archivo Variable, jedna rodzina z osią szerokości. Nagłówki ekranów i duże kwoty w szerszym kroju (`.display`, `.figure`: stretch 112 do 118%), tekst w normalnej szerokości. Skala stała w rem, bez clamp.
- Liczby tabelaryczne. Geist Mono tylko dla tablic rejestracyjnych i kluczy tygodni.
- Brak nadtytułów wersalikami nad sekcjami.

## Pulpit
- Na górze ciemne pasmo z wynikiem tygodnia: duża kwota, jedno zdanie werdyktu i pasek przepływu (kierowcy, paliwo, auta, spółka, reszta to wynik w kolorze sygnału). Przy stracie koszty wychodzą poza przychód, nadwyżka jest kreskowana na czerwono.
- Pod spodem: lewa kolumna to sprawy do załatwienia, prawa to stawka na godzinę, obłożenie aut z grafiku i trend ośmiu tygodni.

## Kształt
- Promień 14 px dla paneli, 9 px dla kontrolek, pełny dla znaczników.
- Bez kart w kartach. Panel to powierzchnia z linią 1 px i cieniem `shadow-panel`.

## Ruch
- 140 do 260 ms dla interakcji, do 640 ms dla wejścia wykresów. Krzywa cubic-bezier(0.23, 1, 0.32, 1). Tylko transform i opacity.
- Ruch pokazuje stan albo zmianę, nie zdobi:
  - nowy ekran wchodzi krótkim uniesieniem (`.page`), wiersze list jeden po drugim (`.stagger-item`, najwyżej 12 opóźnień);
  - paski proporcji rosną od lewej i przy zmianie tygodnia dochodzą do nowej długości (`.bar-grow`, transform scaleX);
  - słupki trendu rosną od linii zera (`.bar-rise`);
  - kwoty na pulpicie i w rozliczeniach dochodzą do nowej wartości (`Tween`), startując od poprzedniej, nie od zera;
  - wskaźnik aktywnej pozycji w nawigacji przesuwa się między pozycjami;
  - komunikaty (toast) wchodzą od dołu i znikają same, błędy wiszą dłużej.
- Treść jest widoczna także bez animacji. Przy prefers-reduced-motion czasy i opóźnienia spadają do zera.

## Układ
- Komputer (od 1024 px): panel boczny 240 px z kontem i stanem zapisu, treść do 1180 px.
- Tablet (768 do 1023 px): wąska szyna 84 px z ikonami i podpisami, bez dolnej nawigacji.
- Telefon: górny pasek, dolna nawigacja z pięcioma pozycjami (kalkulator w górnym pasku), tabele zamieniają się w wiersze.
- Kierowca ma cztery pozycje: Pulpit, Grafik, Flota, Moje rozliczenia. Bez przycisków edycji.
- Grafik: na komputerze siatka tydzień × auta × dniówka i nocka (natywne pola wyboru), dziś podświetlone;
  na telefonie jeden dzień naraz z przełącznikiem dni. Konflikt: czerwona ramka (dwa auta naraz), bursztynowa
  (brak odpoczynku). Słońce i księżyc odróżniają zmiany obok nazw, nie zamiast nich.
- Pulpit na telefonie w kolejności ważności: wynik tygodnia, sprawy do załatwienia, stawka, obłożenie, trend.
- Listy aut i kierowców mają wyszukiwanie i filtry z licznikami (od czterech pozycji).

## Logowanie
- Na komputerze lewa kolumna w ciemnej zieleni z siatką pól postoju, szerokim nagłówkiem i przykładowym wynikiem tygodnia z tym samym paskiem przepływu co na pulpicie, po prawej formularz.
- Na telefonie sam formularz. Pod formularzem wejście bez konta.
