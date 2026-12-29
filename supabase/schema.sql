-- Postój: schemat bazy danych dla Supabase (Postgres).
--
-- Jak użyć: Supabase -> SQL Editor -> New query -> wklej cały plik -> Run.
-- Skrypt można uruchomić ponownie, nie usuwa danych.
--
-- Każdy wiersz należy do konta właściciela floty (kolumna owner).
-- Właściciele flot są w tabeli postoj_owners: każdy zarządza tylko swoją
-- flotą i zaprasza swoich kierowców. Operator aplikacji (operator = true)
-- dodatkowo zaprasza nowych właścicieli flot.
-- Kierowca loguje się na adres wpisany w jego karcie i tylko czyta:
-- flotę bez kosztów, grafik, imiona kolegów i własne rozliczenia,
-- a do tego zgłasza usterki aut i pisze w nich z szefem floty.
-- Klucz publiczny w przeglądarce nie daje dostępu do niczego więcej.
--
-- Tabele mają przedrostek postoj_, żeby nie zderzyły się z tabelami
-- innej aplikacji, jeśli używasz tego samego projektu Supabase.

-- ------------------------------------------------------------------
-- Auta
-- ------------------------------------------------------------------
create table if not exists public.postoj_vehicles (
  owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id             text not null,
  plate          text not null,
  model          text not null default '',
  year           integer not null,
  mode           text not null check (mode in ('commission', 'rental')),
  lease_net      numeric(12, 2) not null default 0,
  insurance      numeric(12, 2) not null default 0,
  service_gross  numeric(12, 2) not null default 0,
  status         text not null check (status in ('active', 'service', 'idle')),
  inspection_due text not null default '',
  insurance_due  text not null default '',
  prep           jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (owner, id)
);

-- ------------------------------------------------------------------
-- Kierowcy
-- ------------------------------------------------------------------
create table if not exists public.postoj_drivers (
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  name       text not null,
  phone      text not null default '',
  student    boolean not null default false,
  vehicle_id text,
  shift      text not null check (shift in ('day', 'night', 'flex')),
  active     boolean not null default true,
  -- Właściciel spółki za kierownicą: bez wypłaty, utarg w całości dla spółki.
  is_owner   boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, id),
  -- Usunięcie auta zostawia kierowcę, tylko bez przypisania.
  foreign key (owner, vehicle_id) references public.postoj_vehicles (owner, id)
    on delete set null (vehicle_id)
);

-- ------------------------------------------------------------------
-- Tygodniowe rozliczenia
-- ------------------------------------------------------------------
create table if not exists public.postoj_entries (
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  driver_id  text not null,
  week       text not null check (week ~ '^\d{4}-W\d{2}$'),
  -- Migawka warunków z chwili rozliczenia, bez klucza obcego do auta:
  -- usunięcie auta nie może zmieniać historii.
  mode       text not null check (mode in ('commission', 'rental')),
  student    boolean not null default false,
  is_owner   boolean not null default false,
  vehicle_id text,
  -- Realny koszt paliwa brutto za tydzień. NULL = szacunek z ustawień.
  fuel_gross numeric(12, 2) check (fuel_gross is null or fuel_gross >= 0),
  revenue    numeric(12, 2) not null default 0,
  hours      numeric(8, 2) not null default 0,
  trips      integer not null default 0,
  bonus      numeric(12, 2) not null default 0,
  deduction  numeric(12, 2) not null default 0,
  paid       boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, id),
  foreign key (owner, driver_id) references public.postoj_drivers (owner, id) on delete cascade
);

-- Kolumny dodane po pierwszej wersji. Dla bazy założonej wcześniej
-- uruchomienie całego pliku jeszcze raz dopisze je bez utraty danych.
alter table public.postoj_drivers add column if not exists is_owner boolean not null default false;
alter table public.postoj_entries add column if not exists is_owner boolean not null default false;
alter table public.postoj_entries add column if not exists fuel_gross numeric(12, 2);
-- Własny procent kierowcy (ułamek 0-1). NULL = stawka z ustawień.
-- W rozliczeniu migawka z chwili rozliczenia, jak status studenta.
alter table public.postoj_drivers add column if not exists rate numeric(6, 4)
  check (rate is null or (rate >= 0 and rate <= 1));
alter table public.postoj_entries add column if not exists rate numeric(6, 4)
  check (rate is null or (rate >= 0 and rate <= 1));
-- Za co przysługuje wyższa stawka w tym rozliczeniu: kursy albo akceptacja
-- (zasady Bolta). Wcześniejsze rozliczenia liczyły od kursów.
alter table public.postoj_entries add column if not exists bonus_rule text not null default 'trips'
  check (bonus_rule in ('trips', 'acceptance'));
-- Wskaźnik akceptacji kierowcy w tygodniu (ułamek 0-1). NULL = nie wpisano.
alter table public.postoj_entries add column if not exists acceptance numeric(5, 4)
  check (acceptance is null or (acceptance >= 0 and acceptance <= 1));

create index if not exists postoj_entries_week on public.postoj_entries (owner, week);
create index if not exists postoj_entries_driver on public.postoj_entries (owner, driver_id);
create index if not exists postoj_drivers_vehicle on public.postoj_drivers (owner, vehicle_id);

