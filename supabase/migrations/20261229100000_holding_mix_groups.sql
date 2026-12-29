-- The Investment mix group a person chose for a holding, e.g. AVUV as small-cap or TSM as
-- international. One row per person: {"TICKER": "group", ...}. A symbol not listed is grouped
-- automatically. The same choice applies in every portfolio of that person.
create table public.holding_mix_groups (
  user_id uuid primary key references auth.users(id) on delete cascade,
  groups jsonb not null default '{}'::jsonb check (jsonb_typeof(groups) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.holding_mix_groups enable row level security;
revoke all on table public.holding_mix_groups from anon, authenticated;
grant select, insert, update, delete on table public.holding_mix_groups to authenticated;

create policy holding_mix_groups_select_own on public.holding_mix_groups
for select to authenticated using ((select auth.uid()) = user_id);
create policy holding_mix_groups_insert_own on public.holding_mix_groups
for insert to authenticated with check ((select auth.uid()) = user_id);
create policy holding_mix_groups_update_own on public.holding_mix_groups
for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
create policy holding_mix_groups_delete_own on public.holding_mix_groups
for delete to authenticated using ((select auth.uid()) = user_id);
