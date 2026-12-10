-- Kampf, Besonderheiten der Wesen (Bloodlines, docs/vorschlag-bloodlines.md 4.4). Regeln: src/lib/combat.ts.
-- Nach jedem Treffer rechnet combat_after_hit die Folgen aus, die andere Charaktere betreffen (Trinken, Hybridgift, geteilter Schmerz,
-- Blut von Halbsterblichen). Der Meister eines Gebundenen aktiviert die Rune mit combat_activate_rune. Drohungen des Blutadels (Jagdgesicht)
-- stehen in combat_threats, bis der Bedrohte wieder einen Beitrag schreibt.

alter table public.story_entries drop constraint if exists story_entries_combat_kind_check;
alter table public.story_entries add constraint story_entries_combat_kind_check check (combat_kind is null or combat_kind in ('attack', 'defense', 'retreat', 'hit', 'rest', 'recover', 'rune'));

-- stat: das Kampftalent (talent ist der Text des Wurfs); dealt: angekommene Stufen; effects_done: Folgen schon ausgerechnet
alter table public.combat_attacks add column if not exists stat text;
alter table public.combat_attacks add column if not exists dealt integer check (dealt is null or dealt between 0 and 4);
alter table public.combat_attacks add column if not exists effects_done boolean not null default false;