-- ------------------------------------------------------------------
-- Stawki, koszty i wariant kalkulatora: jeden wiersz na konto
-- ------------------------------------------------------------------
create table if not exists public.postoj_settings (
  owner      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  params     jsonb not null default '{}'::jsonb,
  scenario   jsonb not null default '{}'::jsonb,
  -- Czy na koncie są wczytane dane przykładowe.
  demo       boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Starsza wersja tabeli mogła nie mieć tej kolumny.
alter table public.postoj_settings add column if not exists demo boolean not null default false;

-- ------------------------------------------------------------------
-- Konto kierowcy i grafik
-- ------------------------------------------------------------------
-- Adres konta kierowcy. Po zalogowaniu na ten adres kierowca widzi swoje dane.
alter table public.postoj_drivers add column if not exists email text not null default '';
create unique index if not exists postoj_drivers_email
  on public.postoj_drivers (owner, lower(email)) where email <> '';
-- Jeden adres to jeden kierowca w całej aplikacji: obca flota nie może
-- dopisać sobie cudzego kierowcy i przejąć jego logowania.
create unique index if not exists postoj_drivers_email_global
  on public.postoj_drivers (lower(email)) where email <> '';

-- Grafik: dzień, auto, zmiana (dniówka albo nocka) i kierowca.
-- Nocka należy do dnia, w którym się zaczyna. Puste pole = brak wiersza.
create table if not exists public.postoj_schedule (
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date       date not null,
  vehicle_id text not null,
  duty       text not null check (duty in ('day', 'night')),
  driver_id  text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, date, vehicle_id, duty),
  foreign key (owner, vehicle_id) references public.postoj_vehicles (owner, id) on delete cascade,
  foreign key (owner, driver_id) references public.postoj_drivers (owner, id) on delete cascade
);
create index if not exists postoj_schedule_driver on public.postoj_schedule (owner, driver_id, date);

-- ------------------------------------------------------------------
-- Znacznik czasu zmiany
-- ------------------------------------------------------------------
create or replace function public.postoj_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['postoj_vehicles', 'postoj_drivers', 'postoj_entries', 'postoj_settings', 'postoj_schedule'] loop
    execute format('drop trigger if exists touch on public.%I', t);
    execute format(
      'create trigger touch before update on public.%I for each row execute function public.postoj_touch()',
      t
    );
  end loop;
end;
$$;

-- ------------------------------------------------------------------
-- Role
-- ------------------------------------------------------------------
-- Potwierdzony adres e-mail zalogowanego konta (małe litery) albo NULL.
-- Liczy się tylko potwierdzony adres: nikt nie podszyje się pod admina
-- ani kierowcę, zakładając konto na cudzy e-mail.
create or replace function public.postoj_confirmed_email()
returns text
language sql stable security definer
set search_path = ''
as $$
  select lower(u.email) from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

-- Właściciele flot. Wiersze czytają i zmieniają tylko funkcje niżej,
-- tabela jest zamknięta dla zapytań z przeglądarki.
create table if not exists public.postoj_owners (
  email      text primary key check (email <> '' and email = lower(email)),
  operator   boolean not null default false,
  added_by   uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.postoj_owners enable row level security;
revoke all on public.postoj_owners from anon, authenticated;

-- Przejście ze starszej wersji, w której administrator był wpisany na stałe:
-- operatorem zostaje konto, które ma już dane floty. Na pustej bazie dopisz
-- siebie ręcznie (README, sekcja "Właściciele flot").
insert into public.postoj_owners (email, operator)
select lower(u.email), true
from auth.users u
where u.email is not null
  and u.email_confirmed_at is not null
  and u.id in (select owner from public.postoj_settings
               union select owner from public.postoj_vehicles
               union select owner from public.postoj_drivers)
  and not exists (select 1 from public.postoj_owners o where o.operator)
order by u.created_at
limit 1
on conflict (email) do nothing;

-- Właściciel floty: potwierdzony adres jest na liście właścicieli.
create or replace function public.postoj_is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.postoj_owners o
    where o.email = public.postoj_confirmed_email()
  )
$$;

-- Operator aplikacji: zaprasza właścicieli flot.
create or replace function public.postoj_is_operator()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.postoj_owners o
    where o.email = public.postoj_confirmed_email() and o.operator
  )
$$;

-- Karty kierowców przypisane do zalogowanego konta (po adresie e-mail).
create or replace function public.postoj_my_driver()
returns table (owner uuid, id text)
language sql stable security definer
set search_path = ''
as $$
  select d.owner, d.id from public.postoj_drivers d
  where d.email <> '' and lower(d.email) = public.postoj_confirmed_email()
$$;

-- Stawki potrzebne kierowcy do odczytania własnego rozliczenia,
-- bez kosztów spółki (zarząd, administracja, CIT, paliwo, plan).
create or replace function public.postoj_fleet_params()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select s.params - array['boardGross', 'admin', 'cit', 'lpgPerShiftGross', 'lpgShiftHours',
                          'weeksPerMonth', 'targetHoursPerCar']
  from public.postoj_settings s
  where s.owner in (select m.owner from public.postoj_my_driver() m)
  limit 1
$$;

