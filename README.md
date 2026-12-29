# FlotBase

Aplikacja do prowadzenia floty taxi pracującej w aplikacjach: auta, kierowcy,
tygodniowe rozliczenia i model finansowy spółki.

Nazwa techniczna (repozytorium, tabele i funkcje w bazie `postoj_*`, klucze w przeglądarce `postoj-*`)
zostaje `postoj`, żeby nie ruszać danych. FlotBase to nazwa widoczna dla użytkownika.

## Uruchomienie

```bash
npm install
npm run dev
```

Pozostałe polecenia: `npm run build`, `npm run typecheck`, `npm test`.

## Co jest w środku

- `src/domain/engine.ts`: silnik wyliczeń, czyste funkcje. Rozliczenie kierowcy za tydzień,
  wynik spółki, model miesięczny floty i próg rentowności.
- `src/domain/engine.test.ts`: testy. Liczby kontrolne pochodzą z biznesplanu
  (20 aut, 55 zł na godzinę, zysk netto 39 662,96 zł miesięcznie).
- `src/domain/seed.ts`: dane przykładowe, wymyślone i oznaczone w aplikacji.
- `src/store/useFleet.ts`: stan aplikacji zapisywany w przeglądarce (localStorage).
- `src/pages`: Pulpit, Flota, Kierowcy, Rozliczenia, Kalkulator, Ustawienia.
- `PRODUCT.md`, `DESIGN.md`: dla kogo jest aplikacja i zasady wyglądu.

## Dane, baza i logowanie

Aplikacja działa w dwóch trybach:

- **Bez bazy** (gdy nie ma zmiennych `VITE_SUPABASE_*`): wszystko zostaje w przeglądarce, nie ma kont.
  Kopię robi się w Ustawieniach (plik JSON).
- **Z bazą Supabase**: logowanie e-mailem i hasłem, dane zapisane w Postgresie i dostępne na każdym
  urządzeniu. Każdy widzi tylko swoje dane (zasady RLS). Można też wejść bez konta, na danych przykładowych.
  Przy pierwszym logowaniu dane z przeglądarki przenosi się jednym przyciskiem na pulpicie.

Zmiany pokazują się od razu i idą do bazy w tle, jedną kolejką. Gdy zapis się nie uda, pojawia się
komunikat, a stan jest pobierany z bazy od nowa.

### Podłączenie bazy

