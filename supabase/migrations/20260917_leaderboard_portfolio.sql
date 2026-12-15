-- Yunix lightweight leaderboard + optional portfolio sharing
-- Stores ONLY aggregates / compact snapshots (no raw trade logs, no full notes, no candles)
-- NOTE: "portfolio_snapshots" already exists in this project for MT5/account snapshots, so we use "shared_portfolio_snapshots".

create extension if not exists pgcrypto;

-- 1) Leaderboard aggregate rows (one row per user + account + timeframe bucket)
create table if not exists public.leaderboard_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id text not null,
  account_label text not null default 'Account',
  display_name text not null default 'Trader',
  market text not null default 'cfds' check (market in ('cfds','futures','perpetuals','all')),
  account_size numeric not null default 0,
  timeframe_bucket text not null default 'all' check (timeframe_bucket in ('today','week','month','all')),
  pnl numeric not null default 0,
  win_rate numeric not null default 0,
  profit_factor numeric,
  win_streak integer not null default 0,
  trades_count integer not null default 0,
  is_public boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint leaderboard_entries_user_account_bucket_unique unique (user_id, account_id, timeframe_bucket)
);

create index if not exists leaderboard_entries_bucket_market_size_pnl_idx
  on public.leaderboard_entries (timeframe_bucket, market, account_size, pnl desc);
create index if not exists leaderboard_entries_user_idx
  on public.leaderboard_entries (user_id);

alter table public.leaderboard_entries enable row level security;

drop policy if exists "leaderboard_entries_select_all" on public.leaderboard_entries;
create policy "leaderboard_entries_select_all"
  on public.leaderboard_entries
  for select
  using (true); -- leaderboard stats are readable; raw trades remain local

drop policy if exists "leaderboard_entries_insert_own" on public.leaderboard_entries;
create policy "leaderboard_entries_insert_own"
  on public.leaderboard_entries
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "leaderboard_entries_update_own" on public.leaderboard_entries;
create policy "leaderboard_entries_update_own"
  on public.leaderboard_entries
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "leaderboard_entries_delete_own" on public.leaderboard_entries;
create policy "leaderboard_entries_delete_own"
  on public.leaderboard_entries
  for delete
  using (auth.uid() = user_id);

-- 2) Compact public portfolio snapshot (opt-in). NO raw trades/notes/candles.
create table if not exists public.shared_portfolio_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Trader',
  badge text,
  market text not null default 'cfds',
  account_tier text,
  win_rate numeric not null default 0,
  profit_factor numeric,
  top_symbols text[] not null default '{}'::text[],
  equity_series jsonb not null default '[]'::jsonb, -- downsampled: max ~20 points [{t,v}]
  pnl numeric not null default 0,
  trades_count integer not null default 0,
  win_streak integer not null default 0,
  is_public boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint shared_portfolio_snapshots_equity_series_is_array check (jsonb_typeof(equity_series) = 'array')
);

create index if not exists shared_portfolio_snapshots_public_idx
  on public.shared_portfolio_snapshots (is_public, updated_at desc);

alter table public.shared_portfolio_snapshots enable row level security;

drop policy if exists "shared_portfolio_snapshots_select_public_or_own" on public.shared_portfolio_snapshots;
create policy "shared_portfolio_snapshots_select_public_or_own"
  on public.shared_portfolio_snapshots
  for select
  using (is_public = true or auth.uid() = user_id);

drop policy if exists "shared_portfolio_snapshots_insert_own" on public.shared_portfolio_snapshots;
create policy "shared_portfolio_snapshots_insert_own"
  on public.shared_portfolio_snapshots
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "shared_portfolio_snapshots_update_own" on public.shared_portfolio_snapshots;
create policy "shared_portfolio_snapshots_update_own"
  on public.shared_portfolio_snapshots
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "shared_portfolio_snapshots_delete_own" on public.shared_portfolio_snapshots;
create policy "shared_portfolio_snapshots_delete_own"
  on public.shared_portfolio_snapshots
  for delete
  using (auth.uid() = user_id);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_leaderboard_entries_updated_at on public.leaderboard_entries;
create trigger set_leaderboard_entries_updated_at
before update on public.leaderboard_entries
for each row execute function public.set_updated_at();

drop trigger if exists set_shared_portfolio_snapshots_updated_at on public.shared_portfolio_snapshots;
create trigger set_shared_portfolio_snapshots_updated_at
before update on public.shared_portfolio_snapshots
for each row execute function public.set_updated_at();
