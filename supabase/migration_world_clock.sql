-- Spieluhr je Welt. Gespeichert ist, welche Spielzeit zu welchem echten Zeitpunkt galt, dazu Tempo und ob sie läuft.
-- Sehen dürfen sie alle Mitglieder. Stellen dürfen sie Besitzer:in und Admins, mit „open_to_all“ alle Mitglieder.
create table if not exists public.world_clocks (
  world_id uuid primary key references public.worlds (id) on delete cascade,
  open_to_all boolean not null default false,
  speed text not null default 'normal' check (speed in ('langsam', 'normal', 'schnell')),
  running boolean not null default true,
  year integer check (year between -1000000 and 1000000),
  month smallint check (month between 1 and 99),
  day smallint check (day between 1 and 999),
  minute double precision check (minute >= 0 and minute < 1440),
  anchor_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint world_clocks_date check ((year is null) = (month is null) and (year is null) = (day is null)),
  constraint world_clocks_anchor check ((minute is null) = (anchor_at is null))
);
alter table public.world_clocks enable row level security;
revoke all on public.world_clocks from anon;
revoke delete, truncate on public.world_clocks from authenticated;
grant select, insert, update on public.world_clocks to authenticated;

drop policy if exists "world_clocks_select_member" on public.world_clocks;
create policy "world_clocks_select_member" on public.world_clocks for select to authenticated
  using (public.is_world_member(world_id) or public.is_world_admin(world_id));

drop policy if exists "world_clocks_insert_admin" on public.world_clocks;
create policy "world_clocks_insert_admin" on public.world_clocks for insert to authenticated
  with check (public.is_world_admin(world_id));

drop policy if exists "world_clocks_update" on public.world_clocks;
create policy "world_clocks_update" on public.world_clocks for update to authenticated
  using (public.is_world_admin(world_id) or (open_to_all and public.is_world_member(world_id)))
  with check (public.is_world_admin(world_id) or (open_to_all and public.is_world_member(world_id)));

-- Wer die Uhr stellen darf, entscheiden nur Besitzer:in und Admins; die Zeile bleibt bei ihrer Welt.
create or replace function public.guard_world_clock()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.world_id <> old.world_id then
    raise exception 'Die Welt einer Uhr lässt sich nicht ändern' using errcode = '42501';
  end if;
  if auth.uid() is not null and new.open_to_all <> old.open_to_all and not public.is_world_admin(old.world_id) then
    raise exception 'Das dürfen nur Besitzer:in und Admins' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists world_clocks_guard on public.world_clocks;
create trigger world_clocks_guard before update on public.world_clocks for each row execute function public.guard_world_clock();
