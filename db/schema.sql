-- Flexi — Supabase schema, row-level security, and match-making trigger.
--
-- Paste this into the Supabase SQL editor. Run it as many times as you like:
-- every statement is idempotent, so applying it to a database that already has
-- it upgrades that database rather than failing.
--
-- That is what the file has always been trying to be — `create table if not
-- exists` throughout, `duplicate_column` guards on every added column, the
-- `shifts_status_check` widening, the `bookings.slot` backfill and retype. It
-- previously said "one project = one run", and that belief was how it came to
-- accumulate an upgrade path that could never actually run: 15 of its 28
-- policies had no `drop policy if exists`, so a second run aborted at the first
-- one and nothing below it was ever reached.
--
-- So: when adding to this file, assume it will land on a database that already
-- exists. `db/__tests__/rerunnable.test.mjs` fails if any statement stops being
-- safe to repeat.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  role        text check (role in ('worker', 'business')),
  created_at  timestamptz not null default now()
);

create table if not exists public.worker_profiles (
  id                uuid primary key references public.profiles (id) on delete cascade,
  full_name         text not null,
  headline          text,
  bio               text,
  city              text,
  skills            text[] not null default '{}',
  years_experience  int not null default 0,
  desired_rate_cents integer,
  availability      text[] not null default '{}',
  avatar_url        text,
  resume_url        text,
  resume_name       text,
  updated_at        timestamptz not null default now()
);

-- W-2 payroll onboarding state. Flexi is the employer of record, so a worker
-- must be legally onboarded before they can be booked; `accept_offer` enforces
-- that below. Existing rows default to `not_started`.
--
-- Only a status and an opaque provider id live here. No SSN, bank account or
-- I-9 document is ever stored by Flexi — the provider's hosted flow collects
-- those directly from the worker, which is the whole reason for using one.
do $$ begin
  alter table public.worker_profiles
    add column payroll_status text not null default 'not_started'
    check (payroll_status in ('not_started', 'in_progress', 'blocked', 'ready'));
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.worker_profiles add column payroll_employee_id text;
exception when duplicate_column then null; end $$;

create table if not exists public.businesses (
  id            uuid primary key references public.profiles (id) on delete cascade,
  company_name  text not null,
  category      text,
  city          text,
  about         text,
  contact_name  text,
  logo_url      text,
  updated_at    timestamptz not null default now()
);

-- How this business talks and what it expects, captured once at onboarding.
-- Prompt context for the opener Flexi sends on their behalf; every key is
-- optional, so an employer who skips the step stores `{}` rather than null and
-- readers never have to distinguish "skipped" from "not asked yet".
do $$ begin
  alter table public.businesses
    add column ai_profile jsonb not null default '{}'::jsonb;
exception when duplicate_column then null; end $$;

create table if not exists public.shifts (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses (id) on delete cascade,
  title         text not null,
  role          text not null,
  pay_rate_cents integer not null,
  pay_type      text not null default 'hour' check (pay_type in ('hour', 'shift')),
  date          date not null,
  start_time    text not null,
  end_time      text not null,
  location      text,
  description   text,
  requirements  text[] not null default '{}',
  -- `filled` (a worker accepted an offer) and `closed` (the employer called it
  -- off) both leave every deck; they are kept apart because no-show, show-up
  -- rate and timesheet policy all need to know which happened.
  status        text not null default 'open' check (status in ('open', 'filled', 'closed')),
  created_at    timestamptz not null default now()
);

-- Widen the status check on databases created before `filled` existed: the
-- `create table if not exists` above is a no-op for them, so the constraint
-- has to be replaced explicitly. Dropping first keeps this re-runnable.
--
-- Historical rows are left alone on purpose. A shift closed before this change
-- might have been staffed or might have been called off, and nothing stored
-- distinguishes them — guessing would corrupt the very distinction being added.
alter table public.shifts drop constraint if exists shifts_status_check;
alter table public.shifts
  add constraint shifts_status_check check (status in ('open', 'filled', 'closed'));

-- ---------------------------------------------------------------------------
-- Money is an integer count of cents. Always. No exceptions.
-- ---------------------------------------------------------------------------
--
-- Never `numeric`, never a float. A rate is multiplied by hours worked and then
-- by a vertical markup before anyone is paid, so a representation error does
-- not stay small — it compounds into the number on somebody's payslip.
--
-- `pay_rate` and `desired_rate` were `numeric` and are converted below. They
-- were the last two, so the rule above now holds across the whole schema; if
-- you are adding a money column, it ends in `_cents` and it is an integer.
--
-- Dollars exist only where a person types or reads one. `dollarsToCents` and
-- `formatRate` in `src/lib/util.ts` are those two edges, and nothing between
-- them handles a fractional cent.
do $$ begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'shifts' and column_name = 'pay_rate'
  ) then
    alter table public.shifts rename column pay_rate to pay_rate_cents;
    -- `round` is deliberate but not load-bearing, and it is worth saying which.
    --
    -- Unlike the JavaScript side, there is no floating-point hazard here at
    -- all: `numeric` is exact decimal, so `8.15 * 100` is exactly `815.00`.
    -- And `numeric::integer` in PostgreSQL *rounds* rather than truncating, so
    -- `(18.999 * 100)::integer` is already 1900. The cast alone would be
    -- correct.
    --
    -- It stays because rounding money should be stated rather than inherited
    -- from a cast's behaviour that a reader has to know to check. A value with
    -- a third decimal can only arrive by hand — the app rejects it — and this
    -- says out loud what happens to it.
    alter table public.shifts
      alter column pay_rate_cents type integer using round(pay_rate_cents * 100);
  end if;

  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'worker_profiles'
       and column_name = 'desired_rate'
  ) then
    alter table public.worker_profiles rename column desired_rate to desired_rate_cents;
    alter table public.worker_profiles
      alter column desired_rate_cents type integer using round(desired_rate_cents * 100);
  end if;
end $$;

-- IANA zone the shift's wall-clock times belong to, e.g. `America/Chicago`,
-- captured from the poster's device. Nullable on purpose: shifts posted before
-- this existed have no reliable zone to infer, and the app reads those in the
-- viewer's zone exactly as it always did. Guessing would be worse than absent.
--
-- `shift_slot` resolves it into real instants, so a shift's start and end are
-- absolute points in time rather than a wall clock with no zone attached.
do $$ begin
  alter table public.shifts add column timezone text;
exception when duplicate_column then null; end $$;

create table if not exists public.swipes (
  id          uuid primary key default gen_random_uuid(),
  swiper_id   uuid not null references public.profiles (id) on delete cascade,
  role        text not null check (role in ('worker', 'business')),
  shift_id    uuid not null references public.shifts (id) on delete cascade,
  worker_id   uuid not null references public.profiles (id) on delete cascade,
  direction   text not null check (direction in ('like', 'pass', 'super')),
  created_at  timestamptz not null default now(),
  unique (swiper_id, role, shift_id, worker_id)
);

-- Conversation threads. Named `matches` for continuity: every `messages` row
-- points at it, so renaming the table would orphan existing chat history. A
-- row here means a worker showed interest in a shift and a conversation is
-- open, not that anything was agreed.
create table if not exists public.matches (
  id               uuid primary key default gen_random_uuid(),
  shift_id         uuid not null references public.shifts (id) on delete cascade,
  worker_id        uuid not null references public.profiles (id) on delete cascade,
  business_id      uuid not null references public.profiles (id) on delete cascade,
  created_at       timestamptz not null default now(),
  last_message     text,
  last_message_at  timestamptz,
  unique (shift_id, worker_id)
);

-- When the employer discarded the suggested opener for this thread. The draft
-- is derived from their voice profile and never stored, so this is the only
-- state it needs. Nullable: null means "not decided yet", which is what makes
-- the draft appear.
do $$ begin
  alter table public.matches add column opener_dismissed_at timestamptz;
