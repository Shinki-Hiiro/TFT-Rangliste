create table if not exists public.players (
  id bigint generated always as identity primary key,
  riot_puuid text not null unique,
  riot_id text not null,
  color text not null default '#b9f36b',
  created_at timestamptz not null default now()
);

create table if not exists public.league_roster (
  riot_id text primary key,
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
alter table public.league_roster enable row level security;

drop policy if exists "League members can read players" on public.players;
create policy "League members can read players" on public.players
  for select to authenticated using (true);

drop policy if exists "League members can read rank history" on public.rank_history;
create policy "League members can read rank history" on public.rank_history
  for select to authenticated using (true);

drop policy if exists "League members can read league roster" on public.league_roster;
create policy "League members can read league roster" on public.league_roster
  for select to authenticated using (true);

grant select, insert, update on table public.players to service_role;
grant select, insert on table public.rank_history to service_role;
grant select, insert, update, delete on table public.league_roster to service_role;
grant usage, select on all sequences in schema public to service_role;

create or replace function public.record_rank_snapshot_if_changed(
  p_player_id bigint,
  p_tier text,
  p_division text,
  p_lp integer,
  p_recorded_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  latest public.rank_history%rowtype;
begin
  perform 1 from public.players where id = p_player_id for update;
  if not found then
    raise exception 'Player % does not exist', p_player_id;
  end if;

  select * into latest
  from public.rank_history
  where player_id = p_player_id
  order by recorded_at desc, id desc
  limit 1;

  if found
    and latest.tier = p_tier
    and latest.division = p_division
    and latest.lp = p_lp
    and (latest.recorded_at at time zone 'UTC')::date = (p_recorded_at at time zone 'UTC')::date then
    return false;
  end if;

  insert into public.rank_history (player_id, tier, division, lp, recorded_at)
  values (p_player_id, p_tier, p_division, p_lp, p_recorded_at);
  return true;
end;
$$;

revoke all on function public.record_rank_snapshot_if_changed(bigint, text, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.record_rank_snapshot_if_changed(bigint, text, text, integer, timestamptz) to service_role;

with ordered_snapshots as (
  select
    id,
    (recorded_at at time zone 'UTC')::date as snapshot_day,
    lag(tier) over player_order as previous_tier,
    lag(division) over player_order as previous_division,
    lag(lp) over player_order as previous_lp,
    lag((recorded_at at time zone 'UTC')::date) over player_order as previous_day
  from public.rank_history
  window player_order as (partition by player_id order by recorded_at, id)
)
delete from public.rank_history as snapshot
using ordered_snapshots as ordered
where snapshot.id = ordered.id
  and ordered.snapshot_day = ordered.previous_day
  and snapshot.tier = ordered.previous_tier
  and snapshot.division = ordered.previous_division
  and snapshot.lp = ordered.previous_lp;
