-- Zustände am Charakter (z. B. betrunken und verletzt): bleiben, bis man sie entfernt.
-- Sehen dürfen sie alle Mitglieder der Welt; ändern, wem der Charakter gehört (bei NPCs auch die Admins der Welt).
create table if not exists public.character_conditions (
  character_id uuid not null references public.characters (id) on delete cascade,
  condition_id text not null check (char_length(condition_id) between 1 and 40),
  level text not null check (level in ('leicht', 'mittel', 'stark', 'sehr_stark')),
  created_at timestamptz not null default now(),
  primary key (character_id, condition_id)
);
alter table public.character_conditions enable row level security;
revoke all on public.character_conditions from anon;
grant select, insert, update, delete on public.character_conditions to authenticated;

drop policy if exists "character_conditions_select_member" on public.character_conditions;
create policy "character_conditions_select_member" on public.character_conditions for select to authenticated
  using (exists (select 1 from public.characters c where c.id = character_conditions.character_id and public.is_world_member(c.world_id)));

drop policy if exists "character_conditions_insert_own" on public.character_conditions;
create policy "character_conditions_insert_own" on public.character_conditions for insert to authenticated
  with check (exists (select 1 from public.characters c where c.id = character_conditions.character_id
    and ((c.owner_id = (select auth.uid()) and public.is_world_member(c.world_id)) or (c.is_npc and public.is_world_admin(c.world_id)))));

drop policy if exists "character_conditions_update_own" on public.character_conditions;
create policy "character_conditions_update_own" on public.character_conditions for update to authenticated
  using (exists (select 1 from public.characters c where c.id = character_conditions.character_id
    and ((c.owner_id = (select auth.uid()) and public.is_world_member(c.world_id)) or (c.is_npc and public.is_world_admin(c.world_id)))))
  with check (exists (select 1 from public.characters c where c.id = character_conditions.character_id
    and ((c.owner_id = (select auth.uid()) and public.is_world_member(c.world_id)) or (c.is_npc and public.is_world_admin(c.world_id)))));

drop policy if exists "character_conditions_delete_own" on public.character_conditions;
create policy "character_conditions_delete_own" on public.character_conditions for delete to authenticated
  using (exists (select 1 from public.characters c where c.id = character_conditions.character_id
    and ((c.owner_id = (select auth.uid()) and public.is_world_member(c.world_id)) or (c.is_npc and public.is_world_admin(c.world_id)))));

-- Im Wurf steht jetzt die Liste aller Zustände, dafür braucht das Feld mehr Platz als bisher (40 Zeichen).
alter table public.story_entries drop constraint if exists story_entries_roll_condition_len;
alter table public.story_entries add constraint story_entries_roll_condition_len check (roll_condition is null or char_length(roll_condition) <= 800);