exception when duplicate_column then null; end $$;

create table if not exists public.messages (
  id          uuid primary key default gen_random_uuid(),
  match_id    uuid not null references public.matches (id) on delete cascade,
  sender_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null,
  created_at  timestamptz not null default now()
);

-- Foreign key used by the business deck join (swipes -> worker_profiles).
do $$ begin
  alter table public.swipes
    add constraint swipes_worker_id_fkey
    foreign key (worker_id) references public.worker_profiles (id) on delete cascade;
exception when duplicate_object then null; end $$;

create index if not exists shifts_status_idx on public.shifts (status);
create index if not exists swipes_shift_idx on public.swipes (shift_id);
create index if not exists messages_match_idx on public.messages (match_id);

-- ---------------------------------------------------------------------------
-- Match-making trigger: create a match once BOTH sides have liked.
-- SECURITY DEFINER so it can insert the match row regardless of who swiped.
-- ---------------------------------------------------------------------------

-- A worker's like opens a conversation thread with the employer. It does not
-- mean the two sides agreed anything: nothing is agreed until an offer is sent
-- and accepted, which is the single commit point for money.
--
-- This replaces the mutual-like matcher. Business-role swipes no longer happen
-- (the employer reviews an Interested list instead of swiping a deck), so they
-- are ignored rather than removed — dropping the branch would strand the
-- `role = 'business'` rows already in `swipes`.
create or replace function public.on_swipe()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business uuid;
begin
  if new.direction = 'pass' or new.role <> 'worker' then
    return new;
  end if;

  select business_id into v_business from public.shifts where id = new.shift_id;
  if v_business is null then
    return new;
  end if;

  -- Idempotent: a worker re-liking the same shift reuses the open thread
  -- rather than starting a second one.
  insert into public.matches (shift_id, worker_id, business_id)
  values (new.shift_id, new.worker_id, v_business)
  on conflict (shift_id, worker_id) do nothing;

  return new;
end;
$$;

drop trigger if exists trg_on_swipe on public.swipes;
create trigger trg_on_swipe
  after insert on public.swipes
  for each row execute function public.on_swipe();

-- Backfill: likes recorded while threads only opened on a mutual like have no
-- thread, so the employer's Message action would have nowhere to go. Open one
-- per outstanding like. Idempotent — `on conflict` leaves existing threads and
-- their messages untouched.
insert into public.matches (shift_id, worker_id, business_id, created_at)
select distinct on (sw.shift_id, sw.worker_id)
       sw.shift_id, sw.worker_id, s.business_id, sw.created_at
from public.swipes sw
join public.shifts s on s.id = sw.shift_id
where sw.role = 'worker'
  and sw.direction <> 'pass'
order by sw.shift_id, sw.worker_id, sw.created_at
on conflict (shift_id, worker_id) do nothing;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles        enable row level security;
alter table public.worker_profiles enable row level security;
alter table public.businesses      enable row level security;
alter table public.shifts          enable row level security;
alter table public.swipes          enable row level security;
alter table public.matches         enable row level security;
alter table public.messages        enable row level security;

-- profiles: read/write your own row
drop policy if exists "profiles self read"   on public.profiles;
create policy "profiles self read"   on public.profiles for select using (auth.uid() = id);
drop policy if exists "profiles self insert" on public.profiles;
create policy "profiles self insert" on public.profiles for insert with check (auth.uid() = id);
drop policy if exists "profiles self update" on public.profiles;
create policy "profiles self update" on public.profiles for update using (auth.uid() = id);

-- worker_profiles & businesses are listings: any signed-in user can read them,
-- but only the owner can write their own.
drop policy if exists "workers readable"   on public.worker_profiles;
create policy "workers readable"   on public.worker_profiles for select using (auth.role() = 'authenticated');
drop policy if exists "workers self write" on public.worker_profiles;
create policy "workers self write" on public.worker_profiles for all
  using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "businesses readable"   on public.businesses;
create policy "businesses readable"   on public.businesses for select using (auth.role() = 'authenticated');
drop policy if exists "businesses self write" on public.businesses;
create policy "businesses self write" on public.businesses for all
  using (auth.uid() = id) with check (auth.uid() = id);

-- shifts: anyone signed in can browse; only the owning business can write.
drop policy if exists "shifts readable"   on public.shifts;
create policy "shifts readable"   on public.shifts for select using (auth.role() = 'authenticated');
drop policy if exists "shifts owner write" on public.shifts;
create policy "shifts owner write" on public.shifts for all
  using (auth.uid() = business_id) with check (auth.uid() = business_id);

-- WHICH columns an owner may change once somebody is booked is a separate
-- question, and this policy cannot answer it — `with check` only ever sees the
-- new row, so there is no `old` to compare against. The same limitation as on
-- `matches` above, and here it needs the other remedy: a trigger, because the
-- rule is conditional on a booking existing rather than absolute. Column
-- privileges would freeze pay and times on *unbooked* shifts too, which is
-- exactly the ordinary editing an employer must keep.
--
-- See `shift_terms_locked` below.

-- swipes: you can read and create your own.
drop policy if exists "swipes self read"   on public.swipes;
create policy "swipes self read"   on public.swipes for select using (auth.uid() = swiper_id);
drop policy if exists "swipes self insert" on public.swipes;
create policy "swipes self insert" on public.swipes for insert with check (auth.uid() = swiper_id);
-- A business also needs to see worker swipes on its own shifts (to build the deck).
drop policy if exists "swipes on my shifts" on public.swipes;
create policy "swipes on my shifts" on public.swipes for select using (
  exists (select 1 from public.shifts s where s.id = shift_id and s.business_id = auth.uid())
);

-- matches: visible to the two participants.
drop policy if exists "matches participants" on public.matches;
create policy "matches participants" on public.matches for select using (
  auth.uid() = worker_id or auth.uid() = business_id
);
-- A participant may touch their own thread, and only their own thread. The
-- `with check` is stated rather than left implicit: with it omitted Postgres
-- reuses `using` as the check, which happens to be the same expression here,
-- but relying on that makes the next edit to `using` silently change what a row
-- is allowed to become.
drop policy if exists "matches participant update" on public.matches;
create policy "matches participant update" on public.matches for update
  using (auth.uid() = worker_id or auth.uid() = business_id)
  with check (auth.uid() = worker_id or auth.uid() = business_id);

-- Which COLUMNS a participant may write is a separate question, and a policy
-- cannot answer it: `with check` only ever sees the new row, so there is no way
-- to say "this column must not change" — no `old` to compare against, unlike in
-- a trigger. Column privileges are the mechanism for that.
--
-- `sendMessage` is the only client write to this table anywhere in the app and
-- it sets exactly these two columns. What identifies the thread — which shift,
-- which worker, which business — is written once by `on_swipe` and must never
-- move afterwards: repointing a thread would carry its whole message history to
-- a different shift, or hand it to a business that was never part of it.
--
-- `on_swipe` is unaffected: it is `security definer`, so it runs as the owner
-- rather than as `authenticated`.
revoke update on public.matches from authenticated;
grant update (last_message, last_message_at, opener_dismissed_at) on public.matches to authenticated;

-- messages: readable/writable by either participant of the parent match.
drop policy if exists "messages read" on public.messages;
create policy "messages read" on public.messages for select using (
  exists (
    select 1 from public.matches m
    where m.id = match_id and (m.worker_id = auth.uid() or m.business_id = auth.uid())
  )
);
drop policy if exists "messages send" on public.messages;
create policy "messages send" on public.messages for insert with check (
  sender_id = auth.uid() and exists (
    select 1 from public.matches m
    where m.id = match_id and (m.worker_id = auth.uid() or m.business_id = auth.uid())
  )
);