-- Stan kont kierowców dla administratora: zaproszony, aktywny, ostatnie logowanie.
-- Zwraca tylko adresy wpisane w kartach kierowców jego floty.
create or replace function public.postoj_driver_accounts()
returns table (email text, invited_at timestamptz, confirmed_at timestamptz, last_sign_in_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select lower(u.email), u.invited_at, u.email_confirmed_at, u.last_sign_in_at
  from auth.users u
  where public.postoj_is_admin()
    and lower(u.email) in (
      select lower(d.email) from public.postoj_drivers d
      where d.owner = auth.uid() and d.email <> ''
    )
$$;

revoke execute on function public.postoj_driver_accounts() from public, anon;
grant execute on function public.postoj_driver_accounts() to authenticated;

-- Rola zalogowanego konta: operator, admin (właściciel floty), driver albo unlinked.
create or replace function public.postoj_my_role()
returns text
language sql stable security definer
set search_path = ''
as $$
  select case
    when public.postoj_is_operator() then 'operator'
    when public.postoj_is_admin() then 'admin'
    when exists (select 1 from public.postoj_my_driver()) then 'driver'
    else 'unlinked'
  end
$$;

-- Lista właścicieli flot ze stanem kont. Tylko dla operatora.
create or replace function public.postoj_owner_accounts()
returns table (email text, operator boolean, created_at timestamptz, invited_at timestamptz,
               confirmed_at timestamptz, last_sign_in_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select o.email, o.operator, o.created_at, u.invited_at, u.email_confirmed_at, u.last_sign_in_at
  from public.postoj_owners o
  left join auth.users u on lower(u.email) = o.email
  where public.postoj_is_operator()
  order by o.operator desc, o.created_at
$$;

-- Dodanie właściciela floty (przed wysłaniem zaproszenia). Tylko operator.
create or replace function public.postoj_add_owner(p_email text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare e text := lower(btrim(coalesce(p_email, '')));
begin
  if not public.postoj_is_operator() then
    raise exception 'Tylko operator aplikacji dodaje właścicieli flot.' using errcode = '42501';
  end if;
  if e !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    raise exception 'Nieprawidłowy adres e-mail.' using errcode = '22023';
  end if;
  if exists (select 1 from public.postoj_drivers d where d.email <> '' and lower(d.email) = e) then
    raise exception 'Ten adres należy do kierowcy. Właściciel floty potrzebuje osobnego adresu.' using errcode = '23505';
  end if;
  insert into public.postoj_owners (email, added_by) values (e, auth.uid())
  on conflict (email) do nothing;
end;
$$;

-- Odebranie roli właściciela. Dane floty zostają w bazie, ale z tego konta
-- nikt ich nie zobaczy ani nie zmieni, dopóki operator nie doda go ponownie.
create or replace function public.postoj_remove_owner(p_email text)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.postoj_is_operator() then
    raise exception 'Tylko operator aplikacji usuwa właścicieli flot.' using errcode = '42501';
  end if;
  delete from public.postoj_owners o where o.email = lower(btrim(p_email)) and not o.operator;
end;
$$;

revoke execute on function public.postoj_is_operator() from public, anon;
revoke execute on function public.postoj_my_role() from public, anon;
revoke execute on function public.postoj_owner_accounts() from public, anon;
revoke execute on function public.postoj_add_owner(text) from public, anon;
revoke execute on function public.postoj_remove_owner(text) from public, anon;
grant execute on function public.postoj_is_operator() to authenticated;
grant execute on function public.postoj_my_role() to authenticated;
grant execute on function public.postoj_owner_accounts() to authenticated;
grant execute on function public.postoj_add_owner(text) to authenticated;
grant execute on function public.postoj_remove_owner(text) to authenticated;

revoke execute on function public.postoj_confirmed_email() from public, anon;
revoke execute on function public.postoj_is_admin() from public, anon;
revoke execute on function public.postoj_my_driver() from public, anon;
revoke execute on function public.postoj_fleet_params() from public, anon;
grant execute on function public.postoj_confirmed_email() to authenticated;
grant execute on function public.postoj_is_admin() to authenticated;
grant execute on function public.postoj_my_driver() to authenticated;
grant execute on function public.postoj_fleet_params() to authenticated;

-- ------------------------------------------------------------------
-- Widoki dla kierowców: flota bez kosztów i same imiona kolegów.
-- Działają z prawami właściciela widoku (omijają RLS), dlatego każdy
-- filtruje wiersze do floty, do której należy zalogowany kierowca.
-- ------------------------------------------------------------------
create or replace view public.postoj_fleet_cars as
  select v.owner, v.id, v.plate, v.model, v.year, v.mode, v.status,
         v.inspection_due, v.insurance_due, v.prep, v.created_at
  from public.postoj_vehicles v
  where v.owner in (select m.owner from public.postoj_my_driver() m);

create or replace view public.postoj_crew as
  select d.owner, d.id, d.name, d.active, d.created_at
  from public.postoj_drivers d
  where d.owner in (select m.owner from public.postoj_my_driver() m);

revoke all on public.postoj_fleet_cars from anon;
revoke all on public.postoj_crew from anon;
grant select on public.postoj_fleet_cars to authenticated;
grant select on public.postoj_crew to authenticated;

-- ------------------------------------------------------------------
-- Dostęp do tabel
-- ------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['postoj_vehicles', 'postoj_drivers', 'postoj_entries', 'postoj_settings', 'postoj_schedule'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('drop policy if exists "read" on public.%I', t);
    execute format('drop policy if exists "admin writes" on public.%I', t);
    execute format('drop policy if exists "admin updates" on public.%I', t);
    execute format('drop policy if exists "admin deletes" on public.%I', t);
    -- Zapis: tylko administrator i tylko we własnej flocie.
    execute format(
      'create policy "admin writes" on public.%I for insert to authenticated '
      'with check ((select auth.uid()) = owner and (select public.postoj_is_admin()))', t);
    execute format(
      'create policy "admin updates" on public.%I for update to authenticated '
      'using ((select auth.uid()) = owner and (select public.postoj_is_admin())) '
      'with check ((select auth.uid()) = owner and (select public.postoj_is_admin()))', t);
    execute format(
      'create policy "admin deletes" on public.%I for delete to authenticated '
      'using ((select auth.uid()) = owner and (select public.postoj_is_admin()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

-- Odczyt: administrator czyta swoją flotę. Kierowca czyta wyłącznie
-- własną kartę, własne rozliczenia i grafik swojej floty. Auta i imiona
-- kolegów dostaje przez widoki wyżej, stawki przez postoj_fleet_params.
create policy "read" on public.postoj_vehicles for select to authenticated
  using ((select auth.uid()) = owner and (select public.postoj_is_admin()));
create policy "read" on public.postoj_settings for select to authenticated
  using ((select auth.uid()) = owner and (select public.postoj_is_admin()));
create policy "read" on public.postoj_drivers for select to authenticated
  using (((select auth.uid()) = owner and (select public.postoj_is_admin())) or (owner, id) in (select m.owner, m.id from public.postoj_my_driver() m));
create policy "read" on public.postoj_entries for select to authenticated
  using (((select auth.uid()) = owner and (select public.postoj_is_admin())) or (owner, driver_id) in (select m.owner, m.id from public.postoj_my_driver() m));
create policy "read" on public.postoj_schedule for select to authenticated
  using (((select auth.uid()) = owner and (select public.postoj_is_admin())) or owner in (select m.owner from public.postoj_my_driver() m));

-- ------------------------------------------------------------------
-- Usterki aut: zgłoszenie i rozmowa kierowcy z szefem floty
-- ------------------------------------------------------------------
-- Kierowca zgłasza usterkę auta ze swojej floty i widzi tylko własne
-- zgłoszenia. Szef floty widzi wszystkie zgłoszenia swojej floty,
-- odpisuje i zmienia stan (otwarte, w naprawie, naprawione).
-- Autora, rolę i podpis wiadomości ustawia baza, nie przeglądarka.

create table if not exists public.postoj_issues (
  id              uuid primary key default gen_random_uuid(),
  owner           uuid not null references auth.users (id) on delete cascade,
  vehicle_id      text not null,
  driver_id       text,
  title           text not null check (char_length(btrim(title)) between 3 and 120),
  -- Auto nie nadaje się do jazdy.
  urgent          boolean not null default false,
  status          text not null default 'open' check (status in ('open', 'progress', 'resolved')),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  resolved_at     timestamptz,
  last_message_at timestamptz not null default now(),
  last_author     text not null default 'driver' check (last_author in ('admin', 'driver')),
  foreign key (owner, vehicle_id) references public.postoj_vehicles (owner, id) on delete cascade,
  foreign key (owner, driver_id) references public.postoj_drivers (owner, id) on delete set null (driver_id)
);
create index if not exists postoj_issues_owner on public.postoj_issues (owner, last_message_at desc);
create index if not exists postoj_issues_driver on public.postoj_issues (owner, driver_id);

create table if not exists public.postoj_issue_messages (
  id          uuid primary key default gen_random_uuid(),
  issue_id    uuid not null references public.postoj_issues (id) on delete cascade,
  owner       uuid not null references auth.users (id) on delete cascade,
  author      uuid references auth.users (id) on delete set null,
  author_role text not null check (author_role in ('admin', 'driver')),
  author_name text not null default '',
  body        text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at  timestamptz not null default now()
);
-- Zdjęcia przy wiadomości: ścieżki plików w magazynie postoj-usterki
-- (właściciel floty/zgłoszenie/plik.jpg). Wiadomość może mieć samo zdjęcie bez tekstu.
alter table public.postoj_issue_messages add column if not exists photos text[] not null default '{}';
alter table public.postoj_issue_messages drop constraint if exists postoj_issue_messages_body_check;
alter table public.postoj_issue_messages add constraint postoj_issue_messages_body_check
  check (char_length(body) <= 2000 and (char_length(btrim(body)) >= 1 or cardinality(photos) > 0));
alter table public.postoj_issue_messages drop constraint if exists postoj_issue_messages_photos_check;
alter table public.postoj_issue_messages add constraint postoj_issue_messages_photos_check
  check (cardinality(photos) <= 4);
create index if not exists postoj_issue_messages_issue on public.postoj_issue_messages (issue_id, created_at);
create index if not exists postoj_issue_messages_author on public.postoj_issue_messages (author, created_at);

-- Do kiedy użytkownik przeczytał rozmowę: z tego biorą się kropki "nowe".
create table if not exists public.postoj_issue_reads (
  user_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  issue_id uuid not null references public.postoj_issues (id) on delete cascade,
  read_at  timestamptz not null default now(),
  primary key (user_id, issue_id)
);

-- Nowe zgłoszenie: autor, kierowca i stan ustawia baza.
create or replace function public.postoj_issue_before_insert()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare me text;
begin
  new.created_by := auth.uid();
  new.title := btrim(new.title);
  new.status := 'open';
  new.resolved_at := null;
  new.created_at := now();
  new.last_message_at := now();
  if new.owner = auth.uid() and public.postoj_is_admin() then
    new.last_author := 'admin';
    return new;
  end if;
  select m.id into me from public.postoj_my_driver() m where m.owner = new.owner limit 1;
  if me is null then
    raise exception 'Usterkę zgłasza kierowca tej floty.' using errcode = '42501';
  end if;
  if (select count(*) from public.postoj_issues i
      where i.created_by = auth.uid() and i.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Za dużo zgłoszeń w ciągu godziny. Spróbuj później.' using errcode = '54000';
  end if;
  new.driver_id := me;
  new.last_author := 'driver';
  return new;
end;
$$;

-- Zmiana stanu: data naprawy.
create or replace function public.postoj_issue_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'resolved' and old.status <> 'resolved' then new.resolved_at := now(); end if;
  if new.status <> 'resolved' then new.resolved_at := null; end if;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  return new;
end;
$$;

-- Wiadomość: autor, rola i podpis z bazy, limit tempa pisania.
create or replace function public.postoj_message_before_insert()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  iss record;
  driver_name text;
begin
  select i.owner, i.driver_id into iss from public.postoj_issues i where i.id = new.issue_id;
  if not found then
    raise exception 'Nie ma takiego zgłoszenia.' using errcode = '42501';
  end if;
  new.owner := iss.owner;
  new.author := auth.uid();
  new.body := btrim(new.body);
  -- Tylko pliki z folderu tego zgłoszenia, nie cudze ani dowolny tekst.
  if exists (
    select 1 from unnest(new.photos) as p
    where p is null
       or p !~ ('^' || iss.owner::text || '/' || new.issue_id::text || '/[0-9a-f-]{36}[.]jpg$')
  ) then
    raise exception 'Nieprawidłowe zdjęcie w wiadomości.' using errcode = '22023';
  end if;
  new.created_at := now();
  if iss.owner = auth.uid() and public.postoj_is_admin() then
    new.author_role := 'admin';
    new.author_name := 'Szef floty';
  else
    select d.name into driver_name from public.postoj_drivers d
    where d.owner = iss.owner and d.id = iss.driver_id
      and (d.owner, d.id) in (select m.owner, m.id from public.postoj_my_driver() m);
    if driver_name is null then
      raise exception 'Do tego zgłoszenia pisze tylko kierowca, który je wysłał, i szef floty.' using errcode = '42501';
    end if;
    new.author_role := 'driver';
    new.author_name := driver_name;
  end if;
  if (select count(*) from public.postoj_issue_messages m
      where m.author = auth.uid() and m.created_at > now() - interval '1 minute') >= 15 then
    raise exception 'Za dużo wiadomości naraz. Odczekaj chwilę.' using errcode = '54000';
  end if;
  return new;
end;
$$;

-- Po wiadomości: czas ostatniej rozmowy, a odpowiedź kierowcy w naprawionym
-- zgłoszeniu otwiera je ponownie.
create or replace function public.postoj_message_after_insert()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.postoj_issues i
  set last_message_at = new.created_at,
      last_author = new.author_role,
      status = case when new.author_role = 'driver' and i.status = 'resolved' then 'open' else i.status end
  where i.id = new.issue_id;
  insert into public.postoj_issue_reads (user_id, issue_id, read_at)
  values (new.author, new.issue_id, new.created_at)
  on conflict (user_id, issue_id) do update set read_at = excluded.read_at;
  return new;
end;
$$;

revoke execute on function public.postoj_issue_before_insert() from public, anon, authenticated;
revoke execute on function public.postoj_message_before_insert() from public, anon, authenticated;
revoke execute on function public.postoj_message_after_insert() from public, anon, authenticated;

drop trigger if exists before_insert on public.postoj_issues;
create trigger before_insert before insert on public.postoj_issues
  for each row execute function public.postoj_issue_before_insert();
drop trigger if exists before_update on public.postoj_issues;
create trigger before_update before update on public.postoj_issues
  for each row execute function public.postoj_issue_before_update();
drop trigger if exists touch on public.postoj_issues;
create trigger touch before update on public.postoj_issues
  for each row execute function public.postoj_touch();
drop trigger if exists before_insert on public.postoj_issue_messages;
create trigger before_insert before insert on public.postoj_issue_messages
  for each row execute function public.postoj_message_before_insert();
drop trigger if exists after_insert on public.postoj_issue_messages;
create trigger after_insert after insert on public.postoj_issue_messages
  for each row execute function public.postoj_message_after_insert();

alter table public.postoj_issues enable row level security;
alter table public.postoj_issue_messages enable row level security;
alter table public.postoj_issue_reads enable row level security;

drop policy if exists "read" on public.postoj_issues;
drop policy if exists "report" on public.postoj_issues;
drop policy if exists "admin updates" on public.postoj_issues;
drop policy if exists "admin deletes" on public.postoj_issues;
create policy "read" on public.postoj_issues for select to authenticated
  using (((select auth.uid()) = owner and (select public.postoj_is_admin()))
         or (owner, driver_id) in (select m.owner, m.id from public.postoj_my_driver() m));
create policy "report" on public.postoj_issues for insert to authenticated
  with check (((select auth.uid()) = owner and (select public.postoj_is_admin()))
              or (owner, driver_id) in (select m.owner, m.id from public.postoj_my_driver() m));
create policy "admin updates" on public.postoj_issues for update to authenticated
  using ((select auth.uid()) = owner and (select public.postoj_is_admin()))
  with check ((select auth.uid()) = owner and (select public.postoj_is_admin()));
create policy "admin deletes" on public.postoj_issues for delete to authenticated
  using ((select auth.uid()) = owner and (select public.postoj_is_admin()));

drop policy if exists "read" on public.postoj_issue_messages;
drop policy if exists "write" on public.postoj_issue_messages;
create policy "read" on public.postoj_issue_messages for select to authenticated
  using (issue_id in (select i.id from public.postoj_issues i));
create policy "write" on public.postoj_issue_messages for insert to authenticated
  with check (author = (select auth.uid()) and issue_id in (select i.id from public.postoj_issues i));

drop policy if exists "own" on public.postoj_issue_reads;
create policy "own" on public.postoj_issue_reads for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and issue_id in (select i.id from public.postoj_issues i));

revoke all on public.postoj_issues from anon;
revoke all on public.postoj_issue_messages from anon;
revoke all on public.postoj_issue_reads from anon;
revoke all on public.postoj_issues from authenticated;
revoke all on public.postoj_issue_messages from authenticated;
grant select, insert, delete on public.postoj_issues to authenticated;
-- Szef zmienia tylko stan, pilność i tytuł zgłoszenia.
grant update (status, urgent, title) on public.postoj_issues to authenticated;
grant select, insert on public.postoj_issue_messages to authenticated;
grant select, insert, update on public.postoj_issue_reads to authenticated;

-- Nowe wiadomości trafiają na żywo do otwartej aplikacji (Supabase Realtime).
-- Realtime też pilnuje zasad odczytu wyżej.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'postoj_issues') then
      alter publication supabase_realtime add table public.postoj_issues;
    end if;
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'postoj_issue_messages') then
      alter publication supabase_realtime add table public.postoj_issue_messages;
    end if;
  end if;
end;
$$;

-- ------------------------------------------------------------------
-- Zdjęcia usterek (Supabase Storage)
-- ------------------------------------------------------------------
-- Prywatny magazyn: pliku nie da się otworzyć samym adresem. Aplikacja
-- zmniejsza zdjęcia przed wysłaniem, stąd limit 3 MB i tylko JPEG.
-- Ścieżka: właściciel floty / zgłoszenie / plik.jpg.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('postoj-usterki', 'postoj-usterki', false, 3145728, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Czy zalogowany może dodać taki plik: własne zgłoszenie (kierowca) albo
-- zgłoszenie z własnej floty (szef), poprawna nazwa i limity liczby plików.
create or replace function public.postoj_photo_upload_ok(p_name text)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  part text[] := string_to_array(p_name, '/');
  iss record;
begin
  if p_name is null or p_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.]jpg$' then
    return false;
  end if;
  select i.owner, i.driver_id into iss from public.postoj_issues i
  where i.id::text = part[2] and i.owner::text = part[1];
  if not found then return false; end if;
  if not ((iss.owner = auth.uid() and public.postoj_is_admin())
          or exists (select 1 from public.postoj_my_driver() m
                     where m.owner = iss.owner and m.id = iss.driver_id)) then
    return false;
  end if;
  return (select count(*) from storage.objects o
          where o.bucket_id = 'postoj-usterki' and o.name like part[1] || '/' || part[2] || '/%') < 200
     and (select count(*) from storage.objects o
          where o.bucket_id = 'postoj-usterki' and o.owner_id = auth.uid()::text
            and o.created_at > now() - interval '1 hour') < 60;
end;
$$;
revoke execute on function public.postoj_photo_upload_ok(text) from public, anon;
grant execute on function public.postoj_photo_upload_ok(text) to authenticated;

drop policy if exists "postoj usterki read" on storage.objects;
drop policy if exists "postoj usterki upload" on storage.objects;
drop policy if exists "postoj usterki delete" on storage.objects;
-- Odczyt: szef całą swoją flotę, kierowca zdjęcia z własnych zgłoszeń
-- (podzapytanie działa z jego prawami odczytu zgłoszeń).
create policy "postoj usterki read" on storage.objects for select to authenticated
  using (bucket_id = 'postoj-usterki' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and (select public.postoj_is_admin()))
    or exists (select 1 from public.postoj_issues i
               where i.id::text = (storage.foldername(objects.name))[2]
                 and i.owner::text = (storage.foldername(objects.name))[1])));
create policy "postoj usterki upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'postoj-usterki' and public.postoj_photo_upload_ok(name));
-- Usuwanie: szef w swojej flocie, a autor tylko plik, który nie trafił do
-- żadnej wiadomości (sprzątanie po nieudanym wysłaniu).
create policy "postoj usterki delete" on storage.objects for delete to authenticated
  using (bucket_id = 'postoj-usterki' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and (select public.postoj_is_admin()))
    or (owner_id = (select auth.uid())::text
        and not exists (select 1 from public.postoj_issue_messages m
                        where m.issue_id::text = (storage.foldername(objects.name))[2]
                          and objects.name = any (m.photos)))));