create table if not exists public.combat_threats (
  id uuid primary key default gen_random_uuid(),
  story_post_id uuid not null references public.story_posts (id) on delete cascade,
  -- source: der Blutadelige; target: wer ihn nun schwerer angreift
  source_id uuid not null references public.characters (id) on delete cascade,
  target_id uuid not null references public.characters (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists combat_threats_scene_idx on public.combat_threats (story_post_id, target_id);

alter table public.combat_threats enable row level security;
revoke all on public.combat_threats from anon;
grant select, insert, delete on public.combat_threats to authenticated;

drop policy if exists "combat_threats_select_member" on public.combat_threats;
create policy "combat_threats_select_member" on public.combat_threats for select to authenticated
  using (exists (select 1 from public.story_posts s where s.id = combat_threats.story_post_id and public.is_world_member(s.world_id)));

drop policy if exists "combat_threats_insert_source" on public.combat_threats;
create policy "combat_threats_insert_source" on public.combat_threats for insert to authenticated
  with check (exists (select 1 from public.characters c join public.story_posts s on s.id = combat_threats.story_post_id
    where c.id = combat_threats.source_id and c.world_id = s.world_id and c.owner_id = (select auth.uid()) and public.is_world_member(s.world_id)));

drop policy if exists "combat_threats_delete_involved" on public.combat_threats;
create policy "combat_threats_delete_involved" on public.combat_threats for delete to authenticated
  using (exists (select 1 from public.characters c where c.id in (combat_threats.source_id, combat_threats.target_id) and c.owner_id = (select auth.uid())));

-- Folgen eines Treffers für andere Charaktere. Einmal je Angriff; Rückgabe: Text für den Eintrag (null = nichts weiter).
create or replace function public.combat_after_hit(p_entry uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.combat_attacks;
  steps text[] := array['leicht', 'mittel', 'stark', 'sehr_stark'];
  shown text[] := array['leicht', 'mittel', 'stark', 'sehr stark'];
  vampires text[] := array['blungeb', 'blgeb', 'bladel', 'vampir'];
  arace text;
  trace text;
  cur text;
  idx integer;
  n integer;
  notes text[] := '{}';
  names text;
begin
  select * into a from public.combat_attacks where entry_id = p_entry for update;
  if not found or a.status <> 'hit' or a.effects_done then return null; end if;
  if not exists (select 1 from public.characters c join public.story_posts s on s.id = a.story_post_id
      where c.id in (a.attacker_id, a.target_id) and (c.owner_id = auth.uid() or public.is_world_admin(s.world_id))) then
    raise exception 'Nur Beteiligte.';
  end if;
  update public.combat_attacks set effects_done = true where entry_id = p_entry;
  select data->>'race' into arace from public.character_sheets where character_id = a.attacker_id;
  select data->>'race' into trace from public.character_sheets where character_id = a.target_id;

  -- Trinken: Biss eines Vampirs oder Hybriden heilt eine Stufe „Verletzt“ (Halbsterbliche zwei) und senkt den Blutdurst um eine
  if a.stat = 'Biss' and arace = any (vampires || array['blhybrid', 'hybrid']) then
    n := case when trace = 'blhalb' then 2 else 1 end;
    select level into cur from public.character_conditions where character_id = a.attacker_id and condition_id = 'verletzt';
    idx := coalesce(array_position(steps, cur), 0);
    if idx > 0 and idx <= n then
      delete from public.character_conditions where character_id = a.attacker_id and condition_id = 'verletzt';
    elsif idx > n then
      update public.character_conditions set level = steps[idx - n] where character_id = a.attacker_id and condition_id = 'verletzt';
    end if;
    cur := null;
    select level into cur from public.character_conditions where character_id = a.attacker_id and condition_id = 'blutdurst';
    idx := coalesce(array_position(steps, cur), 0);
    if idx = 1 then
      delete from public.character_conditions where character_id = a.attacker_id and condition_id = 'blutdurst';
    elsif idx > 1 then
      update public.character_conditions set level = steps[idx - 1] where character_id = a.attacker_id and condition_id = 'blutdurst';
    end if;
    notes := notes || ('trinkt: ' || case when n = 2 then 'zwei Stufen' else 'eine Stufe' end || ' Verletzt weniger, Blutdurst schwächer');
  end if;

  -- Hybridbiss vergiftet Vampire (Stufe nach Treffer, nie schwächer als vorher)
  if a.stat = 'Biss' and arace in ('blhybrid', 'hybrid') and trace = any (vampires) then
    n := greatest(1, least(coalesce(a.dealt, a.stages), 4));
    cur := null;
    select level into cur from public.character_conditions where character_id = a.target_id and condition_id = 'vergiftet';
    n := greatest(n, coalesce(array_position(steps, cur), 0));
    insert into public.character_conditions (character_id, condition_id, level) values (a.target_id, 'vergiftet', steps[n])
      on conflict (character_id, condition_id) do update set level = excluded.level;
    notes := notes || ('Hybridgift: Vergiftet ' || shown[n]);
  end if;

  -- Geteilter Schmerz: ist der Meister ab „Stark“ verletzt, spüren es seine Gebundenen (Verletzt leicht, wenn sie noch unverletzt sind)
  cur := null;
  select level into cur from public.character_conditions where character_id = a.target_id and condition_id = 'verletzt';
  if coalesce(array_position(steps, cur), 0) >= 3 then
    with bound as (
      select c.id, c.name from public.character_sheets cs join public.characters c on c.id = cs.character_id
      where cs.data->>'race' = 'blgeb' and cs.data->>'natureMaster' = a.target_id::text and c.deleted_at is null
        and not exists (select 1 from public.character_conditions x where x.character_id = c.id and x.condition_id = 'verletzt')
    ), added as (
      insert into public.character_conditions (character_id, condition_id, level) select id, 'verletzt', 'leicht' from bound
        on conflict (character_id, condition_id) do nothing returning character_id
    )
    select string_agg(b.name, ', ') into names from bound b where b.id in (select character_id from added);
    if names is not null then notes := notes || ('geteilter Schmerz: ' || names || ' Verletzt leicht'); end if;
  end if;

  -- Blut von Halbsterblichen weckt Gier: Vampire und Hybride in der Szene bekommen Blutdurst leicht (wenn sie noch keinen haben)
  if trace = 'blhalb' then
    names := null;
    with present as (
      select distinct c.id, c.name from public.story_entries e join public.characters c on c.id = e.character_id
        join public.character_sheets cs on cs.character_id = c.id
      where e.story_post_id = a.story_post_id and c.deleted_at is null and c.id <> a.target_id
        and cs.data->>'race' = any (vampires || array['blhybrid', 'hybrid'])
        and not exists (select 1 from public.character_conditions x where x.character_id = c.id and x.condition_id = 'blutdurst')
    ), added as (
      insert into public.character_conditions (character_id, condition_id, level) select id, 'blutdurst', 'leicht' from present
        on conflict (character_id, condition_id) do nothing returning character_id
    )
    select string_agg(p.name, ', ') into names from present p where p.id in (select character_id from added);
    if names is not null then notes := notes || ('das Blut weckt Gier: ' || names || ' Blutdurst leicht'); end if;
  end if;

  return nullif(array_to_string(notes, '; '), '');
end;
$$;
revoke all on function public.combat_after_hit(uuid) from public, anon;
grant execute on function public.combat_after_hit(uuid) to authenticated;

-- Rune: der Meister (Besitzer des Meister-Charakters oder Spielleitung) gibt seinem Gebundenen den Zustand „Rune“.
-- Rückgabe: Kennung des Meisters (für den Eintrag in der Szene).
create or replace function public.combat_activate_rune(p_story uuid, p_bound uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  master uuid;
begin
  select (cs.data->>'natureMaster')::uuid into master from public.character_sheets cs join public.characters c on c.id = cs.character_id
    join public.story_posts s on s.id = p_story
    where cs.character_id = p_bound and cs.data->>'race' = 'blgeb' and c.world_id = s.world_id and c.deleted_at is null
      and coalesce(cs.data->>'natureMaster', '') ~ '^[0-9a-fA-F-]{36}$';
  if master is null then raise exception 'Dieser Charakter ist kein Gebundener mit Meister.'; end if;
  if not exists (select 1 from public.characters c join public.story_posts s on s.id = p_story
      where c.id = master and c.deleted_at is null and (c.owner_id = auth.uid() or public.is_world_admin(s.world_id))) then
    raise exception 'Nur der Meister kann die Rune aktivieren.';
  end if;
  insert into public.character_conditions (character_id, condition_id, level) values (p_bound, 'rune', 'leicht')
    on conflict (character_id, condition_id) do nothing;
  return master;
end;
$$;
revoke all on function public.combat_activate_rune(uuid, uuid) from public, anon;
grant execute on function public.combat_activate_rune(uuid, uuid) to authenticated;

-- Treffen lassen wie bisher, merkt sich aber die angekommenen Stufen (für combat_after_hit)
create or replace function public.combat_force_hit(p_entry uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.combat_attacks;
  steps text[] := array['leicht', 'mittel', 'stark', 'sehr_stark'];
  cur text;
  idx integer;
  later integer;
  resting boolean;
begin
  select * into a from public.combat_attacks where entry_id = p_entry for update;
  if not found or a.status <> 'open' then return null; end if;
  if not exists (select 1 from public.characters c join public.story_posts s on s.id = a.story_post_id
      where c.id = a.attacker_id and (c.owner_id = auth.uid() or public.is_world_admin(s.world_id))) then
    raise exception 'Nur wer angreift, darf den Angriff treffen lassen.';
  end if;
  resting := exists (select 1 from public.combat_rests r where r.character_id = a.target_id and r.story_post_id = a.story_post_id and r.status = 'open');
  select count(*) into later from public.story_entries e
    where e.story_post_id = a.story_post_id and e.created_at > a.created_at and e.roll_label is null and e.combat_kind is null and coalesce(e.kind, '') <> 'chapter';
  if not resting and a.created_at > now() - interval '12 hours' and later < 3 then
    raise exception 'Noch zu früh: erst nach 12 Stunden oder 3 Beiträgen.';
  end if;
  if resting then
    update public.combat_rests set status = 'broken', resolved_at = now() where character_id = a.target_id and status = 'open';
  end if;
  select level into cur from public.character_conditions where character_id = a.target_id and condition_id = 'verletzt';
  idx := coalesce(array_position(steps, cur), 0) + a.stages;
  insert into public.character_conditions (character_id, condition_id, level) values (a.target_id, 'verletzt', steps[least(idx, 4)])
    on conflict (character_id, condition_id) do update set level = excluded.level;
  if idx > 4 then
    insert into public.character_conditions (character_id, condition_id, level) values (a.target_id, 'kampfunfaehig', 'leicht')
      on conflict (character_id, condition_id) do nothing;
  end if;
  update public.combat_attacks set status = 'hit', dealt = a.stages, resolved_at = now() where entry_id = p_entry;
  return case when idx > 4 then 'kampfunfaehig' else steps[idx] end;
end;
$$;
revoke all on function public.combat_force_hit(uuid) from public, anon;
grant execute on function public.combat_force_hit(uuid) to authenticated;