-- ---------------------------------------------------------------------------
-- Race-mode offers: an employer sends one shift to several interested workers
-- and the first acceptance wins. See `accept_offer` below for the locking.
-- ---------------------------------------------------------------------------

-- 'standard' keeps the existing swipe-and-match behaviour; 'race' opts the
-- shift into batch offers.
do $$ begin
  alter table public.shifts
    add column fill_mode text not null default 'standard'
    check (fill_mode in ('standard', 'race'));
exception when duplicate_column then null; end $$;

create table if not exists public.offer_batches (
  id           uuid primary key default gen_random_uuid(),
  shift_id     uuid not null references public.shifts (id) on delete cascade,
  business_id  uuid not null references public.profiles (id) on delete cascade,
  created_at   timestamptz not null default now()
);

create table if not exists public.offers (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid not null references public.offer_batches (id) on delete cascade,
  shift_id      uuid not null references public.shifts (id) on delete cascade,
  worker_id     uuid not null references public.profiles (id) on delete cascade,
  status        text not null default 'sent'
                check (status in ('sent', 'accepted', 'filled', 'declined')),
  created_at    timestamptz not null default now(),
  responded_at  timestamptz,
  unique (batch_id, worker_id)
);

-- One booking per shift. This unique constraint is the last line of defence
-- against a double-booking if two accepts somehow slip past the row lock.
create table if not exists public.bookings (
  id           uuid primary key default gen_random_uuid(),
  shift_id     uuid not null unique references public.shifts (id) on delete cascade,
  worker_id    uuid not null references public.profiles (id) on delete cascade,
  business_id  uuid not null references public.profiles (id) on delete cascade,
  offer_id     uuid references public.offers (id) on delete set null,
  status       text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  created_at   timestamptz not null default now()
);

-- The shift's window as a range of real instants, used by the overlap
-- constraint below, by the overlap check in `accept_offer`, and by the ended
-- check there — one definition so they cannot disagree.
--
-- `start_time` / `end_time` are free text and nothing validates their order. An
-- end that is not after the start means the shift runs past midnight, so the
-- end belongs to the following day: 22:00–02:00 is a four-hour overnight shift,
-- not an empty one.
--
-- The zone is what makes this a `tstzrange` rather than the `tsrange` it used
-- to be. Without one the range was a wall clock with nothing saying whose, so
-- it could only ever be compared against another shift — never against the
-- clock, and never correctly against a shift in a different zone. `AT TIME
-- ZONE` on a naive timestamp is immutable, so this function stays immutable and
-- DST is handled by the zone rather than by arithmetic here.
--
-- `America/Chicago` stands in when a shift has no zone. Those are the rows
-- posted before the column existed, and this is the choice AC-2 asks to be
-- written down rather than left to be inferred later:
--
--   * Their times were *already* being compared in a single unstated zone, so
--     naming one changes nothing about how they compare with each other. It
--     only makes the assumption legible.
--   * Central covers Texas and Oklahoma, and sits between Eastern (FL, GA) and
--     Mountain (AZ), so the worst case for a mis-zoned legacy row is two hours
--     rather than three.
--   * It is deliberately not `UTC`. UTC would be wrong for all five launch
--     states by four to seven hours and would resurrect exactly the bug this
--     replaces.
--
-- New shifts always carry their own zone, so this fallback shrinks to nothing.
drop function if exists public.shift_slot(date, text, text);

create or replace function public.shift_slot(p_date date, p_start text, p_end text, p_timezone text)
returns tstzrange
language sql
immutable
as $$
  select tstzrange(
    (p_date + p_start::time) at time zone coalesce(p_timezone, 'America/Chicago'),
    (case when p_end::time > p_start::time
          then p_date + p_end::time
          else p_date + 1 + p_end::time
     end) at time zone coalesce(p_timezone, 'America/Chicago'),
    '[)'
  );
$$;

-- One worker cannot hold two confirmed bookings that overlap in time.
--
-- The shift row lock in `accept_offer` only serialises accepts for the *same*
-- shift. One worker accepting two different overlapping shifts at once locks
-- two different rows, so both calls can clear the time check before either
-- inserts. Carrying the window on the booking itself lets an exclusion
-- constraint catch that however the two statements interleave.
create extension if not exists btree_gist;

do $$ begin
  alter table public.bookings add column slot tstzrange;
exception when duplicate_column then null; end $$;

-- Databases created before the zone existed carry `slot` as a naive `tsrange`.
-- There is no cast from one to the other, and inventing one would mean guessing
-- a zone per row — so the column is retyped and emptied, and the recompute
-- below rebuilds every value from the shift it came from. `slot` is derived
-- data, never entered, so nothing is lost.
--
-- The exclusion constraint has to go first: it indexes the column being
-- retyped. It is recreated below, against the new type.
do $$ begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'bookings'
       and column_name = 'slot' and udt_name = 'tsrange'
  ) then
    alter table public.bookings drop constraint if exists bookings_no_worker_overlap;
    alter table public.bookings alter column slot drop not null;
    alter table public.bookings alter column slot type tstzrange using null;
  end if;
end $$;

-- Recompute rows the column is missing, rows just emptied by the retype above,
-- and rows an earlier definition of `shift_slot` collapsed to the empty range
-- (every overnight shift booked before BIG-62). Empty ranges overlap nothing,
-- so those bookings are invisible to the constraint until they are rebuilt.
update public.bookings b
   set slot = public.shift_slot(s.date, s.start_time, s.end_time, s.timezone)
  from public.shifts s
 where s.id = b.shift_id and (b.slot is null or isempty(b.slot));

alter table public.bookings alter column slot set not null;

-- Guarded by an explicit lookup rather than by trapping `duplicate_object`,
-- which is what this used to do and which never worked. An exclusion constraint
-- builds an index of the same name, and Postgres reports that collision first
-- as `duplicate_table` — so the handler never fired and a second run raised
-- `relation "bookings_no_worker_overlap" already exists`. Nothing had exercised
-- it before: the retype above is the first change that drops this constraint
-- and puts it back.
do $$ begin
  if not exists (
    select 1 from pg_constraint where conname = 'bookings_no_worker_overlap'
  ) then
    alter table public.bookings
      add constraint bookings_no_worker_overlap
      exclude using gist (worker_id with =, slot with &&)
      where (status = 'confirmed');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Booked shifts are frozen on the terms that were agreed
-- ---------------------------------------------------------------------------
--
-- Once a worker holds a confirmed booking, the owning business may no longer
-- change what the worker signed up for. To change the terms they cancel and
-- post a new shift, which runs the cancellation policy and its consequences
-- rather than silently rewriting the deal.
--
-- Frozen: `pay_rate_cents`, `pay_type` (BIG-53 computes the payout from these),
-- `date`, `start_time`, `end_time`, `timezone` (the committed work, and what
-- `bookings.slot` was derived from — moving the zone moves the shift in real
-- time even with the wall clock untouched), and moving `status` back to `open`
-- on a shift somebody already holds.
--
-- Still editable: `title`, `role`, `location`, `description`, `requirements`.
-- An employer adding "use the side entrance" on the morning of a shift is
-- ordinary and useful, and nothing downstream computes money from it.
--
-- This has to be a trigger rather than a policy or a column privilege:
--   * a policy's `with check` sees only the new row, so it cannot tell that a
--     column *changed*;
--   * `revoke update (...)` is unconditional, and would also freeze shifts that
--     nobody has booked — the ordinary editing this must not touch.
--
-- `security definer` so the booking lookup does not depend on the caller's RLS
-- view of `bookings`. It would happen to work today, since the employer is the
-- `business_id` on the row and can see it — but a guard that stops guarding
-- because somebody narrowed an unrelated policy is not a guard.
create or replace function public.shift_terms_locked()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Nothing frozen is being touched, so there is no need to look for a booking.
  -- `is distinct from` rather than `<>` so a NULL on either side counts as
  -- unchanged-or-changed correctly; `timezone` is nullable on older shifts.
  if new.pay_rate_cents is not distinct from old.pay_rate_cents
 and new.pay_type   is not distinct from old.pay_type
 and new.date       is not distinct from old.date
 and new.start_time is not distinct from old.start_time
 and new.end_time   is not distinct from old.end_time
 and new.timezone   is not distinct from old.timezone
 and not (new.status = 'open' and old.status is distinct from 'open')
  then
    return new;
  end if;

  if exists (
    select 1 from public.bookings
     where shift_id = old.id and status = 'confirmed'
  ) then
    raise exception
      'This shift is booked. Pay, times and availability cannot change once a worker has accepted — cancel the booking and post a new shift instead.';
  end if;

  return new;