-- ------------------------------------------------------------------
-- Protokoły zdania i odbioru auta
-- ------------------------------------------------------------------
-- Kierowca odbiera albo zdaje auto: zdjęcia, przebieg, wyposażenie.
-- Kierowca nie zmieni zapisanego protokołu. Szef floty może poprawić pomyłkę
-- albo go usunąć, a pierwszy wpis zostaje w kolumnie original. Rejestracja
-- i nazwisko są przepisane do protokołu: usunięcie auta albo kierowcy
-- (także import kopii) go nie kasuje.
create table if not exists public.postoj_protocols (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null references auth.users (id) on delete cascade,
  vehicle_id  text,
  driver_id   text,
  created_by  uuid references auth.users (id) on delete set null,
  kind        text not null check (kind in ('odbior', 'zdanie')),
  plate       text not null,
  driver_name text not null default '',
  mileage     integer not null check (mileage between 0 and 3000000),
  equipment   text[] not null default '{}' check (equipment <@ array[
                'kluczyk', 'wypis', 'lampa', 'numery', 'kamizelki',
                'apteczka', 'gasnica', 'trojkat', 'kolo']),
  note        text not null default '' check (char_length(note) <= 1000),
  -- Folder ze zdjęciami: numer rejestracyjny_data, np. ZS5093L_2026-12-29.
  folder      text not null,
  photos      text[] not null check (cardinality(photos) between 5 and 10),
  created_at  timestamptz not null default now(),
  foreign key (owner, vehicle_id) references public.postoj_vehicles (owner, id) on delete set null (vehicle_id),
  foreign key (owner, driver_id) references public.postoj_drivers (owner, id) on delete set null (driver_id)
);
-- Poprawka szefa floty: kiedy i co było wpisane na początku.
alter table public.postoj_protocols add column if not exists edited_at timestamptz;
alter table public.postoj_protocols add column if not exists original jsonb;
create index if not exists postoj_protocols_owner on public.postoj_protocols (owner, created_at desc);
create index if not exists postoj_protocols_author on public.postoj_protocols (created_by, created_at desc);

