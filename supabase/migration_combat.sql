-- Kampf (Bloodlines): Angriffe mit einem Kampftalent gegen einen Charakter und ihr Stand (offen, abgewehrt, getroffen, beendet).
-- Den Schaden trägt das Ziel beim Abwehren selbst ein (eigene Zustände). Antwortet es nicht, kann der Angreifer nach einer Weile
-- „treffen lassen“ (combat_force_hit, rechnet „Verletzt“ beim Ziel hoch). Regeln: src/lib/combat.ts.

alter table public.story_entries add column if not exists combat_kind text;
alter table public.story_entries drop constraint if exists story_entries_combat_kind_check;
alter table public.story_entries add constraint story_entries_combat_kind_check check (combat_kind is null or combat_kind in ('attack', 'defense', 'retreat', 'hit'));

create table if not exists public.combat_attacks (
  entry_id uuid primary key references public.story_entries (id) on delete cascade,
  story_post_id uuid not null references public.story_posts (id) on delete cascade,
  attacker_id uuid not null references public.characters (id) on delete cascade,
  target_id uuid not null references public.characters (id) on delete cascade,
  talent text not null check (char_length(talent) between 1 and 30),
  margin integer not null check (margin between 0 and 40),
  stages integer not null check (stages between 1 and 4),
  status text not null default 'open' check (status in ('open', 'blocked', 'hit', 'void')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists combat_attacks_scene_idx on public.combat_attacks (story_post_id, created_at);
create index if not exists combat_attacks_target_idx on public.combat_attacks (target_id, status);

alter table public.combat_attacks enable row level security;
revoke all on public.combat_attacks from anon;
grant select, insert, update on public.combat_attacks to authenticated;

drop policy if exists "combat_attacks_select_member" on public.combat_attacks;
create policy "combat_attacks_select_member" on public.combat_attacks for select to authenticated
  using (exists (select 1 from public.story_posts s where s.id = combat_attacks.story_post_id and public.is_world_member(s.world_id)));

drop policy if exists "combat_attacks_insert_attacker" on public.combat_attacks;
create policy "combat_attacks_insert_attacker" on public.combat_attacks for insert to authenticated
  with check (status = 'open' and exists (select 1 from public.characters c join public.story_posts s on s.id = combat_attacks.story_post_id
    where c.id = combat_attacks.attacker_id and c.world_id = s.world_id and c.owner_id = (select auth.uid()) and public.is_world_member(s.world_id)));

-- Stand ändern dürfen Angreifer, Ziel (Abwehr, Rückzug) und die Admins der Welt
drop policy if exists "combat_attacks_update_party" on public.combat_attacks;
create policy "combat_attacks_update_party" on public.combat_attacks for update to authenticated
  using (exists (select 1 from public.story_posts s where s.id = combat_attacks.story_post_id and (public.is_world_admin(s.world_id)
    or exists (select 1 from public.characters c where c.id in (combat_attacks.attacker_id, combat_attacks.target_id) and c.owner_id = (select auth.uid())))))
  with check (exists (select 1 from public.story_posts s where s.id = combat_attacks.story_post_id and (public.is_world_admin(s.world_id)
    or exists (select 1 from public.characters c where c.id in (combat_attacks.attacker_id, combat_attacks.target_id) and c.owner_id = (select auth.uid())))));

-- Treffen lassen: der Angriff trifft ohne Abwehr. Nur Angreifer oder Admins, erst nach 12 Stunden oder 3 geschriebenen Beiträgen.
-- Rückgabe: neue Stufe von „Verletzt“ beim Ziel, „kampfunfaehig“ oder null (nichts geändert)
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
begin
  select * into a from public.combat_attacks where entry_id = p_entry for update;
  if not found or a.status <> 'open' then return null; end if;
  if not exists (select 1 from public.characters c join public.story_posts s on s.id = a.story_post_id
      where c.id = a.attacker_id and (c.owner_id = auth.uid() or public.is_world_admin(s.world_id))) then
    raise exception 'Nur wer angreift, darf den Angriff treffen lassen.';
  end if;
  select count(*) into later from public.story_entries e
    where e.story_post_id = a.story_post_id and e.created_at > a.created_at and e.roll_label is null and e.combat_kind is null and coalesce(e.kind, '') <> 'chapter';
  if a.created_at > now() - interval '12 hours' and later < 3 then
    raise exception 'Noch zu früh: erst nach 12 Stunden oder 3 Beiträgen.';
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
