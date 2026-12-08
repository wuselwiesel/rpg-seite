-- Die Uhren laufen nur, während jemand in einer Szene ist: Eine offene Szene ruft alle 30 Sekunden tick_scene_clock auf.
-- Tempo als Faktor zur echten Zeit (Standard 2: 30 Minuten sind eine Spielstunde). Die alten Namen bleiben erlaubt,
-- damit die noch laufende ältere Seite nicht bricht; gelesen wird „schnell“ als 24, „normal“ und „langsam“ als 2.

alter table public.world_clocks drop constraint if exists world_clocks_speed_check;
alter table public.world_clocks add constraint world_clocks_speed_check
  check (speed in ('0.5', '1', '2', '3', '4', '6', '12', '24', 'langsam', 'normal', 'schnell'));
alter table public.world_clocks alter column speed set default '2';
-- Die Weltuhr darf über Mitternacht hinaus zählen; Tag und Uhrzeit rechnet die Seite daraus (lib/world-clock.ts)
alter table public.world_clocks drop constraint if exists world_clocks_minute_check;
alter table public.world_clocks add constraint world_clocks_minute_check check (minute >= 0);

alter table public.scene_clocks drop constraint if exists scene_clocks_speed_check;
alter table public.scene_clocks add constraint scene_clocks_speed_check
  check (speed in ('0.5', '1', '2', '3', '4', '6', '12', '24', 'langsam', 'normal', 'schnell'));
alter table public.scene_clocks alter column speed set default '2';

create or replace function public.clock_factor(p_speed text)
returns double precision
language sql
immutable
set search_path = public
as $$
  select case
    when p_speed = 'schnell' then 24
    when p_speed in ('0.5', '1', '2', '3', '4', '6', '12', '24') then p_speed::double precision
    else 2
  end;
$$;

-- Lebenszeichen aus einer offenen Szene. Wer die Szene sieht, darf es geben (auch ohne die Uhr stellen zu dürfen).
-- Gezählt wird höchstens 45 Sekunden seit dem letzten Lebenszeichen; mehrere Anwesende zählen nicht doppelt.
create or replace function public.tick_scene_clock(p_story_post_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_scene record;
  v_world public.world_clocks;
  v_now timestamptz := clock_timestamp();
  v_berlin timestamp := clock_timestamp() at time zone 'Europe/Berlin';
  v_start double precision;
begin
  select world_id, is_private, character_id into v_scene from public.story_posts where id = p_story_post_id;
  if not found
     or not (public.is_world_member(v_scene.world_id) or public.is_world_admin(v_scene.world_id))
     or (v_scene.is_private and not public.can_view_private_story_post(p_story_post_id, v_scene.character_id)) then
    return;
  end if;

  select * into v_world from public.world_clocks where world_id = v_scene.world_id;

  -- Beim ersten Besuch bekommt die Szene ihre eigene Uhr: Stand der Weltuhr, ungestellt die deutsche Zeit
  v_start := coalesce(
    v_world.minute + case when v_world.running then least(greatest(extract(epoch from v_now - v_world.anchor_at), 0), 45) / 60 * public.clock_factor(v_world.speed) else 0 end,
    extract(hour from v_berlin) * 60 + extract(minute from v_berlin) + extract(second from v_berlin) / 60
  );
  insert into public.scene_clocks as c (story_post_id, speed, running, minute, anchor_at)
  values (p_story_post_id, coalesce(v_world.speed, '2'), coalesce(v_world.running, true), mod(round(v_start::numeric, 4), 1440), v_now)
  on conflict (story_post_id) do update
    set speed = excluded.speed, running = excluded.running, minute = excluded.minute, anchor_at = excluded.anchor_at
    where c.minute is null;

  update public.scene_clocks
  set minute = mod(round((minute + least(extract(epoch from v_now - anchor_at), 45) / 60 * public.clock_factor(speed))::numeric, 4), 1440),
      anchor_at = v_now
  where story_post_id = p_story_post_id and running and minute is not null and anchor_at < v_now;

  update public.world_clocks
  set minute = minute + least(extract(epoch from v_now - anchor_at), 45) / 60 * public.clock_factor(speed),
      anchor_at = v_now
  where world_id = v_scene.world_id and running and minute is not null and anchor_at < v_now;
end;
$$;
revoke all on function public.tick_scene_clock(uuid) from public, anon;
grant execute on function public.tick_scene_clock(uuid) to authenticated;