-- Rejestracja w nazwie folderu: wielkie litery i cyfry, bez spacji.
create or replace function public.postoj_plate_key(p_plate text)
returns text
language sql immutable
set search_path = ''
as $$
  select coalesce(nullif(regexp_replace(upper(coalesce(p_plate, '')), '[^A-Z0-9]', '', 'g'), ''), 'AUTO')
$$;

-- Data z nazwy folderu: dziś, z zapasem doby na przełom nocy i zegar telefonu.
create or replace function public.postoj_folder_date_ok(p_folder text)
returns boolean
language plpgsql stable
set search_path = ''
as $$
begin
  return abs(right(p_folder, 10)::date - (now() at time zone 'Europe/Warsaw')::date) <= 1;
exception when others then
  return false;
end;
$$;

-- Nowy protokół: autora, podpis, rejestrację i czas ustawia baza.
create or replace function public.postoj_protocol_before_insert()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  me record;
  slot text;
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.note := btrim(new.note);
  if new.owner = auth.uid() and public.postoj_is_admin() then
    new.driver_id := null;
    new.driver_name := 'Szef floty';
  else
    select d.id, d.name into me from public.postoj_drivers d
    where d.owner = new.owner and (d.owner, d.id) in (select m.owner, m.id from public.postoj_my_driver() m)
    limit 1;
    if not found then
      raise exception 'Protokół wypełnia kierowca tej floty.' using errcode = '42501';
    end if;
    new.driver_id := me.id;
    new.driver_name := me.name;
  end if;
  select v.plate into new.plate from public.postoj_vehicles v where v.owner = new.owner and v.id = new.vehicle_id;
  if new.plate is null then
    raise exception 'Nie ma takiego auta w tej flocie.' using errcode = '22023';
  end if;
  if new.folder is distinct from public.postoj_plate_key(new.plate) || '_' || right(new.folder, 10)
     or not public.postoj_folder_date_ok(new.folder) then
    raise exception 'Data w telefonie nie zgadza się z dzisiejszą. Ustaw ją i spróbuj ponownie.' using errcode = '22023';
  end if;
  if (select count(*) from public.postoj_protocols p
      where p.created_by = auth.uid() and p.created_at > now() - interval '1 hour') >= 12 then
    raise exception 'Za dużo protokołów w ciągu godziny. Spróbuj później.' using errcode = '54000';
  end if;
  -- Zdjęcia: własne, świeżo wysłane do tego folderu i nieużyte w innym protokole.
  if exists (
    select 1 from unnest(new.photos) as p
    where p is null
       or not starts_with(p, new.owner::text || '/' || new.folder || '/')
       or not exists (select 1 from storage.objects o
                      where o.bucket_id = 'postoj-protokoly' and o.name = p and o.owner_id = auth.uid()::text)
  ) or exists (select 1 from public.postoj_protocols q where q.owner = new.owner and q.photos && new.photos) then
    raise exception 'Zdjęcia nie dotarły do bazy. Wyślij protokół jeszcze raz.' using errcode = '22023';
  end if;
  -- Komplet: cztery narożniki auta i licznik.
  foreach slot in array array['przod-lewy', 'przod-prawy', 'tyl-prawy', 'tyl-lewy', 'licznik'] loop
    if not exists (select 1 from unnest(new.photos) as p where p like '%\_' || new.kind || '\_' || slot || '\_%') then
      raise exception 'Brakuje zdjęcia auta w protokole.' using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;
