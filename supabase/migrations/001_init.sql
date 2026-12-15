-- Futsal Tournament & TikTok LIVE 9:16 Overlay Schema
-- Run this migration in Supabase SQL Editor or via Supabase CLI

create extension if not exists "pgcrypto";

-- 1. Teams table
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short_name text not null,
  color text not null default '#ef4444',
  logo_url text,
  created_at timestamptz not null default now()
);

-- 2. Matches table (with bracket auto-progression links)
create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  round integer not null check (round >= 1),
  match_number integer not null check (match_number >= 1),
  label text not null default '',
  team_a_id uuid references public.teams(id) on delete set null,
  team_b_id uuid references public.teams(id) on delete set null,
  score_a integer not null default 0 check (score_a >= 0),
  score_b integer not null default 0 check (score_b >= 0),
  yellow_a integer not null default 0 check (yellow_a >= 0),
  yellow_b integer not null default 0 check (yellow_b >= 0),
  red_a integer not null default 0 check (red_a >= 0),
  red_b integer not null default 0 check (red_b >= 0),
  status text not null default 'pending' check (status in ('pending', 'live', 'finished')),
  winner_id uuid references public.teams(id) on delete set null,
  next_match_id uuid references public.matches(id) on delete set null,
  next_match_slot text check (next_match_slot in ('A', 'B')),
  timer_seconds integer not null default 0 check (timer_seconds >= 0),
  timer_running boolean not null default false,
  timer_updated_at timestamptz not null default now(),
  half integer not null default 1 check (half in (1, 2, 3)),
  created_at timestamptz not null default now()
);

create index if not exists idx_matches_round_number on public.matches (round, match_number);
create index if not exists idx_matches_next_match on public.matches (next_match_id);

-- 3. Single-row Live Overlay State table
create table if not exists public.live_overlay_state (
  id integer primary key default 1 check (id = 1),
  active_match_id uuid references public.matches(id) on delete set null,
  show_bracket boolean not null default false,
  last_event jsonb,
  updated_at timestamptz not null default now()
);

insert into public.live_overlay_state (id, show_bracket)
values (1, false)
on conflict (id) do nothing;

-- 4. Atomic helper to finish a match, advance winner to next_match_id/slot, and switch active_match_id
create or replace function public.finish_match_and_advance(
  p_match_id uuid,
  p_winner_id uuid
) returns uuid
language plpgsql
as $$
declare
  v_match public.matches%rowtype;
  v_next_active_id uuid;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'Match not found: %', p_match_id;
  end if;

  if p_winner_id is distinct from v_match.team_a_id and p_winner_id is distinct from v_match.team_b_id then
    raise exception 'Winner must be one of the match participants';
  end if;

  update public.matches
  set status = 'finished',
      winner_id = p_winner_id,
      timer_running = false,
      timer_updated_at = now()
  where id = p_match_id;

  -- Auto-advance winner into next bracket match slot
  if v_match.next_match_id is not null and v_match.next_match_slot is not null then
    if v_match.next_match_slot = 'A' then
      update public.matches set team_a_id = p_winner_id where id = v_match.next_match_id;
    elsif v_match.next_match_slot = 'B' then
      update public.matches set team_b_id = p_winner_id where id = v_match.next_match_id;
    end if;
  end if;

  -- Pick next playable match (earliest round/match_number not yet finished)
  select id into v_next_active_id
  from public.matches
  where status <> 'finished' and id <> p_match_id
  order by round asc, match_number asc
  limit 1;

  if v_next_active_id is not null then
    update public.matches
    set status = 'live'
    where id = v_next_active_id and status = 'pending';

    update public.live_overlay_state
    set active_match_id = v_next_active_id,
        last_event = jsonb_build_object(
          'type', 'match_switch',
          'matchId', v_next_active_id,
          'timestamp', extract(epoch from now()) * 1000
        ),
        updated_at = now()
    where id = 1;
  end if;

  return v_next_active_id;
end;
$$;

-- 5. Enable Supabase Realtime on all three tables
alter publication supabase_realtime add table public.teams;
alter publication supabase_realtime add table public.matches;
alter publication supabase_realtime add table public.live_overlay_state;

-- 6. Grants & RLS Policies
-- shortcut: permissive anon policies for local/studio operator use; add Supabase Auth before exposing publicly.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.teams, public.matches, public.live_overlay_state to anon, authenticated;
grant execute on function public.finish_match_and_advance(uuid, uuid) to anon, authenticated;

alter table public.teams enable row level security;
alter table public.matches enable row level security;
alter table public.live_overlay_state enable row level security;

create policy "Allow all on teams" on public.teams for all using (true) with check (true);
create policy "Allow all on matches" on public.matches for all using (true) with check (true);
create policy "Allow all on live_overlay_state" on public.live_overlay_state for all using (true) with check (true);

