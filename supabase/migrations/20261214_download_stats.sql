-- Download click statistics (atomic increments)
create table if not exists public.download_stats (
  key text primary key,
  count bigint not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.download_stats (key, count)
values ('total', 0), ('exe', 0), ('zip', 0)
on conflict (key) do nothing;

alter table public.download_stats enable row level security;

-- Public read (counters are non-sensitive)
drop policy if exists "download_stats_public_read" on public.download_stats;
create policy "download_stats_public_read"
on public.download_stats for select
to anon, authenticated
using (true);

-- Atomic increment RPC (safe for concurrent clicks)
create or replace function public.increment_download_stat(metric_key text)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  next_count bigint;
begin
  insert into public.download_stats (key, count, updated_at)
  values (metric_key, 1, now())
  on conflict (key) do update
    set count = public.download_stats.count + 1,
        updated_at = now()
  returning count into next_count;
  return next_count;
end;
$$;

grant execute on function public.increment_download_stat(text) to anon, authenticated;
grant select on public.download_stats to anon, authenticated;
