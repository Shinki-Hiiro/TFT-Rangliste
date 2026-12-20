create table if not exists public.players (
  id bigint generated always as identity primary key,
  riot_id text not null unique,
  name text not null,
  color text not null default '#b9ff65',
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
create index if not exists rank_history_player_date_idx on public.rank_history(player_id, recorded_at desc);
alter table public.players enable row level security;
alter table public.rank_history enable row level security;