1. W [Supabase](https://supabase.com) utwórz projekt (albo użyj istniejącego: tabele mają przedrostek `postoj_`).
2. SQL Editor → wklej `supabase/schema.sql` → Run.
3. Authentication → URL Configuration: **Site URL** `https://kacperhac890.github.io/postoj/`, w **Redirect URLs**
   dodaj ten sam adres oraz `http://localhost:5210/`.
4. Lokalnie: skopiuj `.env.example` jako `.env.local` i wpisz Project URL oraz klucz `anon` (Project Settings → API).
5. Na GitHub Pages: repozytorium → Settings → Secrets and variables → Actions → **Variables**:
   `SUPABASE_URL` i `SUPABASE_ANON_KEY`. Następny push zbuduje wersję z logowaniem.

Klucz `anon` jest jawny z założenia (trafia do przeglądarki). Klucza `service_role` nie wpisuj nigdzie w tej aplikacji.

Pliki: `src/data/cloud.ts` (połączenie, odczyt, kolejka zapisów), `src/data/session.ts` (sesja, tryby,
logowanie), `src/data/rows.ts` (zamiana obiektów na wiersze tabel, z testami).

## Grafik i konta kierowców

- **Grafik** (`/grafik`): na każdy dzień tygodnia, każde auto i każdą zmianę (dniówka, nocka) wybiera się
  kierowcę. Kierowca nie ma stałego auta. Aplikacja ostrzega, gdy ktoś jest na dwóch autach naraz albo ma
  dniówkę zaraz po nocce, i kopiuje poprzedni tydzień jednym przyciskiem.
- **Rozliczenia** pokazują kierowców, którzy mieli zmiany w grafiku. Auto w rozliczeniu podpowiada się
  z grafiku (najczęstsze w tygodniu) i można je zmienić; od auta zależy, czy liczymy procent, czy wynajem.
- **Role.** O roli decyduje baza, aplikacja nie zna żadnego adresu na stałe:
  - **operator aplikacji** (Ty): zarządza własną flotą i zaprasza właścicieli innych flot
    (Ustawienia → Właściciele flot);
  - **właściciel floty**: adres jest w tabeli `postoj_owners`. Zarządza tylko swoją flotą i sam zaprasza
    swoich kierowców. Floty są rozdzielone w bazie: właściciel nie widzi cudzych danych, operator też nie;
  - **kierowca**: jego e-mail jest w karcie kierowcy. Widzi grafik, flotę bez kosztów i tylko swoje
    rozliczenia, zgłasza usterki. Niczego poza tym nie zmieni. Pilnuje tego baza (RLS), nie tylko ekran.
- Konto z adresem, którego nie ma ani na liście właścicieli, ani w żadnej karcie kierowcy, widzi tylko
  prośbę o przypisanie. Jeden adres e-mail może należeć tylko do jednego kierowcy w całej aplikacji.
- **Zaproszenia.** Konta kierowców zakłada właściciel floty: w karcie kierowcy wpisuje e-mail i wybiera
  „Wyślij e-mailem” albo „Skopiuj link zaproszenia” (do wysłania SMS-em). Właścicieli flot tak samo
  zaprasza operator w Ustawieniach. Zaproszony klika link, ustawia hasło i jest zalogowany. Wysyłkę robi
  Edge Function `supabase/functions/invite-driver` (klucz administratora Supabase zostaje na serwerze).
  Na ekranie logowania nie ma samodzielnej rejestracji.

## Usterki

Kierowca zgłasza usterkę auta (`/usterki`, także z pulpitu): wybiera auto, pisze, co się dzieje, i może
zaznaczyć, że auto nie nadaje się do jazdy. Przy zgłoszeniu jest rozmowa z szefem floty. Szef odpisuje,
ustawia stan (zgłoszone, w naprawie, naprawione) i widzi otwarte usterki na pulpicie i przy autach we Flocie.
Nowe wiadomości przychodzą na żywo (Supabase Realtime), a licznik przy ikonie usterek pokazuje nieprzeczytane.
Kierowca widzi tylko swoje zgłoszenia. Podpis i autora wiadomości ustawia baza, więc nie da się podszyć
pod szefa. Odpowiedź kierowcy w naprawionym zgłoszeniu otwiera je ponownie. Bez konta (gość) usterki są
zapisane w przeglądarce, z przykładowymi rozmowami przy danych przykładowych.

**Zdjęcia:** do 4 w jednej wiadomości, przy zgłoszeniu i w rozmowie (na telefonie aparat albo galeria,
na komputerze także wklejenie zrzutu ekranu). Przeglądarka zmniejsza je przed wysłaniem do 1600 px
i zapisuje na nowo jako JPEG, więc nie zawierają miejsca zrobienia (GPS). Pliki leżą w prywatnym magazynie
Supabase `postoj-usterki`, który zakłada `schema.sql`: widzi je szef floty i kierowca, który zgłosił usterkę.
Usunięcie zgłoszenia albo auta usuwa też zdjęcia. Bez konta zdjęcia są mniejsze (900 px) i zostają
w pamięci przeglądarki.

## Protokoły zdania i odbioru

`/protokoly`, a nowy pod `/protokoly/nowy` (duży przycisk na pulpicie kierowcy). Kierowca wybiera auto po
numerze rejestracyjnym, robi 5 zdjęć (cztery narożniki i licznik, do tego najwyżej 5 dodatkowych), wpisuje
przebieg, zaznacza wyposażenie i ewentualnie dopisuje uwagi. Wszystkie zdjęcia muszą być zrobione na miejscu:
aparat działa w aplikacji i prowadzi przez kolejne ujęcia, a obok jest przycisk aparatu telefonu (zdjęcia
z galerii celowo nie są proponowane). Szkic zostaje w pamięci przy przechodzeniu między ekranami, ale nie po
zamknięciu strony. Po zerwanym połączeniu druga próba wysyła tylko brakujące zdjęcia.
Wysyłka kończy się ptaszkiem i powrotem do listy protokołów albo znakiem X z przyczyną i ponowieniem.

- **Foldery:** zdjęcia leżą w prywatnym magazynie Supabase `postoj-protokoly`, w folderze
  `rejestracja_data`, np. `ZS5093L_2026-12-29/14-05_odbior_przod-lewy_1a2b3c4d.jpg`. Przycisk
  „Pobierz folder (ZIP)” zapisuje cały folder na dysku razem z opisem w pliku tekstowym.
- **Kto co widzi:** szef floty wszystkie protokoły swojej floty, kierowca tylko swoje. Podpis, rejestrację
  i czas ustawia baza. Protokoły zostają po usunięciu auta albo kierowcy.
- **Poprawki:** kierowca nie zmieni zapisanego protokołu. Szef floty może poprawić rodzaj, auto, przebieg,
  wyposażenie i uwagi albo usunąć protokół. Zdjęć nie da się podmienić, a po zmianie auta przechodzą do
  folderu z nową rejestracją. Przy protokole zostaje data poprawki i to, co było wpisane na początku (widzi to
  też kierowca).
- **Porównanie:** „Porównaj z innym protokołem” pokazuje te same ujęcia obok siebie, różnicę przebiegu
  i wyposażenie, które zniknęło albo wróciło. Na początek zdanie porównuje się z odbiorem tej samej osoby,
  a odbiór z poprzednim protokołem auta. Drugi protokół można wybrać z listy (`src/domain/compare.ts`).
- **Pilnowanie z grafiku:** dwie godziny po początku zmiany bez odbioru albo po końcu bez zdania aplikacja
  pokazuje brak na pulpicie i nad listą protokołów, przez trzy dni. Domyślnie protokół jest potrzebny, gdy auto
  zmienia kierowcę; w Ustawieniach można wymagać go na każdej zmianie albo wyłączyć pilnowanie, tam też są
  godziny początku zmian. Zasady są w `src/domain/expected.ts` i te same w `postoj_missing_protocols` w bazie
  (stamtąd idą powiadomienia): zmieniaj oba miejsca razem.
- **Miejsce:** jeden protokół to około 1,5 MB, a darmowy plan Supabase ma 1 GB na pliki.

## Serwis według przebiegu

W karcie auta (Flota) wpisuje się czynności, np. olej co 10 000 km, i przebieg, przy którym były ostatnio
zrobione. Aktualny przebieg pochodzi z ostatniego protokołu auta albo z ręcznego wpisu, jeśli jest nowszy.
Od 1000 km przed terminem auto trafia do „Wymaga uwagi” i na pulpit. „Zrobione teraz” zaczyna liczyć od nowa.
Pliki: `src/domain/service.ts`, `src/ui/ServiceEditor.tsx`.

## Rozliczenie PDF

„Wyślij PDF” przy kierowcy (lista i karta rozliczenia) wysyła plik od razu na adres z karty kierowcy. Wysyła
funkcja Edge `postoj-mail` ze skrzynki `powiadomienia@flotbase.pl`, a odpowiedź kierowcy trafia na adres konta
szefa floty. Adresata ustala baza (`postoj_mail_start`), nie przeglądarka, najwyżej 200 wysyłek na dobę z floty.
Wysłane rozliczenia są w `postoj_settlement_mails`, a ponowna wysyłka wymaga potwierdzenia. Obok jest przycisk
pliku (także u kierowcy): na telefonie otwiera udostępnianie, na komputerze zapisuje. Kierowca widzi tylko swoje pozycje, bez ZUS pracodawcy, paliwa i marży.
Pozycje na ekranie kierowcy i w PDF liczy ta sama funkcja (`src/domain/statement.ts`). PDF powstaje
w przeglądarce, bez biblioteki (`src/domain/pdf.ts`), czcionką Archivo z polskimi znakami (`src/assets`).

## Powiadomienia na telefon

Włącza je każdy sam, na swoim urządzeniu: Ustawienia (u kierowcy: Konto) → Powiadomienia. Na iPhonie trzeba
najpierw dodać FlotBase do ekranu początkowego i otworzyć z ikony.

- **Szef floty:** nowa usterka, wiadomość kierowcy, protokół kierowcy, brakujące protokoły.
- **Kierowca:** odpowiedź szefa w usterce, wieczorem jutrzejsza zmiana z numerem auta, brakujący protokół.

Baza wkłada powiadomienie do kolejki i budzi funkcję Edge `postoj-push`, która je szyfruje i wysyła. Klucze
funkcja tworzy sama przy pierwszym włączeniu i trzyma w zamkniętej tabeli. Co kwadrans `postoj_push_tick`
(pg_cron) sprawdza jutrzejsze zmiany i braki. Wylogowanie wyłącza powiadomienia na tym urządzeniu.
Pliki: `src/data/push.ts`, `public/sw.js`, `supabase/functions/postoj-push/index.ts`.

### Wdrożenie (po każdej zmianie tych plików)

1. Supabase → SQL Editor: uruchom cały `supabase/schema.sql`. Konto, które ma już dane floty, zostaje
   automatycznie operatorem. Na zupełnie pustej bazie dopisz siebie jedną komendą:
   `insert into public.postoj_owners (email, operator) values ('twoj@adres.pl', true);`
2. Supabase → Edge Functions → `invite-driver` → Code: wklej `supabase/functions/invite-driver/index.ts`,
   Deploy. Pierwszy raz: Deploy a new function → Via Editor, nazwa `invite-driver`. W ustawieniach funkcji
   wyłącz weryfikację JWT („Verify JWT”): funkcja sama sprawdza uprawnienia w bazie.
3. Tak samo druga funkcja, nazwa `postoj-push`, plik `supabase/functions/postoj-push/index.ts`, też z wyłączonym
   „Verify JWT”. Nie wymaga wpisywania żadnych kluczy.
4. Trzecia funkcja, nazwa `postoj-mail`, plik `supabase/functions/postoj-mail/index.ts`, też z wyłączonym
   „Verify JWT”. W Edge Functions → Secrets dodaj `SMTP_PASSWORD` (hasło skrzynki `powiadomienia@flotbase.pl`).
5. Authentication → Sign In / Providers: wyłącz „Allow new users to sign up”. Zaproszenia działają dalej.
6. Wbudowana poczta Supabase wysyła tylko do członków zespołu projektu i kilka e-maili na godzinę.
   Żeby zaproszenia e-mailem docierały, ustaw własny SMTP (Authentication → Emails → SMTP), albo używaj
   „Skopiuj link”.

### Wygląd maili

Gotowe szablony są w `supabase/templates`. Wklejasz je w Supabase → Authentication → Emails → Templates
(zakładka „Source”), każdy z tematem:

| Szablon w Supabase | Plik | Temat |
|---|---|---|
| Invite user | `invite.html` | Zaproszenie do FlotBase |
| Reset password | `recovery.html` | Ustaw nowe hasło do FlotBase |
| Change email address | `email-change.html` | Potwierdź zmianę adresu e-mail |

Zaproszenie samo dobiera treść: kierowca dostaje tekst o grafiku i rozliczeniach (z imieniem z karty),
właściciel floty o zarządzaniu flotą. Poczta wychodzi z `powiadomienia@flotbase.pl` (własny SMTP home.pl, serwer `poczta2602967.home.pl`, port 465). Na ten adres jest konto Google z logo z `brand/flotbase-avatar.png`, więc Gmail pokazuje awatar FlotBase przy nadawcy. Kontakt dla ludzi: `kontakt@flotbase.pl`.

## Bezpieczeństwo

- Dostęp do danych pilnuje baza: zasady RLS na każdej tabeli, osobne widoki dla kierowców bez kosztów
  i danych kolegów, funkcje zamknięte dla niezalogowanych. Klucz publiczny w przeglądarce jest jawny
  z założenia i bez zalogowania nie daje dostępu do niczego.
- Rolę ustala baza (`postoj_my_role`), w kodzie strony nie ma żadnego adresu administratora.
- Strona ma zasady bezpieczeństwa treści (CSP): skrypty tylko z tej strony, połączenia tylko do własnego
  projektu Supabase. Nie daje się osadzić w cudzej ramce, nie przekazuje adresu dalej (referrer)
  i nie jest indeksowana przez wyszukiwarki.
- Limity w bazie: najwyżej 15 wiadomości na minutę i 10 zgłoszeń na godzinę na konto. Zdjęcia: tylko
  JPEG do 3 MB, 60 na godzinę na konto i 200 na zgłoszenie. Adres zdjęcia jest podpisany i wygasa po godzinie.
  Protokoły: 12 na godzinę i 120 zdjęć na godzinę na konto.
- Do zrobienia w panelu Supabase: wyłączona rejestracja (wyżej), Authentication → URL Configuration
  z adresem strony jako jedynym Redirect URL, minimalna długość hasła 8 znaków (Authentication →
  Providers → Email) i potwierdzanie zmiany adresu e-mail („Secure email change”).
- Testy uprawnień: `supabase/schema.sql` sprawdzany na prawdziwym Postgresie (PGlite) z kontami
  operatora, drugiego właściciela, kierowców, obcego i niezalogowanego.

## Poruszanie się po aplikacji

- **Przejścia między zakładkami:** nowy ekran wjeżdża z prawej, a powrót do wcześniejszej zakładki zsuwa bieżący (kolejność jak w menu). Klik w menu w trakcie ruchu działa od razu. Przy włączonym w systemie ograniczeniu ruchu i w starszych przeglądarkach ekran po prostu się pojawia. Kod: `src/layout/PageSlide.tsx` i `src/styles.css`.
- **Wyszukiwarka:** `Ctrl+K` (na Macu `Cmd+K`) albo `/` z dowolnego ekranu, przycisk „Szukaj” w panelu bocznym, lupa w górnym pasku na telefonie. Znajduje ekrany, auta (po rejestracji, także bez spacji, np. `zs50`), kierowców, otwarte usterki i akcje: wpisz rozliczenie, dodaj auto, dodaj kierowcę, odbierz albo zdaj auto, zgłoś usterkę. Strzałki wybierają, Enter otwiera. Konto kierowcy widzi tylko ekrany, usterki i protokoły.
- **Linki do kart:** `#/flota?id=…` i `#/kierowcy?id=…` otwierają kartę auta lub kierowcy, `?nowe=1` pusty formularz. Parametr znika z adresu po otwarciu.
- **Obłożenie aut:** panel „Obłożenie aut” na pulpicie liczy się z grafiku, nie z rozliczeń: obsadzone zmiany razy długość zmiany (Ustawienia, „Grafik i obłożenie aut”), na tle 14 zmian w tygodniu. Jest znane od razu, zanim wpiszesz rozliczenia, i każda zmiana trafia na auto, którym kierowca faktycznie jechał. Godziny online z rozliczeń rozdzielamy na auta według zmian kierowcy i porównujemy z czasem zmian oraz z celem godzin online na auto. Rozwijana lista pokazuje każde auto: godziny z grafiku, zmiany z 14 i godziny online. Auta obsadzone w mniej niż 60% zmian są bursztynowe. Klik w auto otwiera jego kartę.
- **Kontrola rozliczeń:** w formularzu rozliczenia widać, co kierowca ma w grafiku (zmiany, godziny, auta), a pod spodem podpowiedzi: więcej godzin online niż czasu zmian, brak zmian w grafiku, utarg bez godzin, nietypowa stawka na godzinę lub liczba kursów, inne auto niż w grafiku (jednym kliknięciem), mieszanie aut na procent i na wynajem, dopłata do minimum. Rozliczenia z ostrzeżeniem mają na liście znacznik „Sprawdź”, a pulpit pokazuje ich liczbę w sprawach do załatwienia. Gdy brak danych z aplikacji, godziny można przepisać z grafiku jednym kliknięciem. Nic nie blokuje zapisu.
- **Motyw:** jasny, ciemny albo jak w systemie, w Ustawieniach (Wygląd) i szybki przełącznik w panelu bocznym.

## Procent kierowców

- Stawki ogólne (student i pozostali, przed progiem kursów i po nim) ustawiasz w Ustawieniach albo
  suwakami w Kalkulatorze. To te same liczby: zmiana w jednym miejscu działa w drugim i w rozliczeniach.
- Kierowca może mieć **własny procent** w karcie kierowcy. Zastępuje on stawki ogólne, także po progu kursów.
  ZUS pracodawcy dalej zależy od statusu studenta. Puste pole oznacza stawkę ogólną.
- Rozliczenie tygodnia zapamiętuje procent z chwili wpisania, jak status studenta, więc zmiana w karcie
  nie przepisuje historii. Procent konkretnego tygodnia zmienisz w samym rozliczeniu.
- Kalkulator liczy plan stawkami ogólnymi, bez indywidualnych procentów.

### Bonus: akceptacja albo kursy

- Wyższa stawka kierowcy na procent i niższy czynsz najemcy działają jak dawniej, zmienił się tylko warunek.
  W Ustawieniach („Kierowcy na procent”) wybierasz, za co przysługują: **akceptację** (zasady Bolta:
  wskaźnik akceptacji wyższy niż 60% w tygodniu, próg do zmiany) albo **liczbę kursów** (próg 120).
- Przy akceptacji wpisujesz w rozliczeniu wskaźnik z aplikacji. Równo 60% albo brak wpisu oznacza stawkę
  bez bonusu; rozliczenie bez wskaźnika dostaje ostrzeżenie „Sprawdź”.
- Każde rozliczenie zapamiętuje zasadę z chwili wpisania. Zmiana w ustawieniach nie przelicza wcześniejszych
  tygodni; w razie potrzeby zasadę przełączysz w samym rozliczeniu.
- Własny procent z karty kierowcy nadal wygrywa ze stawkami ogólnymi, także z bonusem.

## Paliwo i właściciel za kierownicą

- W rozliczeniu tygodnia auta na procent można wpisać realny koszt paliwa brutto z rachunków. Puste pole
  oznacza szacunek z ustawień (koszt LPG na zmianę, proporcjonalnie do godzin online). W karcie auta widać
  średnią z ostatnich tygodni z rachunkami.
- Kierowca oznaczony jako właściciel spółki nie dostaje wypłaty, dopłaty do minimum ani ZUS i nie płaci
  czynszu. Cały utarg trafia do spółki, spółka płaci za paliwo. Znacznik zapisuje się też w rozliczeniu
  tygodnia, więc późniejsza zmiana nie przepisuje historii.

Po aktualizacji aplikacji z bazą trzeba ponownie uruchomić `supabase/schema.sql` (dopisuje nowe kolumny).

## Założenia modelu

Kwoty netto, pełne odliczenie VAT od leasingu, serwisu i LPG, czynsz najmu przeliczany
z brutto na netto, CIT 9%, miesiąc liczony jako 4,33 tygodnia. To model zarządczy,
a nie rozliczenie podatkowe. Założenia trzeba potwierdzić z księgowym.
