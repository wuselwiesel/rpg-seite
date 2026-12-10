-- Kampf, Erholen (Bloodlines): Ein verletzter Charakter erholt sich für ein paar geschriebene Nachrichten in der Szene, danach würfelt
-- die Datenbank auf Konstitution (combat_finish_rests, ausgelöst nach jedem Beitrag). Wird er währenddessen angegriffen, trifft der
-- Angriff ohne Abwehr (combat_force_hit erlaubt das sofort) und die Erholung bricht ab. Regeln: src/lib/combat.ts.

alter table public.story_entries drop constraint if exists story_entries_combat_kind_check;
alter table public.story_entries add constraint story_entries_combat_kind_check check (combat_kind is null or combat_kind in ('attack', 'defense', 'retreat', 'hit', 'rest', 'recover'));

create table if not exists public.combat_rests (
  id uuid primary key default gen_random_uuid(),
  story_post_id uuid not null references public.story_posts (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  -- so viele geschriebene Nachrichten, danach der Erholungswurf gegen target (Konstitution mit allem eingerechnet)
  needed integer not null check (needed between 1 and 10),
  target integer not null check (target between 1 and 19),
  status text not null default 'open' check (status in ('open', 'done', 'broken')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index if not exists combat_rests_one_open on public.combat_rests (character_id) where status = 'open';
create index if not exists combat_rests_scene_idx on public.combat_rests (story_post_id, status);

alter table public.combat_rests enable row level security;
revoke all on public.combat_rests from anon;
grant select, insert on public.combat_rests to authenticated;

drop policy if exists "combat_rests_select_member" on public.combat_rests;
create policy "combat_rests_select_member" on public.combat_rests for select to authenticated
  using (exists (select 1 from public.story_posts s where s.id = combat_rests.story_post_id and public.is_world_member(s.world_id)));

drop policy if exists "combat_rests_insert_own" on public.combat_rests;
create policy "combat_rests_insert_own" on public.combat_rests for insert to authenticated
  with check (status = 'open' and exists (select 1 from public.characters c join public.story_posts s on s.id = combat_rests.story_post_id
    where c.id = combat_rests.character_id and c.world_id = s.world_id and c.owner_id = (select auth.uid()) and public.is_world_member(s.world_id)));

-- Fällige Erholungen der Szene auswürfeln. Rückgabe: wie viele entschieden wurden.
create or replace function public.combat_finish_rests(p_story uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.combat_rests;
  steps text[] := array['leicht', 'mittel', 'stark', 'sehr_stark'];
  written integer;
  roll integer;
  ok boolean;
  cur text;
  idx integer;
  outcome text;
  done integer := 0;
begin
  if not exists (select 1 from public.story_posts s where s.id = p_story and public.is_world_member(s.world_id)) then return 0; end if;
  for r in select * from public.combat_rests where story_post_id = p_story and status = 'open' for update skip locked loop
    select count(*) into written from public.story_entries e
      where e.story_post_id = p_story and e.created_at > r.created_at and e.roll_label is null and e.combat_kind is null and coalesce(e.kind, '') <> 'chapter';
    continue when written < r.needed;
    roll := 1 + floor(random() * 20)::integer;
    ok := roll = 1 or (roll <> 20 and roll <= r.target);
    select level into cur from public.character_conditions where character_id = r.character_id and condition_id = 'verletzt';
    idx := coalesce(array_position(steps, cur), 0);
    if ok or idx <= 1 then
      delete from public.character_conditions where character_id = r.character_id and condition_id = 'verletzt';
      outcome := case when ok then 'erholt, nicht mehr verletzt' else 'erholt sich etwas, nicht mehr verletzt' end;
    else
      update public.character_conditions set level = steps[idx - 1] where character_id = r.character_id and condition_id = 'verletzt';
      outcome := 'erholt sich etwas, Verletzt ' || (array['leicht', 'mittel', 'stark', 'sehr stark'])[idx - 1];
    end if;
    delete from public.character_conditions where character_id = r.character_id and condition_id = 'kampfunfaehig';
    update public.combat_rests set status = 'done', resolved_at = now() where id = r.id;
    insert into public.story_entries (story_post_id, character_id, content, roll_label, roll_stat_name, roll_value, roll_die, roll_result, roll_success, roll_condition, combat_kind)
    values (p_story, r.character_id, 'würfelt auf „Erholung“: ' || roll || '/' || r.target || ' (W20) – ' || case when ok then 'Erfolg' else 'Misserfolg' end || ', ' || outcome,
      'Erholung', 'Konstitution', r.target, 20, roll, ok, outcome, 'recover');
    done := done + 1;
  end loop;
  return done;
end;
$$;
revoke all on function public.combat_finish_rests(uuid) from public, anon;
grant execute on function public.combat_finish_rests(uuid) to authenticated;

-- Treffen lassen: wie bisher nach 12 Stunden oder 3 Beiträgen, oder sofort, wenn sich das Ziel in der Szene gerade erholt (die Erholung bricht dann ab)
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
  update public.combat_attacks set status = 'hit', resolved_at = now() where entry_id = p_entry;
  return case when idx > 4 then 'kampfunfaehig' else steps[idx] end;
end;
$$;
revoke all on function public.combat_force_hit(uuid) from public, anon;
grant execute on function public.combat_force_hit(uuid) to authenticated;
