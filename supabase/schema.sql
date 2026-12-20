create table if not exists public.players (
  id bigint generated always as identity primary key,
  riot_puuid text not null unique,
  riot_id text not null,
  color text not null default '#b9f36b',
  created_at timestamptz not null default now()
);

create table if not exists public.rank_history (
  id bigint generated always as identity primary key,
  player_id bigint not null references public.players(id) on delete cascade,
  tier text not null,
  division text not null default '',
  lp integer not null default 0 check (lp >= 0),
  recorded_at timestamptz not null default now()
);

create index if not exists rank_history_player_date_idx
  on public.rank_history(player_id, recorded_at desc);

alter table public.players enable row level security;
alter table public.rank_history enable row level security;

drop policy if exists "League members can read players" on public.players;
create policy "League members can read players" on public.players
  for select to authenticated using (true);

drop policy if exists "League members can read rank history" on public.rank_history;
create policy "League members can read rank history" on public.rank_history
  for select to authenticated using (true);

grant select, insert, update on table public.players to service_role;
grant select, insert on table public.rank_history to service_role;
grant usage, select on all sequences in schema public to service_role;

with ordered_snapshots as (
  select
    id,
    lag(tier) over player_order as previous_tier,
    lag(division) over player_order as previous_division,
    lag(lp) over player_order as previous_lp
  from public.rank_history
  window player_order as (partition by player_id order by recorded_at, id)
)
delete from public.rank_history as snapshot
using ordered_snapshots as ordered
where snapshot.id = ordered.id
  and snapshot.tier = ordered.previous_tier
  and snapshot.division = ordered.previous_division
  and snapshot.lp = ordered.previous_lp;