end;
$$;

-- `accept_offer` sets `status = 'filled'` immediately after inserting the
-- booking, so this trigger fires with a confirmed booking already present. That
-- is allowed and must stay allowed: `filled` is not `open`, and no other frozen
-- column moves, so it leaves through the fast path above. `closeShift` is the
-- same shape. If either ever starts changing a frozen column, this refuses it —
-- which is the intent, not a regression.
drop trigger if exists trg_shift_terms_locked on public.shifts;
create trigger trg_shift_terms_locked
  before update on public.shifts
  for each row execute function public.shift_terms_locked();

-- Expo push tokens. A user can have one row per device.
create table if not exists public.push_tokens (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  token       text not null,
  updated_at  timestamptz not null default now(),
  primary key (user_id, token)
);

create index if not exists offers_worker_idx   on public.offers (worker_id, status);
create index if not exists offers_shift_idx    on public.offers (shift_id);
create index if not exists bookings_worker_idx on public.bookings (worker_id);

-- Foreign key used by the offer -> worker profile join.
do $$ begin
  alter table public.offers
    add constraint offers_worker_id_fkey
    foreign key (worker_id) references public.worker_profiles (id) on delete cascade;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- accept_offer: the whole first-accept-wins decision in one transaction.
--
-- `select ... for update` on the shift row serialises concurrent accepts for
-- the same shift, so the booking check below cannot race. It does not cover
-- one worker accepting two different overlapping shifts at once — those lock
-- different rows — so the insert also relies on `bookings_no_worker_overlap`
-- and reports the loser as `overlap`. SECURITY DEFINER so it can move sibling
-- offers belonging to other workers.
--
-- Returns one of:
--   {"status":"accepted","bookingId":"..."}  booking created, siblings filled,
--                                            shift closed
--   {"status":"filled"}                      someone else already won
--   {"status":"overlap"}                     worker is busy at that time
--
-- Raises when a precondition fails: the offer is not `sent`, or the shift is
-- not `open`. Neither is reachable from the app today — nothing declines an
-- offer, and a losing racer is answered `filled` above — so these enforce in
-- the function what was previously only implied by what the client displays.
-- ---------------------------------------------------------------------------