revoke execute on function public.postoj_protocol_before_insert() from public, anon, authenticated;

drop trigger if exists before_insert on public.postoj_protocols;
create trigger before_insert before insert on public.postoj_protocols
  for each row execute function public.postoj_protocol_before_insert();

-- Poprawka szefa floty: rodzaj, auto, przebieg, wyposażenie i uwagi.
-- Zdjęć nie da się podmienić, zmienia się najwyżej ich folder i nazwa.
create or replace function public.postoj_protocol_before_update()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  new.note := btrim(new.note);
  -- Bez zmiany treści: usunięte auto, kierowca albo konto (klucze obce).
  if (new.kind, new.mileage, new.equipment, new.note, new.folder, new.photos)
       is not distinct from (old.kind, old.mileage, old.equipment, old.note, old.folder, old.photos)
     and (new.vehicle_id is null or new.vehicle_id is not distinct from old.vehicle_id) then
    return new;
  end if;
  new.vehicle_id := coalesce(new.vehicle_id, old.vehicle_id);
  if new.vehicle_id is distinct from old.vehicle_id then
    select v.plate into new.plate from public.postoj_vehicles v where v.owner = new.owner and v.id = new.vehicle_id;
    if new.plate is null then
      raise exception 'Nie ma takiego auta w tej flocie.' using errcode = '22023';
    end if;
    if new.folder is distinct from public.postoj_plate_key(new.plate) || '_' || right(old.folder, 10) then
      raise exception 'Folder ze zdjęciami nie pasuje do auta.' using errcode = '22023';
    end if;
  elsif new.folder is distinct from old.folder then
    raise exception 'Folder ze zdjęciami nie pasuje do auta.' using errcode = '22023';
  end if;
  -- Te same ujęcia w tej samej kolejności, w dobrym folderze i z dobrym rodzajem w nazwie.
  if cardinality(new.photos) <> cardinality(old.photos) or exists (
    select 1 from unnest(new.photos, old.photos) as t(p, q)
    where p is null
       or not starts_with(p, new.owner::text || '/' || new.folder || '/')
       or split_part(split_part(p, '/', 3), '_', 2) <> new.kind
       or split_part(split_part(p, '/', 3), '_', 1) <> split_part(split_part(q, '/', 3), '_', 1)
       or split_part(split_part(p, '/', 3), '_', 3) <> split_part(split_part(q, '/', 3), '_', 3)
       or not exists (select 1 from storage.objects o where o.bucket_id = 'postoj-protokoly' and o.name = p)
  ) or exists (select 1 from public.postoj_protocols r
               where r.owner = new.owner and r.id <> new.id and r.photos && new.photos) then
    raise exception 'Protokół zmienił się w międzyczasie. Odśwież stronę i popraw go jeszcze raz.' using errcode = '22023';
  end if;
  new.edited_at := now();
  new.original := coalesce(old.original, jsonb_build_object(
    'kind', old.kind, 'plate', old.plate, 'mileage', old.mileage,
    'equipment', to_jsonb(old.equipment), 'note', old.note));
  return new;
