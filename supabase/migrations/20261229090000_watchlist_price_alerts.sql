-- The symbols a person watches, and price alerts on them.

-- One row per person: the symbols in their order. No row yet means the list was never saved,
-- so the app starts it from the symbols in their purchase plan; an empty list is a choice.
create table public.watchlists (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tickers text[] not null default '{}' check (cardinality(tickers) <= 60),
  updated_at timestamptz not null default now()
);

alter table public.watchlists enable row level security;
revoke all on table public.watchlists from anon, authenticated;
grant select, insert, update, delete on table public.watchlists to authenticated;

create policy watchlists_select_own on public.watchlists
for select to authenticated using ((select auth.uid()) = user_id);
create policy watchlists_insert_own on public.watchlists
for insert to authenticated with check ((select auth.uid()) = user_id);
create policy watchlists_update_own on public.watchlists
for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
create policy watchlists_delete_own on public.watchlists
for delete to authenticated using ((select auth.uid()) = user_id);

-- A price alert: fires once when its condition is met, then waits to be set again.
--   above / below:   threshold is a price per share
--   day_move:        threshold is a percent move, up or down, in one trading day
--   drop_from_high:  threshold is a percent fall from the highest price since it was set
-- The email is always the signed-in person's own, from their session, never from input.
create table public.price_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ticker text not null check (ticker ~ '^[A-Z0-9.^=-]{1,15}$'),
  kind text not null check (kind in ('above', 'below', 'day_move', 'drop_from_high')),
  threshold numeric(20, 4) not null check (threshold > 0 and threshold < 1e12),
  email text not null default (auth.jwt() ->> 'email')
    check (char_length(email) between 3 and 320),
  -- Highest price seen since the alert was set (drop_from_high only), kept by the server.
  peak numeric(20, 4),
  status text not null default 'active' check (status in ('active', 'triggered')),
  triggered_at timestamptz,
  triggered_price numeric(20, 4),
  -- When the person saw the fired alert in the app; unseen ones show as a badge.
  seen_at timestamptz,
  emailed_at timestamptz,
  email_error text check (email_error is null or char_length(email_error) <= 500),
  created_at timestamptz not null default now()
);

create index price_alerts_user_idx on public.price_alerts (user_id, created_at desc);
create index price_alerts_active_idx on public.price_alerts (ticker) where status = 'active';

alter table public.price_alerts enable row level security;
revoke all on table public.price_alerts from anon, authenticated;
grant select, delete on table public.price_alerts to authenticated;
-- People choose what to watch; email, peak and firing are kept by the server.
grant insert (user_id, ticker, kind, threshold) on table public.price_alerts to authenticated;
-- They may mark fired alerts as seen; setting an alert again goes through the server.
grant update (seen_at) on table public.price_alerts to authenticated;

create policy price_alerts_select_own on public.price_alerts
for select to authenticated using ((select auth.uid()) = user_id);
-- The API allows at most 50 active alerts per person.
create policy price_alerts_insert_own on public.price_alerts
for insert to authenticated with check ((select auth.uid()) = user_id);
create policy price_alerts_update_own on public.price_alerts
for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
create policy price_alerts_delete_own on public.price_alerts
for delete to authenticated using ((select auth.uid()) = user_id);