create or replace function public.accept_offer(p_offer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me         uuid := auth.uid();
  v_offer      public.offers%rowtype;
  v_shift      public.shifts%rowtype;
  v_booking_id uuid;
  v_overlaps   int;
  v_slot       tstzrange;
begin
  select * into v_offer from public.offers where id = p_offer_id;
  if not found or v_offer.worker_id <> v_me then
    raise exception 'Offer not found';
  end if;

  -- Serialise every accept for this shift.
  select * into v_shift from public.shifts where id = v_offer.shift_id for update;
  if not found then
    raise exception 'Shift not found';
  end if;

  -- Someone already won this shift: retire the caller's offer and say so.
  if exists (select 1 from public.bookings where shift_id = v_offer.shift_id) then
    update public.offers
      set status = 'filled', responded_at = now()
      where shift_id = v_offer.shift_id and status = 'sent';
    return jsonb_build_object('status', 'filled');
  end if;

  -- Preconditions the client cannot be trusted to enforce. Deliberately after
  -- the booking test above: a worker who lost the race holds a `filled` offer
  -- on a `closed` shift, and must still get the friendly `filled` answer
  -- rather than one of these.
  if v_offer.status <> 'sent' then
    raise exception 'This offer is no longer available';
  end if;

  if v_shift.status <> 'open' then
    raise exception 'This shift is no longer open';
  end if;

  v_slot := public.shift_slot(v_shift.date, v_shift.start_time, v_shift.end_time, v_shift.timezone);

  -- Nobody can work a shift that is over, so it must not be bookable.
  --
  -- This is the check an earlier attempt got wrong, and the reason it was wrong
  -- is worth keeping: `shift_slot` used to return a naive wall clock, and
  -- comparing that to `now()` or `localtimestamp` measured it against the
  -- *database server's* clock — UTC on Supabase. An 18:00–23:00 shift in Texas
  -- was declared over at 18:00 local, because UTC had already passed 23:00. It
  -- refused live shifts rather than ended ones. Pinning the server `TimeZone`
  -- would not have rescued it either: the launch states span UTC-4 to UTC-7, so
  -- any single zone is wrong for four of the five, and Arizona skips DST.
  --
  -- It is safe now only because `shift_slot` resolves the shift's own zone, so
  -- `upper(v_slot)` is a real instant and both sides of this comparison are
  -- `timestamptz`. If that ever reverts to a naive type, this reverts with it.
  --
  -- Deliberately after the booking test above, like the other preconditions: a
  -- worker who lost the race on a shift that has since ended should still get
  -- the friendly `filled` answer rather than this.
  if upper(v_slot) <= now() then
    raise exception 'This shift has already ended';
  end if;

  -- Flexi is the W-2 employer of record, so booking a worker who is not
  -- legally onboarded is not allowed. Checked here, in the same locked
  -- transaction as the booking insert, because this is the only place a shift
  -- becomes committed work.
  --
  -- Last of the preconditions, and the order is the point. A worker who lost
  -- the race is told the shift is gone; a worker looking at a shift that has
  -- already ended is told that. Neither is sent off to fix a payroll setup
  -- that would not have won them the shift anyway. Only somebody who could
  -- otherwise book this shift is asked to finish onboarding.
  if (select payroll_status from public.worker_profiles where id = v_me) is distinct from 'ready' then
    return jsonb_build_object('status', 'payroll_not_ready');
  end if;

  -- Already booked elsewhere during this window? Compared as ranges, using the
  -- same `shift_slot` the constraint below hangs on, so the friendly check and
  -- the enforced one always agree. Not restricted to the same calendar date:
  -- an overnight shift starting on day N runs into day N+1. Because the ranges
  -- are absolute, this is also right for a worker holding shifts in two
  -- different zones — in either direction. Wall clocks that look disjoint can
  -- collide, and identical wall clocks two zones apart do not.
  select count(*) into v_overlaps
  from public.bookings b
  join public.shifts s on s.id = b.shift_id
  where b.worker_id = v_me
    and b.status = 'confirmed'
    and public.shift_slot(s.date, s.start_time, s.end_time, s.timezone) && v_slot;
  if v_overlaps > 0 then
    return jsonb_build_object('status', 'overlap');
  end if;

  -- The check above can still be stale if this worker is accepting another
  -- overlapping shift concurrently: that call locked a different shift row.
  -- `bookings_no_worker_overlap` is what actually decides it, and whichever
  -- insert lands second gets the same `overlap` answer as the sequential case.
  begin
    insert into public.bookings (shift_id, worker_id, business_id, offer_id, slot)
    values (v_offer.shift_id, v_me, v_shift.business_id, v_offer.id, v_slot)
    returning id into v_booking_id;
  exception when exclusion_violation then
    return jsonb_build_object('status', 'overlap');
  end;

  update public.offers
    set status = 'accepted', responded_at = now()
    where id = v_offer.id;

  -- Every other live offer for this shift loses.
  update public.offers
    set status = 'filled', responded_at = now()
    where shift_id = v_offer.shift_id and id <> v_offer.id and status = 'sent';

  -- The shift is taken. Both decks select on `status = 'open'`, so moving it
  -- off `open` here is what stops workers who were never offered it from
  -- swiping a shift that is already gone. `filled` rather than `closed`: the
  -- work is covered, not called off, and no-show and show-up-rate policy later
  -- depends on being able to tell those apart.
  update public.shifts set status = 'filled' where id = v_offer.shift_id;

  return jsonb_build_object('status', 'accepted', 'bookingId', v_booking_id);
end;
$$;

alter table public.offer_batches enable row level security;
alter table public.offers        enable row level security;
alter table public.bookings      enable row level security;
alter table public.push_tokens   enable row level security;

-- Everything below drops before creating, so this section can be applied on
-- its own to a project that already has the tables above it.

-- offer_batches: only the owning business reads/writes.
drop policy if exists "batches owner read"  on public.offer_batches;
create policy "batches owner read"  on public.offer_batches for select
  using (auth.uid() = business_id);

-- `s.status = 'open'` is the enforced half of the same precondition the two
-- backends check. Both of those run on the device, so RLS is what actually
-- stops a batch being sent for a closed or already-booked shift.
drop policy if exists "batches owner write" on public.offer_batches;
create policy "batches owner write" on public.offer_batches for insert
  with check (auth.uid() = business_id and exists (
    select 1 from public.shifts s
    where s.id = shift_id and s.business_id = auth.uid() and s.status = 'open'
  ));

-- offers: the offered worker reads their own; the owning business reads and
-- creates them. Status transitions happen only inside `accept_offer`.
drop policy if exists "offers worker read" on public.offers;
create policy "offers worker read" on public.offers for select
  using (auth.uid() = worker_id);

drop policy if exists "offers business read" on public.offers;
create policy "offers business read" on public.offers for select using (
  exists (select 1 from public.shifts s where s.id = shift_id and s.business_id = auth.uid())
);

drop policy if exists "offers business insert" on public.offers;
create policy "offers business insert" on public.offers for insert with check (
  exists (
    select 1 from public.shifts s
    where s.id = shift_id and s.business_id = auth.uid() and s.status = 'open'
  )
);

-- Declining is the one offer transition a client performs directly. Accepting
-- goes through `accept_offer`, which is `security definer` and so bypasses
-- these policies entirely; there is no equivalent for decline, so it needs a
-- policy of its own. Scoped to the worker's own live offers: `using` picks the
-- rows they may touch, `with check` stops the update leaving the row as
-- anything but `declined` — without it a worker could set their own offer to
-- `accepted` and skip the booking transaction.
drop policy if exists "offers worker decline" on public.offers;
create policy "offers worker decline" on public.offers for update
  using (auth.uid() = worker_id and status = 'sent')
  with check (auth.uid() = worker_id and status = 'declined');

-- bookings: visible to the two participants; only `accept_offer` writes them.
drop policy if exists "bookings participants" on public.bookings;
create policy "bookings participants" on public.bookings for select using (
  auth.uid() = worker_id or auth.uid() = business_id
);

-- push_tokens: you manage your own, and nobody else reads them.
--
-- A push token is a device address. Anyone holding one can send arbitrary
-- notifications to that phone, and it outlives the shift it was shared for by
-- as long as the app stays installed.
--
-- There used to be a second policy here, `push tokens readable by offerers`,
-- letting a business read the token of any worker it had ever offered a shift
-- to. It existed because `sendOfferPush` posts to Expo from the *employer's
-- device* — with no server, the sender had to read the recipients' tokens.
--
-- It is gone, and dropping it cost nothing, because the feature behind it has
-- never worked: `projectId()` reads `expoConfig.extra.eas.projectId`, there is
-- no `extra` block and no `eas.json`, so no token is ever registered and this
-- table is empty. It granted a real read over data that could not exist.
--
-- BIG-57 will send from a Supabase Edge Function using the service role, which
-- bypasses RLS — so the policy is not needed then either.
drop policy if exists "push tokens readable by offerers" on public.push_tokens;

drop policy if exists "push tokens self" on public.push_tokens;
create policy "push tokens self" on public.push_tokens for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Shift lifecycle, money, and per-vertical rate configuration.
--
-- MONEY RULE: every monetary column below is an integer count of cents, named
-- `*_cents`. Never numeric, never float — binary floating point cannot
-- represent a cent exactly, and rounding drift on a payroll ledger is not
-- recoverable. Hours and multipliers are numeric because they are not money.
--
-- There are no longer any exceptions. `shifts.pay_rate` and
-- `worker_profiles.desired_rate` were the last two `numeric` money columns and
-- BIG-88 converted them, so the rule above holds across the whole schema.
-- ---------------------------------------------------------------------------

-- Verticals carry the workers' comp class code, which is the largest input to
-- true cost per hour and differs enough between them to price separately.
-- Text slugs rather than uuids: they are a small fixed set, they are referenced
-- by name in the pricing model, and it makes the `shifts` default readable.
create table if not exists public.verticals (
  id              text primary key,
  name            text not null,
  comp_class_code text not null,
  comp_rate_pct   numeric(6, 3) not null,
  created_at      timestamptz not null default now()
);

insert into public.verticals (id, name, comp_class_code, comp_rate_pct) values
  ('hospitality', 'Hospitality & food service', '9079', 3.150),
  ('warehouse',   'Warehouse & light industrial', '8292', 7.420),
  ('retail',      'Retail & events', '8017', 2.480)
on conflict (id) do nothing;

create table if not exists public.pricing_tiers (
  id                  text primary key,
  name                text not null,
  monthly_price_cents integer not null,
  markup_multiplier   numeric(4, 3) not null,
  created_at          timestamptz not null default now()
);

insert into public.pricing_tiers (id, name, monthly_price_cents, markup_multiplier) values
  ('payg',    'Pay as you go',     0, 1.550),
  ('starter', 'Starter',       19900, 1.450),
  ('pro',     'Pro',           49900, 1.380)
on conflict (id) do nothing;

-- `not null default 'hospitality'` rather than a bare `not null`: the column is
-- required, but a default is what keeps `createShift` working unchanged in both
-- backends, which NG-1 requires. Picking the vertical is a later issue.
do $$ begin
  alter table public.shifts
    add column vertical_id text not null default 'hospitality'
    references public.verticals (id);
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.businesses
    add column pricing_tier_id text not null default 'payg'
    references public.pricing_tiers (id);
exception when duplicate_column then null; end $$;

-- `expired` joins the offer states, for the timed-exclusive offer mode.
do $$ begin
  alter table public.offers drop constraint offers_status_check;
exception when undefined_object then null; end $$;
alter table public.offers
  add constraint offers_status_check
  check (status in ('sent', 'accepted', 'declined', 'expired', 'filled'));

-- Bookings gain the outcomes a shift can actually end in. The old vocabulary
-- was `confirmed | cancelled`, which cannot express who cancelled — the
-- difference that the cancellation policy and any refund depend on.
-- Order matters: the rewrite has to happen with no check in force. The old
-- constraint does not permit `cancelled_by_employer`, so updating first would
-- violate it.
do $$ begin
  alter table public.bookings drop constraint bookings_status_check;
exception when undefined_object then null; end $$;

update public.bookings set status = 'cancelled_by_employer' where status = 'cancelled';

alter table public.bookings
  add constraint bookings_status_check
  check (status in (
    'confirmed', 'cancelled_by_employer', 'cancelled_by_worker', 'no_show', 'completed'
  ));

create table if not exists public.timesheets (
  id           uuid primary key default gen_random_uuid(),
  booking_id   uuid not null unique references public.bookings (id) on delete cascade,
  clock_in_at  timestamptz,
  clock_out_at timestamptz,
  approved_at  timestamptz,
  approved_by  uuid references public.profiles (id) on delete set null,
  status       text not null default 'open'
               check (status in ('open', 'submitted', 'approved', 'disputed')),
  created_at   timestamptz not null default now()
);

-- One money record per booking. `bill_rate_cents` is what the employer pays per
-- hour, `wage_rate_cents` what the worker earns; the gap is the markup that
-- `pricing_tiers` and `verticals` together determine.
create table if not exists public.shift_payments (
  id                       uuid primary key default gen_random_uuid(),
  booking_id               uuid not null unique references public.bookings (id) on delete cascade,
  shift_id                 uuid not null references public.shifts (id) on delete cascade,
  bill_rate_cents          integer not null,
  wage_rate_cents          integer not null,
  scheduled_hours          numeric(5, 2) not null,
  escrow_amount_cents      integer not null default 0,
  refunded_amount_cents    integer not null default 0,
  captured_at              timestamptz,
  released_at              timestamptz,
  stripe_payment_intent_id text,
  created_at               timestamptz not null default now()
);

create index if not exists timesheets_status_idx      on public.timesheets (status);
create index if not exists shift_payments_shift_idx   on public.shift_payments (shift_id);

alter table public.verticals      enable row level security;
alter table public.pricing_tiers  enable row level security;
alter table public.timesheets     enable row level security;
alter table public.shift_payments enable row level security;

-- Rate configuration is reference data: readable by anyone signed in, written
-- by nobody through the API.
drop policy if exists "verticals readable" on public.verticals;
create policy "verticals readable" on public.verticals for select
  using (auth.role() = 'authenticated');

drop policy if exists "pricing tiers readable" on public.pricing_tiers;
create policy "pricing tiers readable" on public.pricing_tiers for select
  using (auth.role() = 'authenticated');

-- ---------------------------------------------------------------------------
-- A policy that reads another table inherits that table's RLS
-- ---------------------------------------------------------------------------
--
-- A subquery inside a policy is evaluated as the calling user, so it only sees
-- rows that user's other policies already allow. A policy's real strictness
-- therefore depends on the policies of everything it references, which is not
-- visible from reading it on its own.
--
-- It matters for the two below, in opposite directions:
--
--   * `timesheets business read` reaches the shift through `bookings`, and
--     `bookings participants` denies a non-participant. So it is held up by two
--     independent things — that join, and its own ownership clause — and
--     removing either one alone still denies a rival business.
--   * `payments business read` joins straight to `shifts`, and `shifts
--     readable` is `auth.role() = 'authenticated'` — true for anyone signed in.
--     Its ownership clause is the only thing between another business and this
--     row's wage and bill rates.
--
-- So a new policy reaching through `shifts` gets no help from doing so, and one
-- reaching through a participant-scoped table does. `db/__tests__/rls.test.mjs`
-- covers both, and its comments record which mechanism is load-bearing.

-- timesheets: the booked worker sees their own; the owning business sees any
-- tied to its shifts. Writes arrive through functions in later issues.
drop policy if exists "timesheets worker read" on public.timesheets;
create policy "timesheets worker read" on public.timesheets for select using (
  exists (
    select 1 from public.bookings b
    where b.id = timesheets.booking_id and b.worker_id = auth.uid()
  )
);

drop policy if exists "timesheets business read" on public.timesheets;
create policy "timesheets business read" on public.timesheets for select using (
  exists (
    select 1 from public.bookings b
    join public.shifts s on s.id = b.shift_id
    where b.id = timesheets.booking_id and s.business_id = auth.uid()
  )
);

-- shift_payments: same two readers. Nothing client-side writes money rows.
drop policy if exists "payments worker read" on public.shift_payments;
create policy "payments worker read" on public.shift_payments for select using (
  exists (
    select 1 from public.bookings b
    where b.id = shift_payments.booking_id and b.worker_id = auth.uid()
  )
);

drop policy if exists "payments business read" on public.shift_payments;
create policy "payments business read" on public.shift_payments for select using (
  exists (
    select 1 from public.shifts s
    where s.id = shift_payments.shift_id and s.business_id = auth.uid()
  )
);

-- ---------------------------------------------------------------------------
-- Storage bucket for résumés — private, owner write, narrow read.
--
-- A résumé carries a legal name, employment history and usually a phone number.
-- This bucket used to be `public = true` with `select using (bucket_id =
-- 'resumes')` — a predicate true for every caller, signed in or not — so every
-- résumé was readable by anyone holding the URL, forever. The URLs were not
-- secret either: they were stored in `worker_profiles.resume_url`, which every
-- signed-in user can read.
--
-- Reading is now the same rule as seeing the profile itself (BIG-77): the
-- worker, or an employer with a live connection to them. The app mints
-- short-lived signed URLs instead of storing permanent ones.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('resumes', 'resumes', false)
on conflict (id) do update set public = false;

-- The first path segment is the owning worker's uid; `uploadResume` writes
-- `<uid>/<timestamp>-<name>`.
drop policy if exists "resumes public read" on storage.objects;
drop policy if exists "resumes readable by owner or connected employer" on storage.objects;
create policy "resumes readable by owner or connected employer" on storage.objects for select using (
  bucket_id = 'resumes'
  and (
    -- The worker's own file.
    (storage.foldername(name))[1] = auth.uid()::text
    -- Or an employer this worker is connected to, by the same test
    -- `getWorkerProfile` applies: interest in, an offer on, or a booking for
    -- one of the caller's own shifts.
    or exists (
      select 1
      from public.swipes sw
      join public.shifts s on s.id = sw.shift_id
      where sw.role = 'worker'
        and sw.direction <> 'pass'
        and sw.worker_id::text = (storage.foldername(name))[1]
        and s.business_id = auth.uid()
    )
    or exists (
      select 1
      from public.offers o
      join public.shifts s on s.id = o.shift_id
      where o.worker_id::text = (storage.foldername(name))[1]
        and s.business_id = auth.uid()
    )
    or exists (
      select 1
      from public.bookings b
      where b.worker_id::text = (storage.foldername(name))[1]
        and b.business_id = auth.uid()
    )
  )
);

drop policy if exists "resumes owner write" on storage.objects;
create policy "resumes owner write" on storage.objects for insert with check (
  bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text
);
drop policy if exists "resumes owner update" on storage.objects;
create policy "resumes owner update" on storage.objects for update using (
  bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text
);

-- Enable Realtime on messages (also add via Dashboard → Database → Replication).
-- Adding a table already in the publication is an error rather than a no-op,
-- so this asks first.
do $$ begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Account deletion (App Store Review Guideline 5.1.1(v))
--
-- Apple requires that any app with sign-up lets people delete their account
-- from inside the app. Flexi cannot simply delete the row: every table hangs
-- off `profiles` with `on delete cascade`, so deleting a worker would also
-- delete their bookings — the record of hours worked that Flexi, as W-2
-- employer of record, is required to keep. The privacy policy already says
-- payroll and tax records are retained after deletion.
--
-- So deletion is a request plus an immediate close: the account is marked
-- deactivated (the app refuses to sign it in), its push tokens are removed so
-- nothing more is sent to the device, and a request row is left for staff to
-- complete the identity removal once retention has been checked. Apple allows
-- this kind of process for regulated industries.
-- ---------------------------------------------------------------------------

alter table public.profiles add column if not exists deactivated_at timestamptz;

create table if not exists public.account_deletion_requests (
  user_id       uuid primary key references public.profiles (id) on delete cascade,
  requested_at  timestamptz not null default now(),
  completed_at  timestamptz
);

alter table public.account_deletion_requests enable row level security;

-- A user can see their own request. Nobody can write one directly: the only
-- way in is `request_account_deletion()`, so the close always happens with it.
drop policy if exists "deletion request self read" on public.account_deletion_requests;
create policy "deletion request self read" on public.account_deletion_requests
  for select using (user_id = auth.uid());

create or replace function public.request_account_deletion()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Not signed in';
  end if;

  insert into public.account_deletion_requests (user_id)
  values (v_me)
  on conflict (user_id) do nothing;

  update public.profiles
     set deactivated_at = coalesce(deactivated_at, now())
   where id = v_me;

  delete from public.push_tokens where user_id = v_me;
end;
$$;

-- `profiles self update` lets a user change any column of their own row, which
-- would let a closed account reopen itself with one API call. Closing is a
-- one-way door from the app's side.
create or replace function public.keep_closed_accounts_closed()
returns trigger
language plpgsql
as $$
begin
  if old.deactivated_at is not null and new.deactivated_at is distinct from old.deactivated_at then
    raise exception 'A closed account cannot be reopened.';
  end if;
  return new;
end;
$$;

drop trigger if exists keep_closed_accounts_closed on public.profiles;
create trigger keep_closed_accounts_closed
  before update on public.profiles
  for each row execute function public.keep_closed_accounts_closed();

-- ---------------------------------------------------------------------------
-- Flexi staff
--
-- The back office used to be gated by a passcode checked in the app. Real
-- access is a row here, written only with the service role or the SQL editor —
-- never through the API — and every staff permission below hangs off
-- `is_staff()`. Grant someone access:
--   insert into public.staff (user_id, name)
--   select id, 'Their Name' from auth.users where email = 'them@company.com';
-- ---------------------------------------------------------------------------

create table if not exists public.staff (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  name        text,
  created_at  timestamptz not null default now()
);

alter table public.staff enable row level security;

drop policy if exists "staff self read" on public.staff;
create policy "staff self read" on public.staff for select using (user_id = auth.uid());

-- `security definer` so a policy can ask without the caller needing to read
-- the staff table, and `stable` so Postgres evaluates it once per statement.
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.staff where user_id = auth.uid());
$$;