end;
$$;
revoke execute on function public.postoj_protocol_before_update() from public, anon, authenticated;

drop trigger if exists before_update on public.postoj_protocols;
create trigger before_update before update on public.postoj_protocols
  for each row execute function public.postoj_protocol_before_update();

alter table public.postoj_protocols enable row level security;
drop policy if exists "read" on public.postoj_protocols;
drop policy if exists "write" on public.postoj_protocols;
drop policy if exists "admin deletes" on public.postoj_protocols;
drop policy if exists "admin corrects" on public.postoj_protocols;
create policy "read" on public.postoj_protocols for select to authenticated
  using (((select auth.uid()) = owner and (select public.postoj_is_admin()))
         or (created_by = (select auth.uid()) and owner in (select m.owner from public.postoj_my_driver() m)));
create policy "write" on public.postoj_protocols for insert to authenticated
  with check (created_by = (select auth.uid())
              and (((select auth.uid()) = owner and (select public.postoj_is_admin()))
                   or owner in (select m.owner from public.postoj_my_driver() m)));
create policy "admin deletes" on public.postoj_protocols for delete to authenticated
  using ((select auth.uid()) = owner and (select public.postoj_is_admin()));
create policy "admin corrects" on public.postoj_protocols for update to authenticated
  using ((select auth.uid()) = owner and (select public.postoj_is_admin()))
  with check ((select auth.uid()) = owner and (select public.postoj_is_admin()));
