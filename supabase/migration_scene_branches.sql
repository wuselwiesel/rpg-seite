-- Stränge: Abzweigungen innerhalb einer Szene, damit mehrere Handlungsstränge nicht durcheinandergeraten.
-- Beiträge ohne Strang gehören zum Hauptstrang. Wer in der Szene schreiben darf, kann Stränge anlegen;
-- Umbenennen und Löschen darf nur die Besitzer:in der Szene. Ein gelöschter Strang lässt seine Beiträge im Hauptstrang zurück.

create table if not exists public.scene_branches (
  id uuid primary key default gen_random_uuid(),
  story_post_id uuid not null references public.story_posts (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  color text not null default '#3b82f6' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now()
);
create unique index if not exists scene_branches_name on public.scene_branches (story_post_id, lower(name));

alter table public.scene_branches enable row level security;

create policy scene_branches_select on public.scene_branches for select to authenticated using (
  exists (
    select 1 from public.story_posts sp
    where sp.id = scene_branches.story_post_id and public.is_world_member(sp.world_id)
      and ((not sp.is_private) or public.can_view_private_story_post(sp.id, sp.character_id))
  )
);
create policy scene_branches_insert on public.scene_branches for insert to authenticated with check (
  exists (
    select 1 from public.story_posts sp
    where sp.id = scene_branches.story_post_id and public.is_world_member(sp.world_id) and not sp.locked
      and ((not sp.is_private) or public.can_view_private_story_post(sp.id, sp.character_id))
  )
);
create policy scene_branches_update on public.scene_branches for update to authenticated using (
  exists (select 1 from public.story_posts sp join public.characters c on c.id = sp.character_id where sp.id = scene_branches.story_post_id and c.owner_id = (select auth.uid()))
) with check (
  exists (select 1 from public.story_posts sp join public.characters c on c.id = sp.character_id where sp.id = scene_branches.story_post_id and c.owner_id = (select auth.uid()))
);
create policy scene_branches_delete on public.scene_branches for delete to authenticated using (
  exists (select 1 from public.story_posts sp join public.characters c on c.id = sp.character_id where sp.id = scene_branches.story_post_id and c.owner_id = (select auth.uid()))
);

alter table public.story_entries add column if not exists branch_id uuid references public.scene_branches (id) on delete set null;
create index if not exists story_entries_branch on public.story_entries (branch_id) where branch_id is not null;

-- Ein Beitrag darf nur einem Strang seiner eigenen Szene angehören
create or replace function public.check_entry_branch()
returns trigger language plpgsql set search_path to 'public'
as $$
begin
  if new.branch_id is not null and not exists (
    select 1 from public.scene_branches b where b.id = new.branch_id and b.story_post_id = new.story_post_id
  ) then
    raise exception 'Strang gehört nicht zu dieser Szene';
  end if;
  return new;
end;
$$;
drop trigger if exists story_entries_check_branch on public.story_entries;
create trigger story_entries_check_branch before insert or update of branch_id on public.story_entries
  for each row execute function public.check_entry_branch();

alter publication supabase_realtime add table public.scene_branches;