-- Staff read everything. One policy per table, each OR'd with that table's
-- existing policies, so nobody else's access changes.
do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'worker_profiles', 'businesses', 'shifts', 'swipes', 'matches',
    'messages', 'offer_batches', 'offers', 'bookings', 'timesheets',
    'shift_payments', 'account_deletion_requests'
  ] loop
    execute format('drop policy if exists "staff read" on public.%I', t);
    execute format('create policy "staff read" on public.%I for select using (public.is_staff())', t);
  end loop;
end $$;

-- Staff complete deletion requests once retention has been checked.
drop policy if exists "staff complete deletion" on public.account_deletion_requests;
create policy "staff complete deletion" on public.account_deletion_requests
  for update using (public.is_staff()) with check (public.is_staff());

-- ---------------------------------------------------------------------------
-- Payroll status is the payroll provider's word, never the worker's
--
-- `workers self write` lets a worker write every column of their own profile,
-- which included `payroll_status` — so anyone could set themselves `ready` and
-- be booked without ever onboarding as an employee. A trigger rather than a
-- column privilege because the same insert/update carries ordinary profile
-- fields the worker must keep writing.
--
-- Only the provider's webhook (service role) and Flexi staff change it.
-- ---------------------------------------------------------------------------

create or replace function public.guard_payroll_fields()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('authenticated', 'anon') and not public.is_staff() then
    if tg_op = 'INSERT' then
      new.payroll_status := 'not_started';
      new.payroll_employee_id := null;
    else
      new.payroll_status := old.payroll_status;
      new.payroll_employee_id := old.payroll_employee_id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_payroll_fields on public.worker_profiles;
