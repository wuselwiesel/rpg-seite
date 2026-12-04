-- Verborgene Charaktere in Szenen: Beiträge laufen unter einem anonymen Schreibprofil (Bezeichnung + Farbe), bis die
-- Besitzer:in enttarnt. Solange das gilt, steht in keiner für andere lesbaren Zeile, welcher Charakter dahintersteckt.

create table if not exists public.scene_masks (
  id uuid primary key default gen_random_uuid(),
  story_post_id uuid not null references public.story_posts (id) on delete cascade,
  label text not null check (length(btrim(label)) between 1 and 40),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now()
);
create unique index if not exists scene_masks_label on public.scene_masks (story_post_id, lower(label));

-- Wer dahintersteckt: nur für die Besitzer:in lesbar
create table if not exists public.scene_mask_owners (
  mask_id uuid primary key references public.scene_masks (id) on delete cascade,
  story_post_id uuid not null references public.story_posts (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  unique (story_post_id, character_id)
);

alter table public.scene_masks enable row level security;
alter table public.scene_mask_owners enable row level security;

create policy scene_masks_select on public.scene_masks for select to authenticated using (
  exists (
    select 1 from public.story_posts sp
    where sp.id = scene_masks.story_post_id and public.is_world_member(sp.world_id)
      and ((not sp.is_private) or public.can_view_private_story_post(sp.id, sp.character_id))
  )
);
create policy scene_mask_owners_select_own on public.scene_mask_owners for select to authenticated using (owner_id = (select auth.uid()));
-- Anlegen, Ändern und Löschen nur über die Funktionen unten

create or replace function public.owns_scene_mask(p_mask uuid)
returns boolean language sql stable security definer set search_path to 'public'
as $$ select exists (select 1 from public.scene_mask_owners o where o.mask_id = p_mask and o.owner_id = auth.uid()); $$;

alter table public.story_entries alter column character_id drop not null;
alter table public.story_entries add column if not exists mask_id uuid references public.scene_masks (id) on delete cascade;
alter table public.story_entries add constraint story_entries_author_check check ((character_id is null) <> (mask_id is null));
create index if not exists story_entries_mask on public.story_entries (mask_id) where mask_id is not null;

alter table public.story_posts add column if not exists turn_mask_id uuid references public.scene_masks (id) on delete set null;

-- Schreibt ein verborgener Charakter (auch Würfe, Kapitel), wird die Zeile automatisch anonym gespeichert
create or replace function public.mask_story_entry()
returns trigger language plpgsql security definer set search_path to 'public'
as $$
declare v_mask uuid;
begin
  if new.character_id is not null then
    select o.mask_id into v_mask from public.scene_mask_owners o
      where o.story_post_id = new.story_post_id and o.character_id = new.character_id and o.owner_id = auth.uid();
    if v_mask is not null then
      new.mask_id := v_mask;
      new.character_id := null;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists story_entries_mask on public.story_entries;
create trigger story_entries_mask before insert on public.story_entries for each row execute function public.mask_story_entry();

-- Rechte an anonymen Zeilen
create policy story_entries_insert_masked on public.story_entries for insert to authenticated with check (
  mask_id is not null and public.owns_scene_mask(mask_id)
  and exists (
    select 1 from public.story_posts sp join public.scene_masks m on m.story_post_id = sp.id
    where sp.id = story_entries.story_post_id and m.id = story_entries.mask_id and not sp.locked
  )
);
create policy story_entries_update_masked on public.story_entries for update to authenticated
  using (roll_label is null and mask_id is not null and public.owns_scene_mask(mask_id))
  with check (roll_label is null and mask_id is not null and public.owns_scene_mask(mask_id));
create policy story_entries_delete_masked on public.story_entries for delete to authenticated
  using (mask_id is not null and public.owns_scene_mask(mask_id));

alter policy story_entries_select_member on public.story_entries using (
  exists (
    select 1 from public.story_posts sp
    where sp.id = story_entries.story_post_id and public.is_world_member(sp.world_id)
      and ((not sp.is_private) or public.can_view_private_story_post(sp.id, sp.character_id))
  )
  and (
    not roll_secret
    or exists (select 1 from public.characters c where c.id = story_entries.character_id and c.owner_id = (select auth.uid()))
    or (mask_id is not null and public.owns_scene_mask(mask_id))
  )
);

create or replace function public.is_scene_participant(p_story_post_id uuid)
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select exists (
    select 1 from public.story_posts sp
    join public.characters c on c.owner_id = auth.uid()
    where sp.id = p_story_post_id
      and (
        c.id = sp.character_id
        or c.id in (select character_id from public.story_entries where story_post_id = sp.id)
        or c.id in (select character_id from public.story_post_cast where story_post_id = sp.id)
      )
  ) or exists (select 1 from public.scene_mask_owners o where o.story_post_id = p_story_post_id and o.owner_id = auth.uid());
$$;

-- Gelöschte anonyme Beiträge landen im Papierkorb der Besitzer:in
create or replace function public.trash_story_entry()
returns trigger language plpgsql security definer set search_path to 'public'
as $$
declare owner uuid; w uuid;
begin
  select world_id into w from public.story_posts where id = old.story_post_id;
  if w is null then return old; end if;
  if old.character_id is not null then
    select owner_id into owner from public.characters where id = old.character_id;
  else
    select owner_id into owner from public.scene_mask_owners where mask_id = old.mask_id;
  end if;
  if owner is null then return old; end if;
  insert into public.trash_items (kind, world_id, owner_id, deleted_by, label, payload)
  values ('story_entry', w, owner, auth.uid(), left(regexp_replace(coalesce(old.content, ''), '<[^>]+>', ' ', 'g'), 120), to_jsonb(old));
  return old;
end;
$$;

-- Schreibprofil anlegen oder ändern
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
  -- Kein Name eines Charakters dieser Welt: sonst könnte man sich als jemand anderes ausgeben
  if exists (select 1 from public.characters c where c.world_id = s.world_id and lower(btrim(c.name)) = lower(v_label)) then
    raise exception 'So heißt schon ein Charakter';
  end if;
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

-- Enttarnen: alle Beiträge gehören wieder sichtbar zum Charakter
create or replace function public.reveal_scene_mask(p_mask uuid)
returns uuid language plpgsql security definer set search_path to 'public'
as $$
declare o public.scene_mask_owners%rowtype;
begin
  select * into o from public.scene_mask_owners where mask_id = p_mask and owner_id = auth.uid();
  if o.mask_id is null then raise exception 'Keine Berechtigung'; end if;
  update public.story_entries set character_id = o.character_id, mask_id = null where mask_id = p_mask;
  update public.story_posts set turn_character_id = o.character_id, turn_mask_id = null where turn_mask_id = p_mask;
  update public.trash_items set payload = payload || jsonb_build_object('character_id', o.character_id, 'mask_id', null)
    where kind = 'story_entry' and payload ->> 'mask_id' = p_mask::text;
  delete from public.scene_masks where id = p_mask;
  return o.character_id;
end;
$$;

-- „Wer ist dran“ kann auch ein verborgenes Profil sein
create or replace function public.set_story_turn(p_story_post_id uuid, p_character_id uuid)
returns void language plpgsql security definer set search_path to 'public'
as $$
declare v_world uuid;
begin
  select world_id into v_world from public.story_posts where id = p_story_post_id;
  if v_world is null then return; end if;
  if not exists (select 1 from public.characters c where c.owner_id = auth.uid() and c.world_id = v_world) then
    raise exception 'Keine Berechtigung';
  end if;
  if p_character_id is not null and not exists (select 1 from public.characters c where c.id = p_character_id and c.world_id = v_world) then
    raise exception 'Ungültiger Charakter';
  end if;
  update public.story_posts set turn_character_id = p_character_id, turn_mask_id = null, turn_set_at = now() where id = p_story_post_id;
end;
$$;

create or replace function public.set_story_turn_mask(p_story_post_id uuid, p_mask uuid)
returns void language plpgsql security definer set search_path to 'public'
as $$
declare v_world uuid;
begin
  select world_id into v_world from public.story_posts where id = p_story_post_id;
  if v_world is null then return; end if;
  if not exists (select 1 from public.characters c where c.owner_id = auth.uid() and c.world_id = v_world) then
    raise exception 'Keine Berechtigung';
  end if;
  if not exists (select 1 from public.scene_masks m where m.id = p_mask and m.story_post_id = p_story_post_id) then
    raise exception 'Ungültiges Profil';
  end if;
  update public.story_posts set turn_character_id = null, turn_mask_id = p_mask, turn_set_at = now() where id = p_story_post_id;
end;
$$;

-- Meldung an die Person hinter einem Profil, ohne der auslösenden Person zu verraten, wer das ist
create or replace function public.notify_scene_mask(p_mask uuid, p_type text, p_actor_name text, p_actor_avatar_url text, p_message text)
returns void language plpgsql security definer set search_path to 'public'
as $$
declare o public.scene_mask_owners%rowtype; m public.scene_masks%rowtype; s public.story_posts%rowtype;
begin
  select * into m from public.scene_masks where id = p_mask;
  select * into o from public.scene_mask_owners where mask_id = p_mask;
  select * into s from public.story_posts where id = m.story_post_id;
  if o.mask_id is null or not public.is_world_member(s.world_id) or o.owner_id = auth.uid() or p_type not in ('turn', 'roll', 'scene_notice') then return; end if;
  perform public.create_notification(o.owner_id, p_type, p_actor_name, p_actor_avatar_url, '/story/' || s.id || '?ziel=ende', p_message, m.label);
end;
$$;

revoke execute on function public.owns_scene_mask(uuid), public.save_scene_mask(uuid, uuid, text, text), public.reveal_scene_mask(uuid),
  public.set_story_turn_mask(uuid, uuid), public.notify_scene_mask(uuid, text, text, text, text) from public, anon;
grant execute on function public.owns_scene_mask(uuid), public.save_scene_mask(uuid, uuid, text, text), public.reveal_scene_mask(uuid),
  public.set_story_turn_mask(uuid, uuid), public.notify_scene_mask(uuid, text, text, text, text) to authenticated;

alter publication supabase_realtime add table public.scene_masks;
notify pgrst, 'reload schema';
