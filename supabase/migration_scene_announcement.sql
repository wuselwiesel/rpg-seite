-- Ankündigung in einer Szene (16. Dezember 2026): ein Zwischentitel wie „Ein neuer Tag“ mit Überschrift und Beschreibung, sonst nichts.
-- Technisch eine Marke wie ein Kapitel (story_entries.kind = 'chapter', zählt nicht als Beitrag, ändert die Reihenfolge nicht),
-- aber mit is_announcement = true: keine Nummer, nicht in Kapitelleiste, Zeitleiste, Kalender oder Buch-Kapiteln.
-- Überschrift in chapter_title/content, Beschreibung in chapter_summary. Bearbeiten und Löschen über die Kapitel-Policies.

alter table public.story_entries add column if not exists is_announcement boolean not null default false;

-- Ankündigung am Ende der Szene anlegen; Rechte wie beim Kapitel (alle Mitspielenden der Szene)
create or replace function public.insert_scene_announcement(p_story_post_id uuid, p_title text, p_text text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post public.story_posts%rowtype;
  v_title text := left(btrim(coalesce(p_title, '')), 100);
  v_char uuid;
  v_id uuid;
begin
  select * into v_post from public.story_posts where id = p_story_post_id;
  if v_post.id is null then raise exception 'Szene nicht gefunden'; end if;
  if not public.is_scene_participant(v_post.id) then raise exception 'Keine Berechtigung'; end if;
  if v_title = '' then raise exception 'Überschrift fehlt'; end if;

  select c.id into v_char
  from public.characters c
  where c.owner_id = auth.uid() and c.world_id = v_post.world_id and c.deleted_at is null
  order by (c.id in (select e.character_id from public.story_entries e where e.story_post_id = v_post.id)) desc,
           (c.id = v_post.character_id) desc,
           c.is_npc asc,
           c.created_at asc
  limit 1;
  if v_char is null then raise exception 'Kein Charakter in dieser Welt'; end if;

  insert into public.story_entries (story_post_id, character_id, content, kind, is_announcement, chapter_title, chapter_summary, created_at)
  values (v_post.id, v_char, v_title, 'chapter', true, v_title, nullif(left(btrim(coalesce(p_text, '')), 600), ''), now())
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.insert_scene_announcement(uuid, text, text) from public, anon;
grant execute on function public.insert_scene_announcement(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