revoke all on public.postoj_protocols from anon;
revoke all on public.postoj_protocols from authenticated;
grant select, insert, delete on public.postoj_protocols to authenticated;
grant update (kind, vehicle_id, mileage, equipment, note, folder, photos) on public.postoj_protocols to authenticated;

-- Prywatny magazyn zdjęć z protokołów. Ścieżka:
-- właściciel floty / ZS5093L_2026-12-29 / 14-05_odbior_przod-lewy_1a2b3c4d.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('postoj-protokoly', 'postoj-protokoly', false, 3145728, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Czy zalogowany może dodać taki plik: własna flota, folder istniejącego auta
-- z dzisiejszą datą, poprawna nazwa i limit na godzinę. Szef floty, który
-- poprawia protokół, kopiuje zdjęcia także do folderu z datą tego protokołu.
create or replace function public.postoj_protocol_upload_ok(p_name text)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  part text[] := string_to_array(p_name, '/');
begin
  if p_name is null or p_name !~ ('^[0-9a-f-]{36}/[A-Z0-9]{1,20}_[0-9]{4}-[0-9]{2}-[0-9]{2}/'
      || '[0-9]{2}-[0-9]{2}_(odbior|zdanie)_(przod-lewy|przod-prawy|tyl-prawy|tyl-lewy|licznik|dodatkowe-[1-5])_[0-9a-f]{8}[.]jpg$') then
    return false;
  end if;
  if not ((part[1] = auth.uid()::text and public.postoj_is_admin())
          or exists (select 1 from public.postoj_my_driver() m where m.owner::text = part[1])) then
    return false;
  end if;
  if not public.postoj_folder_date_ok(part[2]) and not (part[1] = auth.uid()::text and exists (
    select 1 from public.postoj_protocols p
    where p.owner = auth.uid() and right(p.folder, 10) = right(part[2], 10)
  )) then
    return false;
  end if;
  if not exists (
    select 1 from public.postoj_vehicles v
    where v.owner::text = part[1] and part[2] = public.postoj_plate_key(v.plate) || '_' || right(part[2], 10)
  ) and not (part[1] = auth.uid()::text and exists (
    select 1 from public.postoj_protocols p where p.owner = auth.uid() and p.folder = part[2]
  )) then
    return false;
  end if;
  return (select count(*) from storage.objects o
          where o.bucket_id = 'postoj-protokoly' and o.owner_id = auth.uid()::text
            and o.created_at > now() - interval '1 hour') < 120;
end;
$$;
revoke execute on function public.postoj_protocol_upload_ok(text) from public, anon;
grant execute on function public.postoj_protocol_upload_ok(text) to authenticated;

drop policy if exists "postoj protokoly read" on storage.objects;
drop policy if exists "postoj protokoly upload" on storage.objects;
drop policy if exists "postoj protokoly delete" on storage.objects;
-- Odczyt: szef całą swoją flotę, kierowca zdjęcia, które sam zrobił, i zdjęcia
-- ze swoich protokołów (po poprawce szefa plik jest nowy i należy do szefa).
create policy "postoj protokoly read" on storage.objects for select to authenticated
  using (bucket_id = 'postoj-protokoly' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and (select public.postoj_is_admin()))
    or (owner_id = (select auth.uid())::text
        and (storage.foldername(name))[1] in (select m.owner::text from public.postoj_my_driver() m))
    or exists (select 1 from public.postoj_protocols p
               where p.created_by = (select auth.uid()) and objects.name = any (p.photos))));
create policy "postoj protokoly upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'postoj-protokoly' and public.postoj_protocol_upload_ok(name));
-- Usuwanie: szef w swojej flocie, autor tylko plik spoza zapisanych protokołów.
create policy "postoj protokoly delete" on storage.objects for delete to authenticated
  using (bucket_id = 'postoj-protokoly' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and (select public.postoj_is_admin()))
    or (owner_id = (select auth.uid())::text
        and not exists (select 1 from public.postoj_protocols p where objects.name = any (p.photos)))));
