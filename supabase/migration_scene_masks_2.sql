-- Nachtrag zu migration_scene_masks.sql: jede Bezeichnung erlaubt (auch Namen vorhandener Charaktere), Würfe auf ein
-- verborgenes Profil, und Enttarnen schreibt auch die Abschnitte gebündelter Nachrichten um.

alter table public.story_entries add column if not exists roll_target_mask_id uuid references public.scene_masks (id) on delete set null;

create or replace function public.save_scene_mask(p_story_post_id uuid, p_character_id uuid, p_label text, p_color text)
returns uuid language plpgsql security definer set search_path to 'public'
as $$
declare s public.story_posts%rowtype; v_mask uuid; v_label text := btrim(coalesce(p_label, ''));
begin
  select * into s from public.story_posts where id = p_story_post_id;
  if s.id is null or not public.is_world_member(s.world_id)
     or (s.is_private and not public.can_view_private_story_post(s.id, s.character_id)) then
    raise exception 'Keine Berechtigung';
  end if;
  if not exists (select 1 from public.characters c where c.id = p_character_id and c.owner_id = auth.uid() and c.world_id = s.world_id) then
    raise exception 'Das ist nicht dein Charakter';
  end if;
  if length(v_label) not between 1 and 40 then raise exception 'Die Bezeichnung braucht 1 bis 40 Zeichen'; end if;
  select mask_id into v_mask from public.scene_mask_owners where story_post_id = s.id and character_id = p_character_id;
  if v_mask is null then
    insert into public.scene_masks (story_post_id, label, color) values (s.id, v_label, p_color) returning id into v_mask;
    insert into public.scene_mask_owners (mask_id, story_post_id, character_id, owner_id) values (v_mask, s.id, p_character_id, auth.uid());
  else
    update public.scene_masks set label = v_label, color = p_color where id = v_mask;
  end if;
  return v_mask;
exception when unique_violation then
  raise exception 'Diese Bezeichnung gibt es in der Szene schon';
end;
$$;

create or replace function public.reveal_scene_mask(p_mask uuid)
returns uuid language plpgsql security definer set search_path to 'public'
as $$
declare o public.scene_mask_owners%rowtype; v_tag text; v_pattern text;
begin
  select * into o from public.scene_mask_owners where mask_id = p_mask and owner_id = auth.uid();
  if o.mask_id is null then raise exception 'Keine Berechtigung'; end if;
  -- Abschnitte gebündelter Nachrichten: Kennung und Bezeichnung gegen den Charakter tauschen
  select '<div data-type="segment" data-id="' || c.id || '" data-name="'
      || replace(replace(replace(replace(replace(left(c.name, 80), '&', '&amp;'), '"', '&quot;'), '<', '&lt;'), '>', '&gt;'), '\', '\\')
      || '">'
    into v_tag from public.characters c where c.id = o.character_id;
  v_pattern := '<div[^>]*data-id="' || p_mask || '"[^>]*>';
  update public.story_entries set content = regexp_replace(content, v_pattern, v_tag, 'g')
    where story_post_id = o.story_post_id and content ~ v_pattern;
  update public.trash_items set payload = jsonb_set(payload, '{content}', to_jsonb(regexp_replace(payload ->> 'content', v_pattern, v_tag, 'g')))
    where kind = 'story_entry' and payload ->> 'story_post_id' = o.story_post_id::text and payload ->> 'content' ~ v_pattern;
  update public.story_entries set character_id = o.character_id, mask_id = null where mask_id = p_mask;
  -- Würfe auf das Profil (Ziel)
  update public.story_entries e set content = replace(e.content, ' für ' || m.label || ':', ' für ' || c.name || ':'),
      roll_target_character_id = o.character_id, roll_target_mask_id = null
    from public.scene_masks m, public.characters c
    where e.roll_target_mask_id = p_mask and m.id = p_mask and c.id = o.character_id;
  update public.trash_items set payload = payload || jsonb_build_object('roll_target_character_id', o.character_id, 'roll_target_mask_id', null)
    where kind = 'story_entry' and payload ->> 'roll_target_mask_id' = p_mask::text;
  update public.story_posts set turn_character_id = o.character_id, turn_mask_id = null where turn_mask_id = p_mask;
  update public.trash_items set payload = payload || jsonb_build_object('character_id', o.character_id, 'mask_id', null)
    where kind = 'story_entry' and payload ->> 'mask_id' = p_mask::text;
  delete from public.scene_masks where id = p_mask;
  return o.character_id;
end;
$$;

-- Meldung zum Ende einer Session auch an verborgene Profile
create or replace function public.notify_scene_mask(p_mask uuid, p_type text, p_actor_name text, p_actor_avatar_url text, p_message text)
returns void language plpgsql security definer set search_path to 'public'
as $$
declare o public.scene_mask_owners%rowtype; m public.scene_masks%rowtype; s public.story_posts%rowtype;
begin
  select * into m from public.scene_masks where id = p_mask;
  select * into o from public.scene_mask_owners where mask_id = p_mask;
  select * into s from public.story_posts where id = m.story_post_id;
  if o.mask_id is null or not public.is_world_member(s.world_id) or o.owner_id = auth.uid() or p_type not in ('turn', 'roll', 'scene_notice', 'session_end') then return; end if;
  perform public.create_notification(o.owner_id, p_type, p_actor_name, p_actor_avatar_url, '/story/' || s.id || '?ziel=ende', p_message, m.label);
end;
$$;

-- Bestehende Funktionen an einzelnen Stellen ergänzen (Weltvorschau, Session-Zahlen, Folgeszene)
do $do$
declare r record; v_def text; v_new text;
begin
  for r in select * from (values
    ('world_preview_scene', $a$'author', ec.name$a$, $b$'author', coalesce(ec.name, (select m.label from public.scene_masks m where m.id = e.mask_id))$b$),
    ('end_scene_session', $a$select character_id, kind, content, created_at, roll_label, coalesce(roll_secret, false) as secret$a$,
      $b$select coalesce(character_id, mask_id) as character_id, kind, content, created_at, roll_label, coalesce(roll_secret, false) as secret$b$),
    ('end_scene_session', $a$coalesce(ch.name, 'Erzähler:in')$a$, $b$coalesce(ch.name, (select m.label from public.scene_masks m where m.id = per.cid), 'Erzähler:in')$b$),
    ('finish_scene_for_next', $a$or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = auth.uid())$a$,
      $b$or public.is_scene_participant(p_previous)
    or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = auth.uid())$b$)
  ) as t(fn, old_text, new_text) loop
    select pg_get_functiondef(oid) into v_def from pg_proc where pronamespace = 'public'::regnamespace and proname = r.fn;
    v_new := replace(v_def, r.old_text, r.new_text);
    if v_new = v_def then raise exception 'Stelle in % nicht gefunden', r.fn; end if;
    execute v_new;
  end loop;
end;
$do$;

notify pgrst, 'reload schema';
