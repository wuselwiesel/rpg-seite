-- Zeit und Wetter je Szene. Wie bei der Spieluhr der Welt ist gespeichert, welche Spielzeit zu welchem echten Zeitpunkt galt.
-- Ohne eigene Zeit (minute leer) läuft die Szene mit der Spieluhr der Welt.
-- year/month/day werden nicht mehr benutzt: Der Tag steht nur noch an der Szene (story_posts.event_*).
-- Sehen darf es, wer die Szene sieht. Ändern dürfen es dieselben, die die Spieluhr der Welt stellen dürfen;
-- beim Erstellen setzt es außerdem, wer die Szene beginnt.
create table if not exists public.scene_clocks (
  story_post_id uuid primary key references public.story_posts (id) on delete cascade,
  speed text not null default 'normal' check (speed in ('langsam', 'normal', 'schnell')),
  running boolean not null default true,
  year integer check (year between -1000000 and 1000000),
  month smallint check (month between 1 and 99),
  day smallint check (day between 1 and 999),
  minute double precision check (minute >= 0 and minute < 1440),
  anchor_at timestamptz,
  weather text check (weather in ('klar', 'leicht', 'wolken', 'regen', 'gewitter', 'schnee', 'nebel', 'sturm')),
  temperature smallint check (temperature between -90 and 70),
  updated_at timestamptz not null default now(),
  constraint scene_clocks_date check ((year is null) = (month is null) and (year is null) = (day is null)),
  constraint scene_clocks_anchor check ((minute is null) = (anchor_at is null))
);
alter table public.scene_clocks enable row level security;
revoke all on public.scene_clocks from anon;
revoke delete, truncate on public.scene_clocks from authenticated;
grant select, insert, update on public.scene_clocks to authenticated;

-- Läuft mit den Rechten der fragenden Person: eine Szene, die man nicht sieht, lässt sich auch nicht stellen.
create or replace function public.can_set_scene_clock(p_story_post_id uuid)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (
    select 1 from public.story_posts s
    where s.id = p_story_post_id
      and (
        public.is_world_admin(s.world_id)
        or (public.is_world_member(s.world_id) and exists (select 1 from public.world_clocks w where w.world_id = s.world_id and w.open_to_all))
      )
  );
$$;
revoke all on function public.can_set_scene_clock(uuid) from public, anon;
grant execute on function public.can_set_scene_clock(uuid) to authenticated;

drop policy if exists "scene_clocks_select" on public.scene_clocks;
create policy "scene_clocks_select" on public.scene_clocks for select to authenticated
  using (exists (select 1 from public.story_posts s where s.id = story_post_id));

drop policy if exists "scene_clocks_insert" on public.scene_clocks;
create policy "scene_clocks_insert" on public.scene_clocks for insert to authenticated
  with check (
    public.can_set_scene_clock(story_post_id)
    or exists (
      select 1 from public.story_posts s
      join public.characters c on c.id = s.character_id
      where s.id = story_post_id and c.owner_id = auth.uid() and s.created_at > now() - interval '1 hour'
    )
  );

drop policy if exists "scene_clocks_update" on public.scene_clocks;
create policy "scene_clocks_update" on public.scene_clocks for update to authenticated
  using (public.can_set_scene_clock(story_post_id))
  with check (public.can_set_scene_clock(story_post_id));

create or replace function public.guard_scene_clock()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.story_post_id <> old.story_post_id then
    raise exception 'Die Szene lässt sich nicht ändern' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists scene_clocks_guard on public.scene_clocks;
create trigger scene_clocks_guard before update on public.scene_clocks for each row execute function public.guard_scene_clock();