create trigger guard_payroll_fields
  before insert or update on public.worker_profiles
  for each row execute function public.guard_payroll_fields();

-- Staff can set it while there is no provider webhook (BIG-41).
drop policy if exists "staff update workers" on public.worker_profiles;
create policy "staff update workers" on public.worker_profiles for update
  using (public.is_staff()) with check (public.is_staff());

-- ---------------------------------------------------------------------------
-- Worker profiles are visible to the people they are relevant to (BIG-91)
--
-- `workers readable` used to be `auth.role() = 'authenticated'`: every signed-
-- in account could list every worker's name, city, bio and résumé reference.
-- Now: the worker, Flexi staff, or an employer the worker is connected to —
-- interest in, an offer on, or a booking for one of the employer's shifts. The
-- same rule the résumé bucket already used.
-- ---------------------------------------------------------------------------

create or replace function public.connected_to_worker(p_worker uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1 from public.swipes sw join public.shifts s on s.id = sw.shift_id
       where sw.worker_id = p_worker and sw.role = 'worker' and sw.direction <> 'pass'
         and s.business_id = auth.uid()
    )
    or exists (
      select 1 from public.offers o join public.shifts s on s.id = o.shift_id
       where o.worker_id = p_worker and s.business_id = auth.uid()
    )
    or exists (
      select 1 from public.bookings b
       where b.worker_id = p_worker and b.business_id = auth.uid()
    );
$$;

drop policy if exists "workers readable" on public.worker_profiles;
create policy "workers readable" on public.worker_profiles for select using (
  auth.uid() = id or public.connected_to_worker(id)
);

-- An employer may only offer a shift to a worker connected to them. Before, the
-- insert policy checked the shift but not the worker, so any worker id could be
-- sent an offer.
drop policy if exists "offers business insert" on public.offers;
create policy "offers business insert" on public.offers for insert with check (
  exists (
    select 1 from public.shifts s
    where s.id = shift_id and s.business_id = auth.uid() and s.status = 'open'
  )
  and public.connected_to_worker(worker_id)
);

-- ---------------------------------------------------------------------------
-- Approving a timesheet
--
-- The app used to update `bookings.status` directly. No policy allows that, so
-- on a real database approval failed silently. It is a function because it
-- decides money: only the booking's employer, only after the shift has ended,
-- only once, and it records who approved it and when.
-- ---------------------------------------------------------------------------

create or replace function public.approve_timesheet(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
begin
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found or v_booking.business_id <> auth.uid() then
    raise exception 'Timesheet not found';
  end if;
  if v_booking.status = 'completed' then
    return;
  end if;
  if v_booking.status <> 'confirmed' then
    raise exception 'This booking was not worked';
  end if;
  if upper(v_booking.slot) > now() then
    raise exception 'This shift has not ended yet';
  end if;

  update public.bookings set status = 'completed' where id = p_booking_id;

  insert into public.timesheets (booking_id, status, approved_at, approved_by)
  values (p_booking_id, 'approved', now(), auth.uid())
  on conflict (booking_id) do update
    set status = 'approved', approved_at = now(), approved_by = auth.uid();
end;
$$;

-- ---------------------------------------------------------------------------
-- Training (BIG-93, BIG-94)
--
-- A module's sections and questions live with it as JSON: they are only ever
-- read and written whole. A module with no business is Flexi's own.
-- ---------------------------------------------------------------------------

create table if not exists public.training_modules (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid references public.businesses (id) on delete set null,
  issuer_name      text,
  name             text not null,
  kind             text not null,
  summary          text not null default '',
  minutes          integer not null check (minutes > 0),
  clearance_months integer check (clearance_months is null or clearance_months > 0),
  unlocks_roles    text[] not null default '{}',
  employer_count   integer not null default 1,
  pass_mark        integer not null default 1 check (pass_mark > 0),
  sections         jsonb not null default '[]'::jsonb,
  questions        jsonb not null default '[]'::jsonb,
  published        boolean not null default true,
  created_at       timestamptz not null default now()
);

create table if not exists public.credentials (
  id           uuid primary key default gen_random_uuid(),
  worker_id    uuid not null references public.worker_profiles (id) on delete cascade,
  module_id    uuid references public.training_modules (id) on delete set null,
  name         text not null,
  kind         text not null,
  issuer_name  text,
  earned_at    date not null default current_date,
  clears_until date,
  minutes      integer not null default 0,
  unique (worker_id, name)
);

alter table public.training_modules enable row level security;
alter table public.credentials      enable row level security;

drop policy if exists "modules readable" on public.training_modules;
create policy "modules readable" on public.training_modules for select using (
  (published and auth.role() = 'authenticated')
  or business_id = auth.uid()
  or public.is_staff()
);

drop policy if exists "modules staff or owner write" on public.training_modules;
create policy "modules staff or owner write" on public.training_modules for all
  using (public.is_staff() or business_id = auth.uid())
  with check (public.is_staff() or business_id = auth.uid());

-- A worker sees their own; staff see all; an employer sees credentials for
-- training it publishes (matched by name, so training taken elsewhere counts).
-- Scores are never stored, so there is nothing more to see.
drop policy if exists "credentials readable" on public.credentials;
create policy "credentials readable" on public.credentials for select using (
  worker_id = auth.uid()
  or public.is_staff()
  or exists (
    select 1 from public.training_modules m
     where m.business_id = auth.uid() and m.name = credentials.name
  )
);
-- No write policy: credentials are minted only by `complete_module`.

-- Grade a quiz attempt and, on a pass, mint or renew the badge.
--
-- Graded here, not on the phone, so a credential cannot be written without a
-- pass. The score is returned to the worker and stored nowhere. Paid minutes
-- are clamped to three times the module's length: they become wages, and an
-- app left open overnight must not.
create or replace function public.complete_module(
  p_module_id uuid,
  p_answers   integer[],
  p_minutes   integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me      uuid := auth.uid();
  v_module  public.training_modules%rowtype;
  v_correct integer := 0;
  v_i       integer;
  v_minutes integer;
  v_until   date;
begin
  if not exists (select 1 from public.worker_profiles where id = v_me) then
    raise exception 'Only workers take training';
  end if;
  select * into v_module from public.training_modules where id = p_module_id and published;
  if not found then
    raise exception 'That module no longer exists';
  end if;

  for v_i in 0 .. jsonb_array_length(v_module.questions) - 1 loop
    if p_answers[v_i + 1] is not distinct from (v_module.questions -> v_i ->> 'correctIndex')::int then
      v_correct := v_correct + 1;
    end if;
  end loop;

  if v_correct < least(v_module.pass_mark, greatest(jsonb_array_length(v_module.questions), 1)) then
    return jsonb_build_object('passed', false, 'correct', v_correct, 'passMark', v_module.pass_mark);
  end if;

  v_minutes := least(greatest(coalesce(p_minutes, 1), 1), v_module.minutes * 3);
  v_until := case when v_module.clearance_months is null then null
                  else (current_date + make_interval(months => v_module.clearance_months))::date end;

  insert into public.credentials (worker_id, module_id, name, kind, issuer_name, clears_until, minutes)
  values (v_me, v_module.id, v_module.name, v_module.kind, v_module.issuer_name, v_until, v_minutes)
  on conflict (worker_id, name) do update
    set clears_until = excluded.clears_until,
        minutes = public.credentials.minutes + excluded.minutes,
        module_id = excluded.module_id;

  return jsonb_build_object('passed', true, 'correct', v_correct, 'passMark', v_module.pass_mark);
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff access log (BIG-97)
--
-- Every time staff open someone's account. Written only by the `staff-act-as`
-- edge function (service role); ended by the staff member afterwards.
-- ---------------------------------------------------------------------------

create table if not exists public.staff_access_log (
  id          uuid primary key default gen_random_uuid(),
  staff_id    uuid not null references auth.users (id),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  user_label  text not null,
  role        text not null,
  reason      text not null check (length(trim(reason)) > 0),
  started_at  timestamptz not null default now(),
  ended_at    timestamptz
);

alter table public.staff_access_log enable row level security;

drop policy if exists "access log staff read" on public.staff_access_log;
create policy "access log staff read" on public.staff_access_log for select
  using (public.is_staff());

create or replace function public.end_staff_access(p_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.staff_access_log
     set ended_at = coalesce(ended_at, now())
   where id = p_id and staff_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- Every new auth user gets a profiles row, created by the database.
--
-- With email confirmation on, `signUp` returns no session, so the app cannot
-- insert the row itself — RLS has no `auth.uid()` to check it against. Role is
-- left null: the person picks worker or business during onboarding.
--
-- This replaces a July-era `handle_new_user` that wrote a `full_name` column
-- `profiles` no longer has, which made every sign-up fail with "Database error
-- saving new user".
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'auth')
     and exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'auth' and c.relname = 'users') then
    execute 'drop trigger if exists on_auth_user_created on auth.users';
    execute 'create trigger on_auth_user_created after insert on auth.users
             for each row execute function public.handle_new_user()';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Who may call what
--
-- Postgres grants EXECUTE on every new function to PUBLIC, which on Supabase
-- includes `anon` — anyone holding the app's public key, signed in or not. The
-- functions the app calls are for signed-in users only; the trigger functions
-- are for nobody to call directly.
-- ---------------------------------------------------------------------------

do $$
declare f text;
begin
  -- Called by the app, signed in.
  foreach f in array array[
    'public.accept_offer(uuid)', 'public.approve_timesheet(uuid)',
    'public.complete_module(uuid, integer[], integer)', 'public.request_account_deletion()',
    'public.end_staff_access(uuid)', 'public.is_staff()', 'public.connected_to_worker(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;

  -- Triggers only.
  foreach f in array array[
    'public.on_swipe()', 'public.shift_terms_locked()', 'public.handle_new_user()',
    'public.keep_closed_accounts_closed()', 'public.guard_payroll_fields()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

alter function public.shift_slot(date, text, text, text) set search_path = public;
alter function public.keep_closed_accounts_closed() set search_path = public;
alter function public.guard_payroll_fields() set search_path = public;

-- Leftovers from a July schema, unused and pointing at tables that no longer
-- exist — but still callable through the API, and `claim_shift` booked work
-- around every check in `accept_offer`.
drop function if exists public.apply_review();
drop function if exists public.claim_shift(uuid);
drop function if exists public.find_matching_workers(uuid);
drop function if exists public.is_business_member(uuid);

-- ---------------------------------------------------------------------------
-- A booking is a payroll record; nothing may delete it by cascade
--
-- Every reference into `bookings` used to be `on delete cascade`, so deleting a
-- worker's profile, a business, or a shift silently deleted the record of hours
-- worked — which Flexi, as W-2 employer, must keep. They now refuse instead:
-- removing someone who has worked a shift is a deliberate act staff take after
-- retention is checked, not a side effect.
-- ---------------------------------------------------------------------------

do $$
declare c record;
begin
  for c in
    select con.conname, att.attname, ref.relname as reftable
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_class ref on ref.oid = con.confrelid
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
     where rel.relname = 'bookings' and con.contype = 'f'
       and att.attname in ('worker_id', 'business_id', 'shift_id')
       and con.confdeltype = 'c'
  loop
    execute format('alter table public.bookings drop constraint %I', c.conname);
    execute format(
      'alter table public.bookings add constraint %I foreign key (%I) references public.%I (id) on delete restrict',
      c.conname, c.attname, c.reftable
    );
  end loop;
end $$;
