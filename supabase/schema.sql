-- Textbasiertes RPG - Datenbankschema
-- Im Supabase SQL Editor des eigenen Projekts ausführen (einmalig, auf einem frischen Projekt).

-- ---------------------------------------------------------------------------
-- Profiles (1 Zeile pro Auth-User, wird automatisch per Trigger angelegt)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  nickname text,
  avatar_url text,
  created_at timestamptz not null default now()
);

create unique index profiles_username_unique_idx on public.profiles (lower(username));

alter table public.profiles enable row level security;

create policy "profiles_select_all" on public.profiles
  for select to authenticated using (true);

create policy "profiles_update_own" on public.profiles
  for update to authenticated using (id = auth.uid());

-- Security-definer Helfer: Benutzername frei? (auch pre-auth beim Signup nutzbar)
create function public.username_available(p_username text, p_exclude_id uuid default null)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select not exists (
    select 1 from public.profiles
    where lower(username) = lower(p_username)
    and (p_exclude_id is null or id <> p_exclude_id)
  );
$$;

grant execute on function public.username_available(text, uuid) to anon, authenticated;

-- Security-definer Helfer: E-Mail zu Benutzername auflösen (Login mit Benutzername statt E-Mail)
create function public.get_email_for_username(p_username text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
begin
  select u.email into v_email
  from public.profiles p
  join auth.users u on u.id = p.id
  where lower(p.username) = lower(p_username)
  limit 1;
  return v_email;
end;
$$;

grant execute on function public.get_email_for_username(text) to anon, authenticated;

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, username)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Freundschaften (Anfrage per Benutzername, muss von der Gegenseite bestätigt werden)
-- ---------------------------------------------------------------------------
create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  unique (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

alter table public.friendships enable row level security;

create policy "friendships_select_own" on public.friendships
  for select to authenticated using (auth.uid() in (requester_id, addressee_id));

create policy "friendships_insert_own" on public.friendships
  for insert to authenticated with check (requester_id = auth.uid());

create policy "friendships_update_addressee" on public.friendships
  for update to authenticated using (addressee_id = auth.uid()) with check (addressee_id = auth.uid());

create policy "friendships_delete_own" on public.friendships
  for delete to authenticated using (auth.uid() in (requester_id, addressee_id));

-- Helper: sind zwei Personen befreundet (status = accepted)?
create function public.is_friend_of(_user_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
    and ((f.requester_id = auth.uid() and f.addressee_id = _user_id)
      or (f.requester_id = _user_id and f.addressee_id = auth.uid()))
  );
$$;

-- ---------------------------------------------------------------------------
-- Welten & Mitgliedschaft (Beitritt nur über Einladung durch die/den Ersteller:in)
-- ---------------------------------------------------------------------------
create table public.worlds (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  cover_image_url text,
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.world_members (
  world_id uuid not null references public.worlds (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (world_id, user_id)
);

-- Helper, um rekursive RLS-Checks auf world_members zu vermeiden.
create function public.is_world_member(_world_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.world_members wm
    where wm.world_id = _world_id and wm.user_id = auth.uid()
  );
$$;

alter table public.worlds enable row level security;
alter table public.world_members enable row level security;

-- Welten sind für alle angemeldeten Personen durchsuchbar (Name/Beschreibung/Titelbild);
-- Mitglieder, Charaktere und Story bleiben über die jeweils eigenen Policies geschützt.
create policy "worlds_select_all" on public.worlds
  for select to authenticated using (true);

create policy "worlds_insert_own" on public.worlds
  for insert to authenticated with check (created_by = auth.uid());

create policy "worlds_update_own" on public.worlds
  for update to authenticated using (created_by = auth.uid());

create policy "worlds_delete_own" on public.worlds
  for delete to authenticated using (created_by = auth.uid());

-- Welten, denen man folgt, um ihre Feed-Beiträge zu sehen, ohne Mitglied zu sein.
create table public.world_follows (
  world_id uuid not null references public.worlds (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (world_id, user_id)
);

alter table public.world_follows enable row level security;

create policy "world_follows_own" on public.world_follows
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "world_members_select_member" on public.world_members
  for select to authenticated using (public.is_world_member(world_id));

create policy "world_members_insert" on public.world_members
  for insert to authenticated with check (
    user_id = auth.uid()
    or (
      exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
      and public.is_friend_of(user_id)
    )
  );

create policy "world_members_delete_own" on public.world_members
  for delete to authenticated using (
    user_id = auth.uid()
    or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- Characters (gehören zu genau einer Welt)
-- ---------------------------------------------------------------------------
create table public.characters (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  world_id uuid not null references public.worlds (id) on delete cascade,
  name text not null,
  avatar_url text,
  bio text,
  sheet_url text,
  created_at timestamptz not null default now()
);

alter table public.characters enable row level security;

create policy "characters_select_world_member" on public.characters
  for select to authenticated using (public.is_world_member(world_id));

-- Damit der weltübergreifende Feed Name/Avatar von Charakteren aus gefolgten
-- Welten anzeigen kann (nicht nur die Post-Zeile selbst sichtbar machen).
create policy "characters_select_followed_world" on public.characters
  for select to authenticated using (
    exists (
      select 1 from public.world_follows wf
      where wf.world_id = characters.world_id and wf.user_id = auth.uid()
    )
  );

create policy "characters_insert_own" on public.characters
  for insert to authenticated with check (owner_id = auth.uid() and public.is_world_member(world_id));

create policy "characters_update_own" on public.characters
  for update to authenticated using (owner_id = auth.uid());

create policy "characters_delete_own" on public.characters
  for delete to authenticated using (owner_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Posts (weltübergreifender Feed, nur für Freunde sichtbar) & Comments
-- ---------------------------------------------------------------------------
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters (id) on delete cascade,
  title text not null,
  content text not null,
  tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create index posts_tags_idx on public.posts using gin (tags);

alter table public.posts enable row level security;

create policy "posts_select_own_or_friends" on public.posts
  for select to authenticated using (
    exists (
      select 1 from public.characters c
      where c.id = character_id and (c.owner_id = auth.uid() or public.is_friend_of(c.owner_id))
    )
  );

-- Security-definer Helfer: Post-Charakter in einer gefolgten Welt?
-- (direkter Join auf `characters` in der Policy würde an dessen eigener
-- RLS scheitern, siehe is_world_member/is_friend_of für das gleiche Muster.)
create function public.is_followed_world_character(_character_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.characters c
    join public.world_follows wf on wf.world_id = c.world_id
    where c.id = _character_id and wf.user_id = auth.uid()
  );
$$;

grant execute on function public.is_followed_world_character(uuid) to authenticated;

create policy "posts_select_followed_world" on public.posts
  for select to authenticated using (public.is_followed_world_character(character_id));

create policy "posts_insert_own_character" on public.posts
  for insert to authenticated with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

create policy "posts_update_own" on public.posts
  for update to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

create policy "posts_delete_own" on public.posts
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

alter table public.comments enable row level security;

create policy "comments_select_if_post_visible" on public.comments
  for select to authenticated using (
    exists (
      select 1 from public.posts p
      join public.characters pc on pc.id = p.character_id
      where p.id = post_id and (pc.owner_id = auth.uid() or public.is_friend_of(pc.owner_id))
    )
  );

create function public.is_followed_world_post(_post_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.posts p
    join public.characters c on c.id = p.character_id
    join public.world_follows wf on wf.world_id = c.world_id
    where p.id = _post_id and wf.user_id = auth.uid()
  );
$$;

grant execute on function public.is_followed_world_post(uuid) to authenticated;

create policy "comments_select_followed_world" on public.comments
  for select to authenticated using (public.is_followed_world_post(post_id));

create policy "comments_insert_own_character" on public.comments
  for insert to authenticated with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
    and exists (
      select 1 from public.posts p
      join public.characters pc on pc.id = p.character_id
      where p.id = post_id and (pc.owner_id = auth.uid() or public.is_friend_of(pc.owner_id))
    )
  );

create policy "comments_delete_own" on public.comments
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

create policy "comments_update_own" on public.comments
  for update to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- Likes für Feed-Beiträge und Kommentare
-- ---------------------------------------------------------------------------
create table public.likes (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters (id) on delete cascade,
  post_id uuid references public.posts (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint likes_target_check check (
    (post_id is not null and comment_id is null) or
    (post_id is null and comment_id is not null)
  )
);

create unique index likes_character_post_unique_idx
  on public.likes (character_id, post_id) where post_id is not null;

create unique index likes_character_comment_unique_idx
  on public.likes (character_id, comment_id) where comment_id is not null;

alter table public.likes enable row level security;

create policy "likes_select_all" on public.likes
  for select to authenticated using (true);

create policy "likes_insert_own" on public.likes
  for insert to authenticated with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

create policy "likes_delete_own" on public.likes
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- Story-Sektion (RPG): mehrere parallele Szenen/Threads pro Welt
-- ---------------------------------------------------------------------------

-- Benannte Handlungsstränge, die mehrere Story-Posts bündeln (z.B. "Der
-- Sturm-Arc"), damit sie nicht in der chronologischen Liste untergehen.
create table public.story_arcs (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  name text not null,
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.story_posts (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  arc_id uuid references public.story_arcs (id) on delete set null,
  title text not null,
  content text not null,
  tags text[] not null default '{}',
  is_private boolean not null default false,
  pinned boolean not null default false,
  locked boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create index story_posts_tags_idx on public.story_posts using gin (tags);
create index story_posts_arc_idx on public.story_posts (arc_id);

-- Charaktere, die eine als "geheim" markierte Szene zusätzlich zur Autorin/
-- zum Autor sehen dürfen (z.B. ein Vier-Augen-Gespräch).
create table public.story_post_viewers (
  story_post_id uuid not null references public.story_posts (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  primary key (story_post_id, character_id)
);

create table public.story_entries (
  id uuid primary key default gen_random_uuid(),
  story_post_id uuid not null references public.story_posts (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  roll_label text,
  roll_stat_name text,
  roll_value integer,
  roll_bonus integer,
  roll_die integer,
  roll_result integer,
  roll_success boolean,
  roll_target_character_id uuid references public.characters (id) on delete set null,
  roll_luck_remaining integer
);

alter table public.story_posts enable row level security;
alter table public.story_post_viewers enable row level security;
alter table public.story_entries enable row level security;
alter table public.story_arcs enable row level security;

-- Security-definer Helfer: darf die aktuelle Person eine geheime Szene sehen -
-- entweder als deren Autor:in oder als eine der explizit erlaubten Personen?
create function public.can_view_private_story_post(_story_post_id uuid, _post_character_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select
    exists (select 1 from public.characters c where c.id = _post_character_id and c.owner_id = auth.uid())
    or exists (
      select 1 from public.story_post_viewers spv
      join public.characters c on c.id = spv.character_id
      where spv.story_post_id = _story_post_id and c.owner_id = auth.uid()
    );
$$;

grant execute on function public.can_view_private_story_post(uuid, uuid) to authenticated;

create policy "story_posts_select_member" on public.story_posts
  for select to authenticated using (
    public.is_world_member(world_id)
    and (not is_private or public.can_view_private_story_post(id, character_id))
  );

create policy "story_posts_insert_member" on public.story_posts
  for insert to authenticated with check (
    exists (
      select 1 from public.characters c
      where c.id = character_id and c.owner_id = auth.uid() and c.world_id = story_posts.world_id
    )
  );

-- Welt-Owner dürfen Szenen anpinnen/sperren/archivieren (Moderationswerkzeuge).
create policy "story_posts_update_world_owner" on public.story_posts
  for update to authenticated using (
    exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
  );

create policy "story_post_viewers_select_own_post" on public.story_post_viewers
  for select to authenticated using (
    exists (
      select 1 from public.story_posts sp
      join public.characters c on c.id = sp.character_id
      where sp.id = story_post_id and c.owner_id = auth.uid()
    )
  );

create policy "story_post_viewers_insert_own_post" on public.story_post_viewers
  for insert to authenticated with check (
    exists (
      select 1 from public.story_posts sp
      join public.characters c on c.id = sp.character_id
      where sp.id = story_post_id and c.owner_id = auth.uid()
    )
  );

create policy "story_post_viewers_delete_own_post" on public.story_post_viewers
  for delete to authenticated using (
    exists (
      select 1 from public.story_posts sp
      join public.characters c on c.id = sp.character_id
      where sp.id = story_post_id and c.owner_id = auth.uid()
    )
  );

-- Auch die gelistete Person selbst darf sehen, dass sie als Viewer
-- eingetragen ist (nicht nur die Autorin/der Autor der Szene).
create policy "story_post_viewers_select_own_viewer" on public.story_post_viewers
  for select to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

create policy "story_arcs_select_member" on public.story_arcs
  for select to authenticated using (public.is_world_member(world_id));

create policy "story_arcs_insert_member" on public.story_arcs
  for insert to authenticated with check (
    created_by = auth.uid() and public.is_world_member(world_id)
  );

create policy "story_arcs_delete_own" on public.story_arcs
  for delete to authenticated using (created_by = auth.uid());

create policy "story_entries_select_member" on public.story_entries
  for select to authenticated using (
    exists (
      select 1 from public.story_posts sp
      where sp.id = story_post_id
        and public.is_world_member(sp.world_id)
        and (not sp.is_private or public.can_view_private_story_post(sp.id, sp.character_id))
    )
  );

-- Wichtig: "character_id" muss hier explizit als story_entries.character_id
-- qualifiziert werden - story_posts hat selbst eine character_id-Spalte
-- (die Autor:in des Posts), und ein unqualifizierter Verweis wird von
-- Postgres auf die NÄHERE Spalte im JOIN (sp.character_id) aufgelöst statt
-- auf die neue Zeile. Das ließ früher nur die Post-Autorin/den Post-Autor
-- selbst antworten - jede andere Person bekam eine RLS-Ablehnung.
create policy "story_entries_insert_member" on public.story_entries
  for insert to authenticated with check (
    exists (
      select 1 from public.story_posts sp
      join public.characters c on c.id = story_entries.character_id
      where sp.id = story_entries.story_post_id
        and c.owner_id = auth.uid()
        and c.world_id = sp.world_id
        and not sp.locked
        and (not sp.is_private or public.can_view_private_story_post(sp.id, sp.character_id))
    )
  );

-- Eigene Fortsetzungen dürfen bearbeitet werden - Würfelwürfe (roll_label
-- gesetzt) sind vom Zufall bestimmt und deshalb nur löschbar, nicht editierbar.
create policy "story_entries_update_own" on public.story_entries
  for update to authenticated using (
    roll_label is null
    and exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  ) with check (
    roll_label is null
    and exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

create policy "story_entries_delete_own" on public.story_entries
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

-- Lesezeichen für Story-Posts (pro Person, weltübergreifend).
create table public.story_bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  story_post_id uuid not null references public.story_posts (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, story_post_id)
);

alter table public.story_bookmarks enable row level security;

create policy "story_bookmarks_own" on public.story_bookmarks
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Welt-Wiki: einfache Nachschlagewerk-Seiten (Orte, NPCs, Fraktionen, ...) pro Welt.
create table public.wiki_pages (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  category text not null default 'sonstiges' check (category in ('ort', 'npc', 'fraktion', 'sonstiges')),
  title text not null,
  content text not null,
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index wiki_pages_world_idx on public.wiki_pages (world_id);

alter table public.wiki_pages enable row level security;

create policy "wiki_pages_select_member" on public.wiki_pages
  for select to authenticated using (public.is_world_member(world_id));

create policy "wiki_pages_insert_member" on public.wiki_pages
  for insert to authenticated with check (created_by = auth.uid() and public.is_world_member(world_id));

create policy "wiki_pages_update_own_or_world_owner" on public.wiki_pages
  for update to authenticated using (
    created_by = auth.uid()
    or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
  );

create policy "wiki_pages_delete_own_or_world_owner" on public.wiki_pages
  for delete to authenticated using (
    created_by = auth.uid()
    or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- Chats (1:1 und Gruppen) - Zugriff nur für Teilnehmer
-- ---------------------------------------------------------------------------
create table public.chats (
  id uuid primary key default gen_random_uuid(),
  name text,
  is_group boolean not null default false,
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.chat_participants (
  chat_id uuid not null references public.chats (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  primary key (chat_id, character_id)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

-- Security-definer-Helper, um rekursive RLS-Checks auf chat_participants zu vermeiden.
create function public.is_chat_participant(_chat_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.chat_participants cp
    join public.characters c on c.id = cp.character_id
    where cp.chat_id = _chat_id and c.owner_id = auth.uid()
  );
$$;

alter table public.chats enable row level security;
alter table public.chat_participants enable row level security;
alter table public.messages enable row level security;

create policy "chats_select_participant" on public.chats
  for select to authenticated using (
    public.is_chat_participant(id) or created_by = auth.uid()
  );

create policy "chats_insert_own" on public.chats
  for insert to authenticated with check (created_by = auth.uid());

create policy "chats_update_participant" on public.chats
  for update to authenticated using (public.is_chat_participant(id) or created_by = auth.uid());

create policy "chat_participants_select_participant" on public.chat_participants
  for select to authenticated using (public.is_chat_participant(chat_id));

create policy "chat_participants_insert" on public.chat_participants
  for insert to authenticated with check (
    public.is_chat_participant(chat_id)
    or exists (select 1 from public.chats ch where ch.id = chat_id and ch.created_by = auth.uid())
  );

create policy "messages_select_participant" on public.messages
  for select to authenticated using (public.is_chat_participant(chat_id));

create policy "messages_insert_participant" on public.messages
  for insert to authenticated with check (
    public.is_chat_participant(chat_id)
    and exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

create policy "messages_update_own" on public.messages
  for update to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

create policy "messages_delete_own" on public.messages
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- Realtime: Nachrichten-Tabelle für Live-Updates freigeben
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.messages;

-- ---------------------------------------------------------------------------
-- Emoji-Reaktionen auf Feed-Beiträge und Chat-Nachrichten
-- ---------------------------------------------------------------------------
create table public.reactions (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters (id) on delete cascade,
  emoji text not null,
  post_id uuid references public.posts (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint reactions_target_check check (
    (post_id is not null and message_id is null) or (post_id is null and message_id is not null)
  )
);

create unique index reactions_char_post_emoji_unique_idx
  on public.reactions (character_id, post_id, emoji) where post_id is not null;
create unique index reactions_char_message_emoji_unique_idx
  on public.reactions (character_id, message_id, emoji) where message_id is not null;

alter table public.reactions enable row level security;

create policy "reactions_select_post_visible" on public.reactions
  for select to authenticated using (
    post_id is not null and exists (
      select 1 from public.posts p join public.characters pc on pc.id = p.character_id
      where p.id = reactions.post_id
        and (pc.owner_id = auth.uid() or public.is_friend_of(pc.owner_id) or public.is_followed_world_character(pc.id))
    )
  );

create policy "reactions_select_message_participant" on public.reactions
  for select to authenticated using (
    message_id is not null and exists (
      select 1 from public.messages m where m.id = reactions.message_id and public.is_chat_participant(m.chat_id)
    )
  );

create policy "reactions_insert_own" on public.reactions
  for insert to authenticated with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
    and (
      (post_id is not null and exists (
        select 1 from public.posts p join public.characters pc on pc.id = p.character_id
        where p.id = reactions.post_id
          and (pc.owner_id = auth.uid() or public.is_friend_of(pc.owner_id) or public.is_followed_world_character(pc.id))
      ))
      or
      (message_id is not null and exists (
        select 1 from public.messages m where m.id = reactions.message_id and public.is_chat_participant(m.chat_id)
      ))
    )
  );

create policy "reactions_delete_own" on public.reactions
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- Beziehungsnetz: wer ist mit wem wie verbunden. "type" ist eine frei
-- gewählte Bezeichnung (z.B. "Befreundet") statt eines festen Enums, mit
-- einer selbst gewählten Farbe fürs Netz-Diagramm.
-- ---------------------------------------------------------------------------
create table public.character_relationships (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  character_a_id uuid not null references public.characters (id) on delete cascade,
  character_b_id uuid not null references public.characters (id) on delete cascade,
  type text not null default 'Verbunden',
  color text not null default '#9a9a9a',
  label text,
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint character_relationships_distinct check (character_a_id <> character_b_id)
);

create index character_relationships_world_idx on public.character_relationships (world_id);

alter table public.character_relationships enable row level security;

create policy "character_relationships_select_member" on public.character_relationships
  for select to authenticated using (public.is_world_member(world_id));

create policy "character_relationships_insert_member" on public.character_relationships
  for insert to authenticated with check (created_by = auth.uid() and public.is_world_member(world_id));

create policy "character_relationships_delete_own_or_world_owner" on public.character_relationships
  for delete to authenticated using (
    created_by = auth.uid()
    or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- Avatar-Uploads (Supabase Storage)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('avatars', 'avatars', true, 5242880)
on conflict (id) do nothing;

create policy "avatars_public_read" on storage.objects
  for select using (bucket_id = 'avatars');

create policy "avatars_authenticated_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'avatars');

create policy "avatars_authenticated_update" on storage.objects
  for update to authenticated using (bucket_id = 'avatars');

create policy "avatars_authenticated_delete" on storage.objects
  for delete to authenticated using (bucket_id = 'avatars');

-- ---------------------------------------------------------------------------
-- Gelesen-Status pro Chat und Person (für Benachrichtigungen/Badges)
-- ---------------------------------------------------------------------------
create table public.chat_reads (
  chat_id uuid not null references public.chats (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (chat_id, user_id)
);

alter table public.chat_reads enable row level security;

create policy "chat_reads_own" on public.chat_reads
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

alter publication supabase_realtime add table public.chat_reads;

-- ---------------------------------------------------------------------------
-- Bilder/GIFs in Posts (Supabase Storage)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('post-images', 'post-images', true, 10485760)
on conflict (id) do nothing;

create policy "post_images_public_read" on storage.objects
  for select using (bucket_id = 'post-images');

create policy "post_images_authenticated_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'post-images');

create policy "post_images_authenticated_delete" on storage.objects
  for delete to authenticated using (bucket_id = 'post-images');

-- ---------------------------------------------------------------------------
-- Benachrichtigungen (neue Nachrichten, Erwähnungen, Freundschaftsanfragen)
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  actor_name text,
  actor_avatar_url text,
  link text not null,
  message text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_user_created_idx on public.notifications (user_id, created_at desc);

-- Für Chat-Nachrichten wird pro (Nutzer:in, Chat) nur eine Benachrichtigung
-- aktuell gehalten, damit ein aktiver Chat den Verlauf nicht zuspammt.
create unique index notifications_chat_unique_idx
  on public.notifications (user_id, link)
  where (type = 'chat_message');

alter table public.notifications enable row level security;

create policy "notifications_select_own" on public.notifications
  for select to authenticated using (user_id = auth.uid());

create policy "notifications_update_own" on public.notifications
  for update to authenticated using (user_id = auth.uid());

create policy "notifications_delete_own" on public.notifications
  for delete to authenticated using (user_id = auth.uid());

-- Security-definer Helfer zum kontrollierten Anlegen einer Benachrichtigung für
-- eine andere Person (Erwähnung/Freundschaftsanfrage), ohne dass normale
-- Nutzer:innen ein direktes Insert-Recht auf fremde Zeilen brauchen.
create function public.create_notification(
  p_user_id uuid,
  p_type text,
  p_actor_name text,
  p_actor_avatar_url text,
  p_link text,
  p_message text,
  p_recipient_name text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, type, actor_name, actor_avatar_url, link, message, recipient_name)
  values (p_user_id, p_type, p_actor_name, p_actor_avatar_url, p_link, p_message, p_recipient_name);
end;
$$;

grant execute on function public.create_notification(uuid, text, text, text, text, text, text) to authenticated;

-- Neue Chat-Nachrichten lösen automatisch eine Benachrichtigung für alle
-- anderen Teilnehmer:innen aus - unabhängig davon, ob die Nachricht über eine
-- Server Action oder direkt clientseitig eingefügt wurde.
create function public.notify_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  sender_owner uuid;
  sender_name text;
  sender_avatar text;
begin
  select owner_id, name, avatar_url into sender_owner, sender_name, sender_avatar
  from public.characters where id = new.character_id;

  insert into public.notifications (user_id, type, actor_name, actor_avatar_url, link, message, created_at, read_at)
  select distinct c.owner_id, 'chat_message', sender_name, sender_avatar,
    '/chats/' || new.chat_id, 'hat dir geschrieben', new.created_at, null::timestamptz
  from public.chat_participants cp
  join public.characters c on c.id = cp.character_id
  where cp.chat_id = new.chat_id and c.owner_id <> sender_owner
  on conflict (user_id, link) where (type = 'chat_message')
  do update set
    actor_name = excluded.actor_name,
    actor_avatar_url = excluded.actor_avatar_url,
    message = excluded.message,
    created_at = excluded.created_at,
    read_at = null;

  return new;
end;
$$;

create trigger on_message_notify
  after insert on public.messages
  for each row execute procedure public.notify_new_message();

alter publication supabase_realtime add table public.notifications;

-- ---------------------------------------------------------------------------
-- Web-Push-Abos für echte Browser-Benachrichtigungen
-- ---------------------------------------------------------------------------
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;

create policy "push_subscriptions_own" on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Zum Verschicken liest der Server die Abos der Zielperson und räumt tote auf. Beides geht nur mit
-- dem Geheimnis aus app_secrets ('cron', gleich der Umgebungsvariable CRON_SECRET).
create or replace function public.push_subscriptions_for(p_secret text, p_user_id uuid)
returns table(endpoint text, p256dh text, auth text)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not exists (select 1 from public.app_secrets a where a.key = 'cron' and a.value = p_secret) then
    raise exception 'Nicht erlaubt' using errcode = '42501';
  end if;
  return query
    select s.endpoint, s.p256dh, s.auth from public.push_subscriptions s where s.user_id = p_user_id;
end;
$$;

revoke all on function public.push_subscriptions_for(text, uuid) from public, anon;
grant execute on function public.push_subscriptions_for(text, uuid) to authenticated;

create or replace function public.delete_dead_push_subscription(p_secret text, p_endpoint text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.app_secrets a where a.key = 'cron' and a.value = p_secret) then
    raise exception 'Nicht erlaubt' using errcode = '42501';
  end if;
  delete from public.push_subscriptions s where s.endpoint = p_endpoint;
end;
$$;

revoke all on function public.delete_dead_push_subscription(text, text) from public, anon;
grant execute on function public.delete_dead_push_subscription(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Welt-Titelbilder (Supabase Storage)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('world-covers', 'world-covers', true, 10485760)
on conflict (id) do nothing;

create policy "world_covers_public_read" on storage.objects
  for select using (bucket_id = 'world-covers');

create policy "world_covers_authenticated_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'world-covers');

create policy "world_covers_authenticated_update" on storage.objects
  for update to authenticated using (bucket_id = 'world-covers');

create policy "world_covers_authenticated_delete" on storage.objects
  for delete to authenticated using (bucket_id = 'world-covers');
-- Migration: Nutzernamen (@handle) für Charaktere und Charakter-Follows (wie bei Instagram)
-- Auf dem bestehenden Live-Projekt im Supabase SQL Editor ausführen.

alter table public.characters add column if not exists username text;

alter table public.characters drop constraint if exists characters_username_format;
alter table public.characters add constraint characters_username_format
  check (username is null or username ~ '^[a-z0-9._]{3,30}$');

create unique index if not exists characters_username_unique_idx
  on public.characters (lower(username)) where username is not null;

create table if not exists public.character_follows (
  follower_id uuid not null references public.characters (id) on delete cascade,
  followed_id uuid not null references public.characters (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  constraint character_follows_not_self check (follower_id <> followed_id)
);

create index if not exists character_follows_followed_idx on public.character_follows (followed_id);

alter table public.character_follows enable row level security;

-- Sichtbar, sobald man den gefolgten Charakter selbst sehen darf (RLS von characters greift im Subselect).
create policy "character_follows_select" on public.character_follows
  for select to authenticated using (
    exists (select 1 from public.characters c where c.id = character_follows.followed_id)
  );

create policy "character_follows_insert_own" on public.character_follows
  for insert to authenticated with check (
    exists (
      select 1 from public.characters c
      where c.id = character_follows.follower_id and c.owner_id = auth.uid()
    )
    and exists (select 1 from public.characters c2 where c2.id = character_follows.followed_id)
  );

create policy "character_follows_delete_own" on public.character_follows
  for delete to authenticated using (
    exists (
      select 1 from public.characters c
      where c.id = character_follows.follower_id and c.owner_id = auth.uid()
    )
  );
-- Migration: Profil-Gestaltung pro Charakter (Schriftart, Akzentfarbe, Hintergrund) im Stil von Tumblr-Blogs
-- Auf dem bestehenden Live-Projekt im Supabase SQL Editor ausführen.

alter table public.characters add column if not exists theme_font text;
alter table public.characters add column if not exists theme_accent text;
alter table public.characters add column if not exists theme_bg text;

alter table public.characters drop constraint if exists characters_theme_format;
alter table public.characters add constraint characters_theme_format check (
  (theme_accent is null or theme_accent ~ '^#[0-9a-fA-F]{6}$')
  and (theme_bg is null or theme_bg ~ '^#[0-9a-fA-F]{6}$')
  and (theme_font is null or theme_font in ('sans', 'serif', 'playfair', 'lora', 'caveat', 'mono'))
);
-- Migration: Chat-Benachrichtigungen auch zwischen eigenen Charakteren
-- Vorher wurde nur benachrichtigt, wenn die Empfänger:in ein anderer Account war.
-- Jetzt bekommt jede:r Besitzer:in eine Benachrichtigung für jeden Teilnehmer-Charakter,
-- der nicht der sendende Charakter ist.

create or replace function public.notify_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  sender_owner uuid;
  sender_name text;
  sender_avatar text;
begin
  select owner_id, name, avatar_url into sender_owner, sender_name, sender_avatar
  from public.characters where id = new.character_id;

  insert into public.notifications (user_id, type, actor_name, actor_avatar_url, link, message, created_at, read_at)
  select distinct on (c.owner_id) c.owner_id, 'chat_message', sender_name, sender_avatar,
    '/chats/' || new.chat_id,
    case when c.owner_id <> sender_owner then 'hat dir geschrieben' else 'hat ' || c.name || ' geschrieben' end,
    new.created_at, null::timestamptz
  from public.chat_participants cp
  join public.characters c on c.id = cp.character_id
  where cp.chat_id = new.chat_id and cp.character_id <> new.character_id
  order by c.owner_id, (c.owner_id <> sender_owner) desc
  on conflict (user_id, link) where (type = 'chat_message')
  do update set
    actor_name = excluded.actor_name,
    actor_avatar_url = excluded.actor_avatar_url,
    message = excluded.message,
    created_at = excluded.created_at,
    read_at = null;

  return new;
end;
$$;
-- Migration: Chats löschen, Gruppenbild, Bilder in Nachrichten
-- Auf dem bestehenden Live-Projekt im Supabase SQL Editor ausführen.

alter table public.chats add column if not exists avatar_url text;
alter table public.messages add column if not exists image_url text;

-- Löschen: die Ersteller:in eines Chats, bei 1:1-Chats zusätzlich jede Teilnehmer:in.
drop policy if exists "chats_delete_own" on public.chats;
create policy "chats_delete_own" on public.chats
  for delete to authenticated using (
    created_by = auth.uid() or (not is_group and public.is_chat_participant(id))
  );

-- Bild-Uploads für Chat-Nachrichten
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-media', 'chat-media', true, 5242880)
on conflict (id) do nothing;

drop policy if exists "chat_media_public_read" on storage.objects;
create policy "chat_media_public_read" on storage.objects
  for select using (bucket_id = 'chat-media');

drop policy if exists "chat_media_authenticated_insert" on storage.objects;
create policy "chat_media_authenticated_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'chat-media');
-- Migration: Chat-Benachrichtigungen pro angeschriebenem Charakter
-- Nur Charaktere, die eine Nachricht bekommen, werden benachrichtigt
-- ("<Absender> hat dir eine Nachricht geschickt"). Der Link enthält den
-- Empfänger-Charakter (?as=), damit ein Klick auf die Benachrichtigung
-- automatisch zu diesem Charakter wechselt und den Chat öffnet.

alter table public.notifications add column if not exists recipient_name text;

-- Alte, uneindeutige Chat-Benachrichtigungen ("A hat B geschrieben") entfernen.
delete from public.notifications where type = 'chat_message';

create or replace function public.notify_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  sender_name text;
  sender_avatar text;
begin
  select name, avatar_url into sender_name, sender_avatar
  from public.characters where id = new.character_id;

  insert into public.notifications (user_id, type, actor_name, actor_avatar_url, link, message, recipient_name, created_at, read_at)
  select c.owner_id, 'chat_message', sender_name, sender_avatar,
    '/chats/' || new.chat_id || '?as=' || c.id,
    'hat dir eine Nachricht geschickt',
    c.name,
    new.created_at, null::timestamptz
  from public.chat_participants cp
  join public.characters c on c.id = cp.character_id
  where cp.chat_id = new.chat_id and cp.character_id <> new.character_id
  on conflict (user_id, link) where (type = 'chat_message')
  do update set
    actor_name = excluded.actor_name,
    actor_avatar_url = excluded.actor_avatar_url,
    message = excluded.message,
    recipient_name = excluded.recipient_name,
    created_at = excluded.created_at,
    read_at = null;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Storys & Highlights (siehe migration_stories_highlights.sql)
-- ---------------------------------------------------------------------------

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters (id) on delete cascade,
  image_url text,
  text_content text,
  bg text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint stories_has_content check (image_url is not null or coalesce(text_content, '') <> '')
);
create index if not exists stories_character_idx on public.stories (character_id, created_at desc);
create index if not exists stories_expires_idx on public.stories (expires_at);

create table if not exists public.highlights (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters (id) on delete cascade,
  title text not null,
  created_at timestamptz not null default now()
);
create index if not exists highlights_character_idx on public.highlights (character_id, created_at);

create table if not exists public.highlight_stories (
  highlight_id uuid not null references public.highlights (id) on delete cascade,
  story_id uuid not null references public.stories (id) on delete cascade,
  position int not null default 0,
  primary key (highlight_id, story_id)
);

alter table public.stories enable row level security;
alter table public.highlights enable row level security;
alter table public.highlight_stories enable row level security;

-- Sichtbar wie Beiträge: eigene, von Freund:innen oder aus gefolgten Welten.
drop policy if exists "stories_select" on public.stories;
create policy "stories_select" on public.stories
  for select to authenticated using (
    exists (
      select 1 from public.characters c
      where c.id = character_id and (c.owner_id = auth.uid() or public.is_friend_of(c.owner_id))
    )
    or public.is_followed_world_character(character_id)
  );
drop policy if exists "stories_insert_own" on public.stories;
create policy "stories_insert_own" on public.stories
  for insert to authenticated with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );
drop policy if exists "stories_delete_own" on public.stories;
create policy "stories_delete_own" on public.stories
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

drop policy if exists "highlights_select" on public.highlights;
create policy "highlights_select" on public.highlights
  for select to authenticated using (
    exists (
      select 1 from public.characters c
      where c.id = character_id and (c.owner_id = auth.uid() or public.is_friend_of(c.owner_id))
    )
    or public.is_followed_world_character(character_id)
  );
drop policy if exists "highlights_insert_own" on public.highlights;
create policy "highlights_insert_own" on public.highlights
  for insert to authenticated with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );
drop policy if exists "highlights_update_own" on public.highlights;
create policy "highlights_update_own" on public.highlights
  for update to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );
drop policy if exists "highlights_delete_own" on public.highlights;
create policy "highlights_delete_own" on public.highlights
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

drop policy if exists "highlight_stories_select" on public.highlight_stories;
create policy "highlight_stories_select" on public.highlight_stories
  for select to authenticated using (
    exists (select 1 from public.highlights h where h.id = highlight_id)
  );
drop policy if exists "highlight_stories_insert_own" on public.highlight_stories;
create policy "highlight_stories_insert_own" on public.highlight_stories
  for insert to authenticated with check (
    exists (
      select 1 from public.highlights h
      join public.characters c on c.id = h.character_id
      where h.id = highlight_id and c.owner_id = auth.uid()
    )
  );
drop policy if exists "highlight_stories_delete_own" on public.highlight_stories;
create policy "highlight_stories_delete_own" on public.highlight_stories
  for delete to authenticated using (
    exists (
      select 1 from public.highlights h
      join public.characters c on c.id = h.character_id
      where h.id = highlight_id and c.owner_id = auth.uid()
    )
  );

-- Frei platzierbare Texte auf Storys
alter table public.stories add column if not exists overlays jsonb;

-- Musik auf Storys
alter table public.stories add column if not exists audio_url text;
alter table public.stories add column if not exists audio_name text;

-- Fotos und Videos in Beiträgen, Videos in Storys
alter table public.posts add column if not exists media_url text;
alter table public.posts add column if not exists media_type text;
alter table public.stories add column if not exists video_url text;
alter table public.stories drop constraint if exists stories_has_content;
alter table public.stories add constraint stories_has_content
  check (image_url is not null or video_url is not null or coalesce(text_content, '') <> '');

insert into storage.buckets (id, name, public, file_size_limit)
values ('post-media', 'post-media', true, 52428800)
on conflict (id) do update set file_size_limit = 52428800;

drop policy if exists "post_media_public_read" on storage.objects;
create policy "post_media_public_read" on storage.objects
  for select using (bucket_id = 'post-media');

drop policy if exists "post_media_authenticated_insert" on storage.objects;
create policy "post_media_authenticated_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'post-media');

-- Soziale Funktionen (siehe migration_social_features.sql)

alter table public.posts add column if not exists media_urls text[];
alter table public.posts add column if not exists pinned boolean not null default false;
alter table public.posts add column if not exists publish_at timestamptz not null default now();
alter table public.posts add column if not exists story_post_id uuid references public.story_posts (id) on delete set null;
create index if not exists posts_publish_idx on public.posts (publish_at desc);

alter table public.comments add column if not exists parent_id uuid references public.comments (id) on delete cascade;

alter table public.messages add column if not exists reply_to_id uuid references public.messages (id) on delete set null;
alter table public.messages add column if not exists shared_post_id uuid references public.posts (id) on delete set null;
alter table public.messages add column if not exists story_id uuid references public.stories (id) on delete set null;

-- Gelesen-Haken: Teilnehmer:innen eines Chats dürfen die Lesezeitpunkte der anderen sehen.
drop policy if exists "chat_reads_select_participants" on public.chat_reads;
create policy "chat_reads_select_participants" on public.chat_reads
  for select to authenticated using (public.is_chat_participant(chat_id));

create table if not exists public.story_likes (
  story_id uuid not null references public.stories (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, character_id)
);
alter table public.story_likes enable row level security;

drop policy if exists "story_likes_select" on public.story_likes;
create policy "story_likes_select" on public.story_likes
  for select to authenticated using (exists (select 1 from public.stories s where s.id = story_id));
drop policy if exists "story_likes_insert_own" on public.story_likes;
create policy "story_likes_insert_own" on public.story_likes
  for insert to authenticated with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );
drop policy if exists "story_likes_delete_own" on public.story_likes;
create policy "story_likes_delete_own" on public.story_likes
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

-- Musik-Ausschnitt einer Story: Startzeit und Länge (Sekunden) innerhalb des Songs.
alter table public.stories add column if not exists audio_start real not null default 0;
alter table public.stories add column if not exists audio_length real;

-- ---------------------------------------------------------------------------
-- Szenen: Szenen mit Ort/Zeit, Kapitel, Erzähler-Einträge, "Wer ist dran?"

alter table public.story_posts
  add column if not exists location text,
  add column if not exists in_world_time text,
  add column if not exists turn_character_id uuid references public.characters (id) on delete set null,
  add column if not exists turn_set_at timestamptz,
  add column if not exists last_reminder_at timestamptz;

create index if not exists story_posts_location_idx on public.story_posts (world_id, location);
create index if not exists story_posts_turn_idx on public.story_posts (turn_character_id);

alter table public.story_entries
  add column if not exists kind text not null default 'entry',
  add column if not exists chapter_title text,
  add column if not exists chapter_summary text;

alter table public.story_entries drop constraint if exists story_entries_kind_check;
alter table public.story_entries
  add constraint story_entries_kind_check check (kind in ('entry', 'narrator', 'chapter'));

-- Die Autor:in einer Szene darf Ort/Zeit nachträglich ändern.
drop policy if exists "story_posts_update_author" on public.story_posts;
create policy "story_posts_update_author" on public.story_posts
  for update to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

-- Wer ist als Nächstes dran? Darf jede Person setzen, die in der Welt einen
-- Charakter hat (das Schreiben der Fortsetzung setzt es automatisch).
create or replace function public.set_story_turn(p_story_post_id uuid, p_character_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_world uuid;
begin
  select world_id into v_world from public.story_posts where id = p_story_post_id;
  if v_world is null then return; end if;
  if not exists (
    select 1 from public.characters c where c.owner_id = auth.uid() and c.world_id = v_world
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if p_character_id is not null and not exists (
    select 1 from public.characters c where c.id = p_character_id and c.world_id = v_world
  ) then
    raise exception 'Ungültiger Charakter';
  end if;
  update public.story_posts
    set turn_character_id = p_character_id, turn_set_at = now()
    where id = p_story_post_id;
end;
$$;

grant execute on function public.set_story_turn(uuid, uuid) to authenticated;

-- Erinnerungen sind auf eine alle 30 Minuten pro Szene begrenzt.
create or replace function public.touch_turn_reminder(p_story_post_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_world uuid;
  v_last timestamptz;
begin
  select world_id, last_reminder_at into v_world, v_last from public.story_posts where id = p_story_post_id;
  if v_world is null or not public.is_world_member(v_world) then return false; end if;
  if v_last is not null and v_last > now() - interval '30 minutes' then return false; end if;
  update public.story_posts set last_reminder_at = now() where id = p_story_post_id;
  return true;
end;
$$;

grant execute on function public.touch_turn_reminder(uuid) to authenticated;

-- Wiki: Alternativnamen für die automatische Verlinkung
alter table public.wiki_pages add column if not exists aliases text[] not null default '{}';

-- ---------------------------------------------------------------------------
-- Migration: Beziehungen mit Kategorie, Verlauf und Stammbaum-Rollen; Haus/Familie pro Charakter

alter table public.characters add column if not exists house text;

alter table public.character_relationships
  add column if not exists category text not null default 'sonstiges',
  add column if not exists family_role text,
  add column if not exists change_note text,
  add column if not exists updated_at timestamptz not null default now();

alter table public.character_relationships drop constraint if exists character_relationships_category_check;
alter table public.character_relationships
  add constraint character_relationships_category_check
  check (category in ('familie', 'liebe', 'freundschaft', 'rivalitaet', 'buendnis', 'sonstiges'));

alter table public.character_relationships drop constraint if exists character_relationships_family_role_check;
alter table public.character_relationships
  add constraint character_relationships_family_role_check
  check (family_role is null or family_role in ('eltern', 'partner', 'geschwister', 'verwandt'));

-- Bestehende Beziehungen anhand der Bezeichnung einer Kategorie zuordnen.
update public.character_relationships set category = case
  when type ilike any (array['%famil%', '%verwandt%', '%bruder%', '%schwester%', '%eltern%', '%vater%', '%mutter%', '%sohn%', '%tochter%']) then 'familie'
  when type ilike any (array['%lieb%', '%liiert%', '%partner%', '%ehe%', '%paar%', '%verlobt%']) then 'liebe'
  when type ilike any (array['%rival%', '%feind%', '%gegner%', '%hass%']) then 'rivalitaet'
  when type ilike any (array['%freund%', '%vertraut%']) then 'freundschaft'
  when type ilike any (array['%verb_ndet%', '%allianz%', '%b_ndnis%']) then 'buendnis'
  else 'sonstiges' end
where category = 'sonstiges';

create table if not exists public.relationship_history (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.character_relationships (id) on delete cascade,
  world_id uuid not null references public.worlds (id) on delete cascade,
  type text not null,
  category text not null,
  color text not null,
  label text,
  note text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists relationship_history_rel_idx on public.relationship_history (relationship_id, created_at);

alter table public.relationship_history enable row level security;

drop policy if exists "relationship_history_select_member" on public.relationship_history;
create policy "relationship_history_select_member" on public.relationship_history
  for select to authenticated using (public.is_world_member(world_id));

-- Jede Änderung von Art/Kategorie/Farbe/Notiz wird automatisch im Verlauf festgehalten.
create or replace function public.log_relationship_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.relationship_history (relationship_id, world_id, type, category, color, label, note, created_by)
    values (new.id, new.world_id, new.type, new.category, new.color, new.label, null, auth.uid());
  elsif new.type is distinct from old.type
     or new.category is distinct from old.category
     or new.color is distinct from old.color
     or new.label is distinct from old.label then
    insert into public.relationship_history (relationship_id, world_id, type, category, color, label, note, created_by)
    values (new.id, new.world_id, new.type, new.category, new.color, new.label, new.change_note, auth.uid());
    new.change_note := null;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists relationship_history_ins on public.character_relationships;
create trigger relationship_history_ins after insert on public.character_relationships
  for each row execute procedure public.log_relationship_change();

drop trigger if exists relationship_history_upd on public.character_relationships;
create trigger relationship_history_upd before update on public.character_relationships
  for each row execute procedure public.log_relationship_change();

-- Anfangsstand für bestehende Beziehungen.
insert into public.relationship_history (relationship_id, world_id, type, category, color, label, created_by, created_at)
select r.id, r.world_id, r.type, r.category, r.color, r.label, r.created_by, r.created_at
from public.character_relationships r
where not exists (select 1 from public.relationship_history h where h.relationship_id = r.id);

-- Ändern dürfen: Ersteller:in, Welt-Owner und die Besitzer:innen der beiden Charaktere.
drop policy if exists "character_relationships_update_involved" on public.character_relationships;
create policy "character_relationships_update_involved" on public.character_relationships
  for update to authenticated using (
    created_by = auth.uid()
    or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
    or exists (
      select 1 from public.characters c
      where c.id in (character_a_id, character_b_id) and c.owner_id = auth.uid()
    )
  );


-- ---------------------------------------------------------------------------
-- Migration: Stille Chats und @-Erwähnungen in Chat-Nachrichten

alter table public.chat_participants add column if not exists muted boolean not null default false;

-- Die eigene Teilnahme (Charakter gehört mir) darf stumm geschaltet werden.
drop policy if exists "chat_participants_update_own" on public.chat_participants;
create policy "chat_participants_update_own" on public.chat_participants
  for update to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );

-- Stumme Chats melden sich nur, wenn der Charakter per @[Name](id) erwähnt wird.
create or replace function public.notify_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  sender_name text;
  sender_avatar text;
begin
  select name, avatar_url into sender_name, sender_avatar
  from public.characters where id = new.character_id;

  insert into public.notifications (user_id, type, actor_name, actor_avatar_url, link, message, recipient_name, created_at, read_at)
  select c.owner_id, 'chat_message', sender_name, sender_avatar,
    '/chats/' || new.chat_id || '?as=' || c.id,
    case when position('(' || c.id::text || ')' in new.content) > 0
      then 'hat dich in einer Nachricht erwähnt' else 'hat dir eine Nachricht geschickt' end,
    c.name,
    new.created_at, null::timestamptz
  from public.chat_participants cp
  join public.characters c on c.id = cp.character_id
  where cp.chat_id = new.chat_id and cp.character_id <> new.character_id
    and (not cp.muted or position('(' || c.id::text || ')' in new.content) > 0)
  on conflict (user_id, link) where (type = 'chat_message')
  do update set
    actor_name = excluded.actor_name,
    actor_avatar_url = excluded.actor_avatar_url,
    message = excluded.message,
    recipient_name = excluded.recipient_name,
    created_at = excluded.created_at,
    read_at = null;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Migration: Charaktere in Beiträgen markieren (wie bei Instagram)

create table if not exists public.post_tags (
  post_id uuid not null references public.posts (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  primary key (post_id, character_id)
);

create index if not exists post_tags_character_idx on public.post_tags (character_id);

alter table public.post_tags enable row level security;

drop policy if exists "post_tags_select" on public.post_tags;
create policy "post_tags_select" on public.post_tags
  for select to authenticated using (exists (select 1 from public.posts p where p.id = post_id));

drop policy if exists "post_tags_insert_author" on public.post_tags;
create policy "post_tags_insert_author" on public.post_tags
  for insert to authenticated with check (
    exists (
      select 1 from public.posts p
      join public.characters c on c.id = p.character_id
      where p.id = post_id and c.owner_id = auth.uid()
    )
  );

drop policy if exists "post_tags_delete_author" on public.post_tags;
create policy "post_tags_delete_author" on public.post_tags
  for delete to authenticated using (
    exists (
      select 1 from public.posts p
      join public.characters c on c.id = p.character_id
      where p.id = post_id and c.owner_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- Migration: Story-Sticker (Umfrage, Fragen-Box, Countdown)

alter table public.stories add column if not exists stickers jsonb;

create table if not exists public.story_sticker_votes (
  story_id uuid not null references public.stories (id) on delete cascade,
  sticker_id text not null,
  character_id uuid not null references public.characters (id) on delete cascade,
  option_idx integer not null check (option_idx between 0 and 3),
  created_at timestamptz not null default now(),
  primary key (story_id, sticker_id, character_id)
);

create table if not exists public.story_sticker_answers (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories (id) on delete cascade,
  sticker_id text not null,
  character_id uuid not null references public.characters (id) on delete cascade,
  text text not null check (char_length(text) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists story_sticker_answers_story_idx on public.story_sticker_answers (story_id);

alter table public.story_sticker_votes enable row level security;
alter table public.story_sticker_answers enable row level security;

-- Stimmen: sichtbar, sobald die Story sichtbar ist; abgeben darf man mit einem eigenen Charakter.
drop policy if exists "story_sticker_votes_select" on public.story_sticker_votes;
create policy "story_sticker_votes_select" on public.story_sticker_votes
  for select to authenticated using (exists (select 1 from public.stories s where s.id = story_id));

drop policy if exists "story_sticker_votes_insert" on public.story_sticker_votes;
create policy "story_sticker_votes_insert" on public.story_sticker_votes
  for insert to authenticated with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
    and exists (select 1 from public.stories s where s.id = story_id)
  );

-- Antworten: nur die Story-Besitzer:in und die Antwortende selbst sehen sie.
drop policy if exists "story_sticker_answers_select" on public.story_sticker_answers;
create policy "story_sticker_answers_select" on public.story_sticker_answers
  for select to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
    or exists (
      select 1 from public.stories s join public.characters c on c.id = s.character_id
      where s.id = story_id and c.owner_id = auth.uid()
    )
  );

drop policy if exists "story_sticker_answers_insert" on public.story_sticker_answers;
create policy "story_sticker_answers_insert" on public.story_sticker_answers
  for insert to authenticated with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
    and exists (select 1 from public.stories s where s.id = story_id)
  );

-- Storys nur mit Stickern erlauben
alter table public.stories drop constraint if exists stories_has_content;
alter table public.stories add constraint stories_has_content check (image_url is not null or video_url is not null or coalesce(text_content, '') <> '' or overlays is not null or stickers is not null);

-- ---------------------------------------------------------------------------
-- Migration: Benachrichtigungs-Einstellungen (pro Welt/Charakter stumm, Nicht stören, tägliche Zusammenfassung)

create table if not exists public.notification_prefs (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  dnd_enabled boolean not null default false,
  dnd_start text not null default '22:00',
  dnd_end text not null default '08:00',
  timezone text not null default 'Europe/Berlin',
  digest_enabled boolean not null default false,
  digest_only boolean not null default false,
  digest_last_sent_at timestamptz,
  muted_world_ids uuid[] not null default '{}',
  muted_character_ids uuid[] not null default '{}',
  muted_notification_types text[] not null default '{}',
  updated_at timestamptz not null default now()
);

alter table public.notification_prefs enable row level security;

drop policy if exists "notification_prefs_own" on public.notification_prefs;
create policy "notification_prefs_own" on public.notification_prefs
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Für den Push-Versand (Server): Einstellungen der Empfänger:in lesen, ohne dass RLS im Weg ist.
create or replace function public.notification_prefs_for(p_secret text, p_user_id uuid)
returns setof public.notification_prefs
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not exists (select 1 from public.app_secrets a where a.key = 'cron' and a.value = p_secret) then
    raise exception 'Nicht erlaubt' using errcode = '42501';
  end if;
  return query select * from public.notification_prefs n where n.user_id = p_user_id;
end;
$$;

revoke all on function public.notification_prefs_for(text, uuid) from public, anon;
grant execute on function public.notification_prefs_for(text, uuid) to authenticated;

-- Geheimnisse (nur über security-definer-Funktionen lesbar; keine Policy = kein direkter Zugriff).
create table if not exists public.app_secrets (
  key text primary key,
  value text not null
);
alter table public.app_secrets enable row level security;

-- Szenen: Erzähler:in, Szene bearbeiten/löschen

alter table public.story_posts
  add column if not exists narrator boolean not null default false;

drop policy if exists "story_posts_delete_author" on public.story_posts;
create policy "story_posts_delete_author" on public.story_posts
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
    or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
  );

-- Wiki-Startseite der Welt (Baukasten aus Bausteinen), von Besitzer:in/Admins gepflegt; null = keine eigene Startseite
alter table public.worlds add column if not exists wiki_home jsonb;
alter table public.worlds drop constraint if exists worlds_wiki_home_size;
alter table public.worlds add constraint worlds_wiki_home_size check (wiki_home is null or pg_column_size(wiki_home) <= 120000);

notify pgrst, 'reload schema';

-- Push-Abos: Gerät gehört dem angemeldeten Konto
create or replace function public.claim_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Nicht angemeldet';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;

grant execute on function public.claim_push_subscription(text, text, text) to authenticated;

-- Wiki-Startseite der Welt (Baukasten aus Bausteinen), von Besitzer:in/Admins gepflegt; null = keine eigene Startseite
alter table public.worlds add column if not exists wiki_home jsonb;
alter table public.worlds drop constraint if exists worlds_wiki_home_size;
alter table public.worlds add constraint worlds_wiki_home_size check (wiki_home is null or pg_column_size(wiki_home) <= 120000);

notify pgrst, 'reload schema';

-- KI-Zusammenfassung pro Szene
alter table public.story_posts
  add column if not exists ai_summary text,
  add column if not exists ai_summary_count integer;

-- Jedes Mitglied der Welt darf die Zusammenfassung speichern (die Tabelle selbst erlaubt Updates nur der Autor:in).
create or replace function public.set_story_summary(p_story_post_id uuid, p_summary text, p_count integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.story_posts sp
    where sp.id = p_story_post_id and public.is_world_member(sp.world_id)
  ) then
    raise exception 'Nicht erlaubt';
  end if;
  update public.story_posts
    set ai_summary = left(p_summary, 2000), ai_summary_count = p_count
    where id = p_story_post_id;
end;
$$;

grant execute on function public.set_story_summary(uuid, text, integer) to authenticated;

-- Wiki-Startseite der Welt (Baukasten aus Bausteinen), von Besitzer:in/Admins gepflegt; null = keine eigene Startseite
alter table public.worlds add column if not exists wiki_home jsonb;
alter table public.worlds drop constraint if exists worlds_wiki_home_size;
alter table public.worlds add constraint worlds_wiki_home_size check (wiki_home is null or pg_column_size(wiki_home) <= 120000);

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- "Redaktion": Out-of-Character-Bereich für Account-Posts, Diskussionen und Umfragen
-- (Autor:in ist der Login-Account selbst, nicht ein Charakter) - welt-unabhängig,
-- sichtbar für die Autor:in und ihre akzeptierten Freund:innen (wie posts_select_own_or_friends,
-- aber auf Profil- statt Charakter-Ebene).

create table public.redaktion_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  content text not null default '',
  image_url text,
  tags text[] not null default '{}',
  -- Umfrage-Konfiguration; poll_options.count() = 0 bedeutet "keine Umfrage, nur Diskussion".
  poll_multi_select boolean not null default false,
  poll_show_voters boolean not null default false,
  poll_character_mode boolean not null default false,
  poll_closes_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create index redaktion_posts_author_idx on public.redaktion_posts (author_id);

alter table public.redaktion_posts enable row level security;

create policy "redaktion_posts_select_own_or_friends" on public.redaktion_posts
  for select to authenticated using (author_id = auth.uid() or public.is_friend_of(author_id));

create policy "redaktion_posts_insert_own" on public.redaktion_posts
  for insert to authenticated with check (author_id = auth.uid());

create policy "redaktion_posts_update_own" on public.redaktion_posts
  for update to authenticated using (author_id = auth.uid());

create policy "redaktion_posts_delete_own" on public.redaktion_posts
  for delete to authenticated using (author_id = auth.uid());

create table public.redaktion_poll_options (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.redaktion_posts (id) on delete cascade,
  label text not null,
  -- Bei Charakter-Umfragen (poll_character_mode) zeigt das auf den gewählten Charakter,
  -- statt den Namen als freien Text zu speichern - bleibt so aktuell, falls er umbenannt wird.
  character_id uuid references public.characters (id) on delete cascade,
  position int not null default 0
);

create index redaktion_poll_options_post_idx on public.redaktion_poll_options (post_id);

alter table public.redaktion_poll_options enable row level security;

create policy "redaktion_poll_options_select_if_post_visible" on public.redaktion_poll_options
  for select to authenticated using (
    exists (
      select 1 from public.redaktion_posts p
      where p.id = post_id and (p.author_id = auth.uid() or public.is_friend_of(p.author_id))
    )
  );

create policy "redaktion_poll_options_manage_own_post" on public.redaktion_poll_options
  for all to authenticated using (
    exists (select 1 from public.redaktion_posts p where p.id = post_id and p.author_id = auth.uid())
  ) with check (
    exists (select 1 from public.redaktion_posts p where p.id = post_id and p.author_id = auth.uid())
  );

create table public.redaktion_poll_votes (
  id uuid primary key default gen_random_uuid(),
  option_id uuid not null references public.redaktion_poll_options (id) on delete cascade,
  voter_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (option_id, voter_id)
);

create index redaktion_poll_votes_option_idx on public.redaktion_poll_votes (option_id);
create index redaktion_poll_votes_voter_idx on public.redaktion_poll_votes (voter_id);

alter table public.redaktion_poll_votes enable row level security;

create policy "redaktion_poll_votes_select_if_post_visible" on public.redaktion_poll_votes
  for select to authenticated using (
    exists (
      select 1 from public.redaktion_poll_options o
      join public.redaktion_posts p on p.id = o.post_id
      where o.id = option_id and (p.author_id = auth.uid() or public.is_friend_of(p.author_id))
    )
  );

create policy "redaktion_poll_votes_insert_own" on public.redaktion_poll_votes
  for insert to authenticated with check (
    voter_id = auth.uid()
    and exists (
      select 1 from public.redaktion_poll_options o
      join public.redaktion_posts p on p.id = o.post_id
      where o.id = option_id and (p.author_id = auth.uid() or public.is_friend_of(p.author_id))
    )
  );

create policy "redaktion_poll_votes_delete_own" on public.redaktion_poll_votes
  for delete to authenticated using (voter_id = auth.uid());

create table public.redaktion_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.redaktion_posts (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  content text not null,
  parent_id uuid references public.redaktion_comments (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create index redaktion_comments_post_idx on public.redaktion_comments (post_id);

alter table public.redaktion_comments enable row level security;

create policy "redaktion_comments_select_if_post_visible" on public.redaktion_comments
  for select to authenticated using (
    exists (
      select 1 from public.redaktion_posts p
      where p.id = post_id and (p.author_id = auth.uid() or public.is_friend_of(p.author_id))
    )
  );

create policy "redaktion_comments_insert_if_post_visible" on public.redaktion_comments
  for insert to authenticated with check (
    author_id = auth.uid()
    and exists (
      select 1 from public.redaktion_posts p
      where p.id = post_id and (p.author_id = auth.uid() or public.is_friend_of(p.author_id))
    )
  );

create policy "redaktion_comments_update_own" on public.redaktion_comments
  for update to authenticated using (author_id = auth.uid());

create policy "redaktion_comments_delete_own" on public.redaktion_comments
  for delete to authenticated using (author_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Erlaubt der Besitzerin/dem Besitzer eines Beitrags, Kommentare von frei erfundenen "Profilen"
-- (nur Name + Avatar, nicht an einen echten Charakter gebunden) zu posten - z.B. damit ein Beitrag
-- aussieht, als wären mehrere Personen beteiligt. Nur für eigene Beiträge möglich; für alle anderen
-- Betrachter:innen sind diese Kommentare nicht von echten zu unterscheiden.
alter table public.comments
  alter column character_id drop not null,
  add column fake_author_id uuid references public.profiles (id) on delete cascade,
  add column fake_name text,
  add column fake_avatar_url text;

alter table public.comments
  add constraint comments_author_check check (
    (character_id is not null and fake_author_id is null and fake_name is null)
    or
    (character_id is null and fake_author_id is not null and fake_name is not null)
  );

create index comments_fake_author_idx on public.comments (fake_author_id);

drop policy "comments_insert_own_character" on public.comments;
create policy "comments_insert_own_character" on public.comments
  for insert to authenticated with check (
    (
      character_id is not null
      and exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
      and exists (
        select 1 from public.posts p
        join public.characters pc on pc.id = p.character_id
        where p.id = post_id and (pc.owner_id = auth.uid() or public.is_friend_of(pc.owner_id))
      )
    )
    or
    (
      character_id is null
      and fake_author_id = auth.uid()
      and exists (
        select 1 from public.posts p
        join public.characters pc on pc.id = p.character_id
        where p.id = post_id and pc.owner_id = auth.uid()
      )
    )
  );

drop policy "comments_delete_own" on public.comments;
create policy "comments_delete_own" on public.comments
  for delete to authenticated using (
    (character_id is not null and exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid()))
    or fake_author_id = auth.uid()
  );

drop policy "comments_update_own" on public.comments;
create policy "comments_update_own" on public.comments
  for update to authenticated using (
    (character_id is not null and exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid()))
    or fake_author_id = auth.uid()
  ) with check (
    (character_id is not null and exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid()))
    or fake_author_id = auth.uid()
  );

-- Redaktion-Beiträge sollen dieselben Beitragsarten wie der normale Feed unterstützen (Text,
-- Foto/Video mit mehreren Fotos, Verlinkung einer Story) statt nur ein einzelnes Bild.
alter table public.redaktion_posts rename column image_url to media_url;

alter table public.redaktion_posts
  add column media_type text check (media_type in ('image', 'video')),
  add column media_urls text[],
  add column story_post_id uuid references public.story_posts (id) on delete set null;

-- NPC-Kommentare sollen nicht nur auf eigenen Beiträgen möglich sein, sondern überall dort, wo man
-- auch "echt" (mit einem Charakter) kommentieren könnte - also auch auf Beiträgen von Freund:innen.
drop policy "comments_insert_own_character" on public.comments;
create policy "comments_insert_own_character" on public.comments
  for insert to authenticated with check (
    (
      character_id is not null
      and exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
      and exists (
        select 1 from public.posts p
        join public.characters pc on pc.id = p.character_id
        where p.id = post_id and (pc.owner_id = auth.uid() or public.is_friend_of(pc.owner_id))
      )
    )
    or
    (
      character_id is null
      and fake_author_id = auth.uid()
      and exists (
        select 1 from public.posts p
        join public.characters pc on pc.id = p.character_id
        where p.id = post_id and (pc.owner_id = auth.uid() or public.is_friend_of(pc.owner_id))
      )
    )
  );

-- Der alte characters_theme_format-Constraint erlaubte nur die ursprünglichen 6 Schriftarten per
-- fester Liste und brach beim Speichern, sobald jemand eine seither hinzugefügte Schriftart wählte.
-- Jetzt wird nur noch das allgemeine Format geprüft (siehe PROFILE_FONTS-ids in profile-theme.ts),
-- damit neue Schriftarten künftig ohne DB-Migration nutzbar sind.
alter table public.characters drop constraint if exists characters_theme_format;
alter table public.characters add constraint characters_theme_format check (
  (theme_accent is null or theme_accent ~ '^#[0-9a-fA-F]{6}$')
  and (theme_bg is null or theme_bg ~ '^#[0-9a-fA-F]{6}$')
  and (theme_font is null or theme_font ~ '^[a-zA-Z0-9]{1,40}$')
);

-- ---------------------------------------------------------------------------
-- Redaktions-Profil: Banner, Bio, Status-Zeile, eigene Felder, Farben/Schrift und angeheftete Beiträge.
-- Eine Zeile pro Account (nicht pro Charakter); sichtbar für die Person selbst und ihre akzeptierten Freund:innen.
create table if not exists public.redaktion_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  bio text,
  status_text text,
  banner_url text,
  theme_font text,
  theme_accent text,
  theme_bg text,
  -- [{ "icon": "📚", "title": "Lieblingsbuch", "text": "..." }, ...]
  custom_fields jsonb not null default '[]'::jsonb,
  pinned_post_ids uuid[] not null default '{}',
  updated_at timestamptz not null default now(),
  constraint redaktion_profiles_theme_format check (
    (theme_accent is null or theme_accent ~ '^#[0-9a-fA-F]{6}$')
    and (theme_bg is null or theme_bg ~ '^#[0-9a-fA-F]{6}$')
    and (theme_font is null or theme_font ~ '^[a-zA-Z0-9]{1,40}$')
  ),
  constraint redaktion_profiles_limits check (
    char_length(coalesce(bio, '')) <= 600
    and char_length(coalesce(status_text, '')) <= 80
    and jsonb_typeof(custom_fields) = 'array'
    and jsonb_array_length(custom_fields) <= 12
    and cardinality(pinned_post_ids) <= 3
  )
);

alter table public.redaktion_profiles enable row level security;

drop policy if exists "redaktion_profiles_select_own_or_friends" on public.redaktion_profiles;
create policy "redaktion_profiles_select_own_or_friends" on public.redaktion_profiles
  for select to authenticated using (user_id = auth.uid() or public.is_friend_of(user_id));

drop policy if exists "redaktion_profiles_insert_own" on public.redaktion_profiles;
create policy "redaktion_profiles_insert_own" on public.redaktion_profiles
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "redaktion_profiles_update_own" on public.redaktion_profiles;
create policy "redaktion_profiles_update_own" on public.redaktion_profiles
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());


-- ---------------------------------------------------------------------------
-- Redaktions-Chat: Chats zwischen Accounts (nicht zwischen Charakteren), unabhängig von Welt und Rollenspiel.
create table if not exists public.account_chats (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.account_chat_participants (
  chat_id uuid not null references public.account_chats (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  muted boolean not null default false,
  primary key (chat_id, user_id)
);

create index if not exists account_chat_participants_user_idx on public.account_chat_participants (user_id);

create table if not exists public.account_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.account_chats (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  content text not null check (char_length(content) between 1 and 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create index if not exists account_messages_chat_idx on public.account_messages (chat_id, created_at);

-- Security-definer-Helfer, damit die Policies nicht rekursiv auf account_chat_participants zugreifen.
create or replace function public.is_account_chat_member(p_chat_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.account_chat_participants p
    where p.chat_id = p_chat_id and p.user_id = auth.uid()
  );
$$;

alter table public.account_chats enable row level security;
alter table public.account_chat_participants enable row level security;
alter table public.account_messages enable row level security;

drop policy if exists "account_chats_select_member" on public.account_chats;
create policy "account_chats_select_member" on public.account_chats
  for select to authenticated using (public.is_account_chat_member(id));

drop policy if exists "account_chat_participants_select_member" on public.account_chat_participants;
create policy "account_chat_participants_select_member" on public.account_chat_participants
  for select to authenticated using (public.is_account_chat_member(chat_id));

drop policy if exists "account_chat_participants_update_own" on public.account_chat_participants;
create policy "account_chat_participants_update_own" on public.account_chat_participants
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "account_messages_select_member" on public.account_messages;
create policy "account_messages_select_member" on public.account_messages
  for select to authenticated using (public.is_account_chat_member(chat_id));

drop policy if exists "account_messages_insert_member" on public.account_messages;
create policy "account_messages_insert_member" on public.account_messages
  for insert to authenticated with check (sender_id = auth.uid() and public.is_account_chat_member(chat_id));

drop policy if exists "account_messages_update_own" on public.account_messages;
create policy "account_messages_update_own" on public.account_messages
  for update to authenticated using (sender_id = auth.uid()) with check (sender_id = auth.uid());

drop policy if exists "account_messages_delete_own" on public.account_messages;
create policy "account_messages_delete_own" on public.account_messages
  for delete to authenticated using (sender_id = auth.uid());

-- Startet (oder findet) den 1:1-Chat mit einer befreundeten Person.
create or replace function public.start_account_chat(p_other uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_chat uuid;
begin
  if v_me is null then
    raise exception 'Nicht angemeldet.';
  end if;
  if p_other is null or p_other = v_me then
    raise exception 'Ungültige Person.';
  end if;
  if not public.is_friend_of(p_other) then
    raise exception 'Nur mit Freund:innen möglich.';
  end if;

  select c.id into v_chat
  from public.account_chats c
  where exists (select 1 from public.account_chat_participants a where a.chat_id = c.id and a.user_id = v_me)
    and exists (select 1 from public.account_chat_participants b where b.chat_id = c.id and b.user_id = p_other)
    and (select count(*) from public.account_chat_participants x where x.chat_id = c.id) = 2
  limit 1;

  if v_chat is null then
    insert into public.account_chats (created_by) values (v_me) returning id into v_chat;
    insert into public.account_chat_participants (chat_id, user_id) values (v_chat, v_me), (v_chat, p_other);
  end if;

  return v_chat;
end;
$$;

grant execute on function public.start_account_chat(uuid) to authenticated;

alter publication supabase_realtime add table public.account_messages;
alter publication supabase_realtime add table public.account_chat_participants;


-- ---------------------------------------------------------------------------
-- Eigene Chat-Farben: Hauptfarbe, Akzent und Hintergrund pro Person und Chat (Rollenspiel- und Redaktions-Chats).
create table if not exists public.chat_themes (
  user_id uuid not null references public.profiles (id) on delete cascade,
  chat_kind text not null check (chat_kind in ('account', 'rp')),
  chat_id uuid not null,
  main text,
  accent text,
  bg text,
  updated_at timestamptz not null default now(),
  primary key (user_id, chat_kind, chat_id),
  constraint chat_themes_hex check (
    (main is null or main ~ '^#[0-9a-fA-F]{6}$')
    and (accent is null or accent ~ '^#[0-9a-fA-F]{6}$')
    and (bg is null or bg ~ '^#[0-9a-fA-F]{6}$')
  )
);

alter table public.chat_themes enable row level security;

drop policy if exists "chat_themes_own" on public.chat_themes;
create policy "chat_themes_own" on public.chat_themes
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());


-- ---------------------------------------------------------------------------
-- Likes und Emoji-Reaktionen auf Redaktions-Beiträge (pro Account, nicht pro Charakter).
create table if not exists public.redaktion_reactions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.redaktion_posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  unique (post_id, user_id, emoji)
);

create index if not exists redaktion_reactions_post_idx on public.redaktion_reactions (post_id);

alter table public.redaktion_reactions enable row level security;

drop policy if exists "redaktion_reactions_select_if_post_visible" on public.redaktion_reactions;
create policy "redaktion_reactions_select_if_post_visible" on public.redaktion_reactions
  for select to authenticated using (
    exists (
      select 1 from public.redaktion_posts p
      where p.id = post_id and (p.author_id = auth.uid() or public.is_friend_of(p.author_id))
    )
  );

drop policy if exists "redaktion_reactions_insert_own" on public.redaktion_reactions;
create policy "redaktion_reactions_insert_own" on public.redaktion_reactions
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.redaktion_posts p
      where p.id = post_id and (p.author_id = auth.uid() or public.is_friend_of(p.author_id))
    )
  );

drop policy if exists "redaktion_reactions_delete_own" on public.redaktion_reactions;
create policy "redaktion_reactions_delete_own" on public.redaktion_reactions
  for delete to authenticated using (user_id = auth.uid());


-- ---------------------------------------------------------------------------
-- Charakterprofil im Stil des Redaktions-Profils: Banner, Status-Zeile und eigene Felder.
alter table public.characters add column if not exists banner_url text;
alter table public.characters add column if not exists status_text text;
alter table public.characters add column if not exists custom_fields jsonb not null default '[]'::jsonb;

alter table public.characters drop constraint if exists characters_profile_limits;
alter table public.characters add constraint characters_profile_limits check (
  char_length(coalesce(status_text, '')) <= 80
  and jsonb_typeof(custom_fields) = 'array'
  and jsonb_array_length(custom_fields) <= 12
);


-- ---------------------------------------------------------------------------
-- Eigene Emojis pro Welt (wie Discord-Server-Emojis): Mitglieder laden Bilder hoch und nutzen sie als :name: in Texten.
create table if not exists public.custom_emojis (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9_]{2,32}$'),
  image_url text not null,
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create unique index if not exists custom_emojis_world_name_idx on public.custom_emojis (world_id, name);

alter table public.custom_emojis enable row level security;

drop policy if exists "custom_emojis_select_member" on public.custom_emojis;
create policy "custom_emojis_select_member" on public.custom_emojis
  for select to authenticated using (public.is_world_member(world_id));

drop policy if exists "custom_emojis_insert_member" on public.custom_emojis;
create policy "custom_emojis_insert_member" on public.custom_emojis
  for insert to authenticated with check (created_by = auth.uid() and public.is_world_member(world_id));

drop policy if exists "custom_emojis_delete_own_or_world_owner" on public.custom_emojis;
create policy "custom_emojis_delete_own_or_world_owner" on public.custom_emojis
  for delete to authenticated using (
    created_by = auth.uid()
    or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
  );


-- ---------------------------------------------------------------------------
-- Badges: eigene/verliehene Badges pro Welt (badge_defs) und alle vergebenen Badges (badge_awards).
-- badge_key: 'auto:<schlüssel>' (automatische Erfolge eines Charakters), 'account:<schlüssel>' (Redaktions-Abzeichen eines Accounts),
-- 'custom:<def-id>' (von Mitgliedern gestaltete bzw. von der Spielleitung verliehene Badges).
create table if not exists public.badge_defs (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 40),
  description text check (char_length(coalesce(description, '')) <= 200),
  icon text not null check (char_length(icon) between 1 and 40),
  color text not null default '#96565d' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists badge_defs_world_idx on public.badge_defs (world_id);

create table if not exists public.badge_awards (
  id uuid primary key default gen_random_uuid(),
  badge_key text not null,
  character_id uuid references public.characters (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete cascade,
  def_id uuid references public.badge_defs (id) on delete cascade,
  awarded_by uuid references public.profiles (id) on delete set null,
  awarded_at timestamptz not null default now(),
  constraint badge_awards_one_recipient check ((character_id is not null) <> (user_id is not null))
);

create unique index if not exists badge_awards_character_key_idx on public.badge_awards (badge_key, character_id) where character_id is not null;
create unique index if not exists badge_awards_user_key_idx on public.badge_awards (badge_key, user_id) where user_id is not null;
create index if not exists badge_awards_character_idx on public.badge_awards (character_id);
create index if not exists badge_awards_user_idx on public.badge_awards (user_id);

alter table public.characters add column if not exists featured_badge_id uuid references public.badge_awards (id) on delete set null;
alter table public.profiles add column if not exists featured_badge_id uuid references public.badge_awards (id) on delete set null;

alter table public.badge_defs enable row level security;
alter table public.badge_awards enable row level security;

drop policy if exists "badge_defs_select_member" on public.badge_defs;
create policy "badge_defs_select_member" on public.badge_defs
  for select to authenticated using (public.is_world_member(world_id));

drop policy if exists "badge_defs_insert_member" on public.badge_defs;
create policy "badge_defs_insert_member" on public.badge_defs
  for insert to authenticated with check (created_by = auth.uid() and public.is_world_member(world_id));

drop policy if exists "badge_defs_update_own" on public.badge_defs;
create policy "badge_defs_update_own" on public.badge_defs
  for update to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());

drop policy if exists "badge_defs_delete_own_or_world_owner" on public.badge_defs;
create policy "badge_defs_delete_own_or_world_owner" on public.badge_defs
  for delete to authenticated using (
    created_by = auth.uid()
    or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
  );

drop policy if exists "badge_awards_select_visible" on public.badge_awards;
create policy "badge_awards_select_visible" on public.badge_awards
  for select to authenticated using (
    (character_id is not null and exists (
      select 1 from public.characters c where c.id = character_id and public.is_world_member(c.world_id)
    ))
    or (user_id is not null and (user_id = auth.uid() or public.is_friend_of(user_id)))
  );

drop policy if exists "badge_awards_insert" on public.badge_awards;
create policy "badge_awards_insert" on public.badge_awards
  for insert to authenticated with check (
    (badge_key like 'auto:%' and character_id is not null and awarded_by is null and exists (
      select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid()
    ))
    or (badge_key like 'account:%' and user_id = auth.uid() and awarded_by is null)
    or (badge_key like 'custom:%' and character_id is not null and def_id is not null and awarded_by = auth.uid() and exists (
      select 1
      from public.badge_defs d
      join public.characters c on c.world_id = d.world_id
      where d.id = def_id and c.id = character_id
        and (d.created_by = auth.uid() or exists (select 1 from public.worlds w where w.id = d.world_id and w.created_by = auth.uid()))
    ))
  );

drop policy if exists "badge_awards_delete" on public.badge_awards;
create policy "badge_awards_delete" on public.badge_awards
  for delete to authenticated using (
    awarded_by = auth.uid()
    or user_id = auth.uid()
    or exists (
      select 1 from public.characters c
      left join public.worlds w on w.id = c.world_id
      where c.id = character_id and (c.owner_id = auth.uid() or w.created_by = auth.uid())
    )
  );


-- Redaktions-Reaktionen dürfen auch eigene Emojis (:name:) sein; dafür reicht die alte Grenze von 16 Zeichen nicht.
alter table public.redaktion_reactions drop constraint if exists redaktion_reactions_emoji_check;
alter table public.redaktion_reactions
  add constraint redaktion_reactions_emoji_check check (char_length(emoji) between 1 and 40);

-- ---------------------------------------------------------------------------
-- Badges pro Stück ausblenden: ausgeblendete Badges erscheinen nicht im Profil, in der Sammlung anderer und im Verlauf.
alter table public.badge_awards add column if not exists hidden boolean not null default false;

-- Besitzer:innen (Charakter bzw. Account) dürfen nur die Spalte "hidden" ändern.
revoke update on public.badge_awards from authenticated, anon;
grant update (hidden) on public.badge_awards to authenticated;

drop policy if exists "badge_awards_update_hidden" on public.badge_awards;
create policy "badge_awards_update_hidden" on public.badge_awards
  for update to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  )
  with check (
    user_id = auth.uid()
    or exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
  );


-- ---------------------------------------------------------------------------
-- Standard-Schrift im Konto (statt nur im Browser): gilt für neuen Text im Editor auf allen Geräten.
alter table public.profiles add column if not exists default_font text;
alter table public.profiles drop constraint if exists profiles_default_font_format;
alter table public.profiles add constraint profiles_default_font_format check (default_font is null or default_font ~ '^[a-zA-Z0-9]{1,40}$');


-- ---------------------------------------------------------------------------
-- Benachrichtigungen bündeln: mehrere Kommentare, Story-Likes und Reaktionen auf dasselbe Ziel, solange die
-- vorige noch ungelesen ist, ergeben eine Benachrichtigung ("X und 4 weitere ..."). Gefällt-mir-Meldungen
-- wurden schon vorher gebündelt (migration_like_notifications.sql); diese Funktion übernimmt das und erweitert es.
create or replace function public.create_notification(
  p_user_id uuid,
  p_type text,
  p_actor_name text,
  p_actor_avatar_url text,
  p_link text,
  p_message text,
  p_recipient_name text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if p_type = 'like' then
    insert into public.notifications (user_id, type, actor_name, actor_avatar_url, link, message, recipient_name, actor_count)
    values (p_user_id, p_type, p_actor_name, p_actor_avatar_url, p_link, p_message, p_recipient_name, 1)
    on conflict (user_id, link, type, message) where (type = 'like' and read_at is null)
    do update set
      actor_name = excluded.actor_name,
      actor_avatar_url = excluded.actor_avatar_url,
      recipient_name = excluded.recipient_name,
      actor_count = case
        when public.notifications.actor_name = excluded.actor_name then public.notifications.actor_count
        else public.notifications.actor_count + 1
      end,
      created_at = now();
  elsif p_type in ('story_like', 'comment', 'redaktion_comment', 'redaktion_reaction') then
    -- Reaktionen mit unterschiedlichem Emoji gehören zusammen; die Meldung wird dann allgemein.
    update public.notifications n set
      actor_name = p_actor_name,
      actor_avatar_url = p_actor_avatar_url,
      recipient_name = p_recipient_name,
      actor_count = case when n.actor_name = p_actor_name then n.actor_count else n.actor_count + 1 end,
      message = case
        when n.type = 'redaktion_reaction' and n.message <> p_message then 'hat auf deinen Redaktions-Beitrag reagiert'
        else n.message
      end,
      created_at = now()
    where n.id = (
      select id from public.notifications
      where user_id = p_user_id and link = p_link and type = p_type and read_at is null
        and (p_type = 'redaktion_reaction' or message = p_message)
      order by created_at desc
      limit 1
    )
    returning n.id into v_id;
    if v_id is null then
      insert into public.notifications (user_id, type, actor_name, actor_avatar_url, link, message, recipient_name, actor_count)
      values (p_user_id, p_type, p_actor_name, p_actor_avatar_url, p_link, p_message, p_recipient_name, 1);
    end if;
  else
    insert into public.notifications (user_id, type, actor_name, actor_avatar_url, link, message, recipient_name)
    values (p_user_id, p_type, p_actor_name, p_actor_avatar_url, p_link, p_message, p_recipient_name);
  end if;
end;
$$;


-- Der Server legt Benachrichtigungen nur hierüber an; create_notification selbst ist für Mitglieder gesperrt (ganz unten).
create or replace function public.send_notification(
  p_secret text,
  p_user_id uuid,
  p_type text,
  p_actor_name text,
  p_actor_avatar_url text,
  p_link text,
  p_message text,
  p_recipient_name text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.app_secrets a where a.key = 'cron' and a.value = p_secret) then
    raise exception 'Nicht erlaubt' using errcode = '42501';
  end if;
  perform public.create_notification(p_user_id, p_type, p_actor_name, p_actor_avatar_url, p_link, p_message, p_recipient_name);
end;
$$;

revoke all on function public.send_notification(text, uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.send_notification(text, uuid, text, text, text, text, text, text) to authenticated;


-- ---------------------------------------------------------------------------
-- Welcher Charakter hat ein Badge verliehen? ("Verliehen von Mira", Benachrichtigung "Mira hat dir das Badge ... verliehen")
alter table public.badge_awards add column if not exists awarded_by_character_id uuid references public.characters (id) on delete set null;


-- ---------------------------------------------------------------------------
-- Frei gewähltes Zeichen neben dem Namen (Emoji, Symbol oder eigenes Emoji :name:), pro Charakter und pro Redaktions-Profil.
alter table public.characters add column if not exists name_symbol text;
alter table public.redaktion_profiles add column if not exists name_symbol text;

alter table public.characters drop constraint if exists characters_name_symbol_len;
alter table public.characters add constraint characters_name_symbol_len check (name_symbol is null or char_length(name_symbol) <= 40);
alter table public.redaktion_profiles drop constraint if exists redaktion_profiles_name_symbol_len;
alter table public.redaktion_profiles add constraint redaktion_profiles_name_symbol_len check (name_symbol is null or char_length(name_symbol) <= 40);

-- Sicherheits-Härtung (Oktober 2026)
-- 1) Interne Funktionen waren ohne Login aufrufbar (Supabase gibt neuen Funktionen standardmäßig EXECUTE an anon).
--    Jetzt nur noch angemeldet; ohne Login bleiben nur Registrierung (username_available), Login (get_email_for_username)
--    und der Cron-Aufruf (digest_due, mit Geheimnis) offen.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function public.username_available(text, uuid) to anon;
grant execute on function public.digest_due(text) to anon;
grant execute on function public.get_email_for_username(text) to anon;

-- Künftige Funktionen sind ebenfalls nicht für anon freigegeben (bei Bedarf gezielt „grant execute … to anon“).
alter default privileges for role postgres in schema public revoke execute on functions from public, anon;
alter default privileges for role postgres in schema public grant execute on functions to authenticated;

-- 2) E-Mail zu Benutzername nur noch mit Server-Geheimnis (gleiches Geheimnis wie digest_due / CRON_SECRET).
--    Die alte Variante ohne Geheimnis liefert jeder Person die E-Mail-Adresse und wird danach entfernt:
--    drop function public.get_email_for_username(text);
create or replace function public.get_email_for_username(p_username text, p_secret text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
begin
  if p_secret is distinct from (select value from public.app_secrets where key = 'cron') then
    raise exception 'Nicht erlaubt';
  end if;
  select u.email into v_email
  from public.profiles p
  join auth.users u on u.id = p.id
  where lower(p.username) = lower(p_username)
  limit 1;
  return v_email;
end;
$$;

grant execute on function public.get_email_for_username(text, text) to anon, authenticated;

-- 3) Storage: Ändern/Löschen nur noch an eigenen Dateien (bisher durfte jede angemeldete Person fremde Dateien löschen).
alter policy "avatars_authenticated_update" on storage.objects
  using (bucket_id = 'avatars' and owner_id = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and owner_id = (select auth.uid())::text);
alter policy "avatars_authenticated_delete" on storage.objects
  using (bucket_id = 'avatars' and owner_id = (select auth.uid())::text);
alter policy "post_images_authenticated_delete" on storage.objects
  using (bucket_id = 'post-images' and owner_id = (select auth.uid())::text);
alter policy "wiki_covers_authenticated_update" on storage.objects
  using (bucket_id = 'wiki-covers' and owner_id = (select auth.uid())::text)
  with check (bucket_id = 'wiki-covers' and owner_id = (select auth.uid())::text);
alter policy "wiki_covers_authenticated_delete" on storage.objects
  using (bucket_id = 'wiki-covers' and owner_id = (select auth.uid())::text);
alter policy "world_covers_authenticated_update" on storage.objects
  using (bucket_id = 'world-covers' and owner_id = (select auth.uid())::text)
  with check (bucket_id = 'world-covers' and owner_id = (select auth.uid())::text);
alter policy "world_covers_authenticated_delete" on storage.objects
  using (bucket_id = 'world-covers' and owner_id = (select auth.uid())::text);

-- Wiki: Jedes Mitglied der Welt darf jeden Eintrag bearbeiten (nicht nur Ersteller:in und Welt-Besitzer:in).
-- Löschen bleibt bei Ersteller:in und Welt-Besitzer:in.
drop policy if exists "wiki_pages_update_own_or_world_owner" on public.wiki_pages;
drop policy if exists "wiki_pages_update_member" on public.wiki_pages;
create policy "wiki_pages_update_member" on public.wiki_pages
  for update to authenticated
  using (public.is_world_member(world_id))
  with check (public.is_world_member(world_id));

-- Beziehungsnetz: eigene Daten ("gilt seit …") pro Verlaufsschritt.
alter table public.relationship_history add column if not exists occurred_on date;
-- Datum, das beim Anlegen/Weiterentwickeln mitgeschickt wird (wie change_note); der Trigger übernimmt es in den Verlauf.
alter table public.character_relationships add column if not exists change_date date;

create or replace function public.log_relationship_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.relationship_history (relationship_id, world_id, type, category, color, label, note, created_by, occurred_on)
    values (new.id, new.world_id, new.type, new.category, new.color, new.label, null, auth.uid(), new.change_date);
  elsif new.type is distinct from old.type
     or new.category is distinct from old.category
     or new.color is distinct from old.color
     or new.label is distinct from old.label then
    insert into public.relationship_history (relationship_id, world_id, type, category, color, label, note, created_by, occurred_on)
    values (new.id, new.world_id, new.type, new.category, new.color, new.label, new.change_note, auth.uid(), new.change_date);
    new.change_note := null;
    new.change_date := null;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- Datum und Notiz eines vorhandenen Verlaufsschritts nachträglich ändern (wer die Beziehung bearbeiten darf).
create or replace function public.update_relationship_step(p_step_id uuid, p_occurred_on date, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rel uuid;
begin
  select relationship_id into v_rel from public.relationship_history where id = p_step_id;
  if v_rel is null then
    raise exception 'Schritt nicht gefunden';
  end if;
  if not exists (
    select 1 from public.character_relationships r
    where r.id = v_rel
      and (
        r.created_by = auth.uid()
        or exists (select 1 from public.worlds w where w.id = r.world_id and w.created_by = auth.uid())
        or exists (
          select 1 from public.characters c
          where c.id in (r.character_a_id, r.character_b_id) and c.owner_id = auth.uid()
        )
      )
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  update public.relationship_history
    set occurred_on = p_occurred_on, note = nullif(left(coalesce(p_note, ''), 300), '')
    where id = p_step_id;
end;
$$;

grant execute on function public.update_relationship_step(uuid, date, text) to authenticated;


-- Wiki: frei verschachtelbare Ordner, Unterseiten, Kurztext, Galerie und Steckbrief.
-- Bearbeiten darf jedes Mitglied der Welt; Ordner und Seiten löschen nur Ersteller:in und Welt-Besitzer:in.

create table if not exists public.wiki_folders (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  parent_id uuid references public.wiki_folders (id) on delete set null,
  name text not null check (char_length(name) between 1 and 60),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists wiki_folders_world_idx on public.wiki_folders (world_id);
create index if not exists wiki_folders_parent_idx on public.wiki_folders (parent_id);

alter table public.wiki_pages add column if not exists folder_id uuid references public.wiki_folders (id) on delete set null;
alter table public.wiki_pages add column if not exists parent_page_id uuid references public.wiki_pages (id) on delete set null;
alter table public.wiki_pages add column if not exists lead text check (lead is null or char_length(lead) <= 300);
alter table public.wiki_pages add column if not exists gallery text[] not null default '{}' check (cardinality(gallery) <= 24);
alter table public.wiki_pages add column if not exists fields jsonb not null default '[]'::jsonb
  check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) <= 20);

create index if not exists wiki_pages_folder_idx on public.wiki_pages (folder_id);
create index if not exists wiki_pages_parent_idx on public.wiki_pages (parent_page_id);

-- Ordner: nicht in sich selbst oder einem eigenen Unterordner ablegen; Elternordner muss aus derselben Welt sein.
create or replace function public.wiki_folder_check()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.parent_id is null then
    return new;
  end if;
  if new.parent_id = new.id then
    raise exception 'Ein Ordner kann nicht in sich selbst liegen.';
  end if;
  if not exists (select 1 from public.wiki_folders p where p.id = new.parent_id and p.world_id = new.world_id) then
    raise exception 'Der Elternordner gehört zu einer anderen Welt.';
  end if;
  if exists (
    with recursive up as (
      select f.id, f.parent_id from public.wiki_folders f where f.id = new.parent_id
      union all
      select f.id, f.parent_id from public.wiki_folders f join up on f.id = up.parent_id
    )
    select 1 from up where up.id = new.id
  ) then
    raise exception 'Ein Ordner kann nicht in einem seiner Unterordner liegen.';
  end if;
  return new;
end;
$$;

drop trigger if exists wiki_folder_check_trg on public.wiki_folders;
create trigger wiki_folder_check_trg before insert or update of parent_id on public.wiki_folders
  for each row execute procedure public.wiki_folder_check();

-- Seiten: Ordner und Oberseite müssen aus derselben Welt sein; keine Kreise bei Unterseiten.
create or replace function public.wiki_page_check()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.folder_id is not null
     and not exists (select 1 from public.wiki_folders f where f.id = new.folder_id and f.world_id = new.world_id) then
    raise exception 'Der Ordner gehört zu einer anderen Welt.';
  end if;
  if new.parent_page_id is null then
    return new;
  end if;
  if new.parent_page_id = new.id then
    raise exception 'Eine Seite kann nicht ihre eigene Oberseite sein.';
  end if;
  if not exists (select 1 from public.wiki_pages p where p.id = new.parent_page_id and p.world_id = new.world_id) then
    raise exception 'Die Oberseite gehört zu einer anderen Welt.';
  end if;
  if exists (
    with recursive up as (
      select p.id, p.parent_page_id from public.wiki_pages p where p.id = new.parent_page_id
      union all
      select p.id, p.parent_page_id from public.wiki_pages p join up on p.id = up.parent_page_id
    )
    select 1 from up where up.id = new.id
  ) then
    raise exception 'Eine Seite kann nicht unter einer ihrer Unterseiten liegen.';
  end if;
  return new;
end;
$$;

drop trigger if exists wiki_page_check_trg on public.wiki_pages;
create trigger wiki_page_check_trg before insert or update of folder_id, parent_page_id on public.wiki_pages
  for each row execute procedure public.wiki_page_check();

-- Wird eine Seite gelöscht, rücken ihre Unterseiten eine Ebene hoch.
create or replace function public.wiki_page_reparent_children()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  update public.wiki_pages set parent_page_id = old.parent_page_id where parent_page_id = old.id;
  return old;
end;
$$;

drop trigger if exists wiki_page_reparent_trg on public.wiki_pages;
create trigger wiki_page_reparent_trg before delete on public.wiki_pages
  for each row execute procedure public.wiki_page_reparent_children();

alter table public.wiki_folders enable row level security;

drop policy if exists "wiki_folders_select_member" on public.wiki_folders;
create policy "wiki_folders_select_member" on public.wiki_folders
  for select to authenticated using (public.is_world_member(world_id));

drop policy if exists "wiki_folders_insert_member" on public.wiki_folders;
create policy "wiki_folders_insert_member" on public.wiki_folders
  for insert to authenticated with check (created_by = auth.uid() and public.is_world_member(world_id));

drop policy if exists "wiki_folders_update_member" on public.wiki_folders;
create policy "wiki_folders_update_member" on public.wiki_folders
  for update to authenticated
  using (public.is_world_member(world_id))
  with check (public.is_world_member(world_id));

drop policy if exists "wiki_folders_delete_own_or_world_owner" on public.wiki_folders;
create policy "wiki_folders_delete_own_or_world_owner" on public.wiki_folders
  for delete to authenticated using (
    created_by = auth.uid()
    or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
  );

-- Ordner löschen: Unterordner und Seiten rücken eine Ebene hoch (nichts geht verloren).
create or replace function public.delete_wiki_folder(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_parent uuid;
  v_world uuid;
  v_creator uuid;
begin
  select parent_id, world_id, created_by into v_parent, v_world, v_creator from public.wiki_folders where id = p_id;
  if not found then
    raise exception 'Ordner nicht gefunden';
  end if;
  if not (
    v_creator = auth.uid()
    or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = auth.uid())
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  update public.wiki_folders set parent_id = v_parent where parent_id = p_id;
  update public.wiki_pages set folder_id = v_parent where folder_id = p_id;
  delete from public.wiki_folders where id = p_id;
end;
$$;

grant execute on function public.delete_wiki_folder(uuid) to authenticated;

-- Bestehende Kategorien werden zu Ordnern (pro Welt, nur wenn es Seiten dazu gibt) und die Seiten dort einsortiert.
insert into public.wiki_folders (world_id, name, created_by)
select distinct p.world_id,
  case p.category when 'ort' then 'Orte' when 'npc' then 'NPCs' when 'fraktion' then 'Fraktionen' else 'Sonstiges' end,
  (select w.created_by from public.worlds w where w.id = p.world_id)
from public.wiki_pages p
where p.folder_id is null
  and not exists (
    select 1 from public.wiki_folders f
    where f.world_id = p.world_id and f.parent_id is null
      and f.name = case p.category when 'ort' then 'Orte' when 'npc' then 'NPCs' when 'fraktion' then 'Fraktionen' else 'Sonstiges' end
  );

update public.wiki_pages p
set folder_id = f.id
from public.wiki_folders f
where p.folder_id is null
  and f.world_id = p.world_id
  and f.parent_id is null
  and f.name = case p.category when 'ort' then 'Orte' when 'npc' then 'NPCs' when 'fraktion' then 'Fraktionen' else 'Sonstiges' end;


-- Wiki: Typ einer Seite (Ort, Spezies, Organisation, ...). Optional; bestehende Seiten bleiben ohne Typ.
alter table public.wiki_pages add column if not exists page_type text;
alter table public.wiki_pages drop constraint if exists wiki_pages_page_type_check;
alter table public.wiki_pages add constraint wiki_pages_page_type_check
  check (page_type is null or page_type in ('ort','spezies','organisation','person','ereignis','mythos','gegenstand'));
create index if not exists wiki_pages_type_idx on public.wiki_pages (world_id, page_type);


-- Wiki Runde 3: Tags, Entwürfe, Favoriten.
-- Entwürfe sieht nur, wer sie angelegt hat; alle anderen Mitglieder sehen die Seite erst nach dem Veröffentlichen.
alter table public.wiki_pages add column if not exists tags text[] not null default '{}';
alter table public.wiki_pages add column if not exists is_draft boolean not null default false;
create index if not exists wiki_pages_tags_idx on public.wiki_pages using gin (tags);

-- Bestehende Regel direkt ändern (kein DROP, daher ohne Lücke, in der niemand etwas sieht).
alter policy "wiki_pages_select_member" on public.wiki_pages
  using (is_world_member(world_id) and (not is_draft or created_by = auth.uid()));

create table if not exists public.wiki_favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  page_id uuid not null references public.wiki_pages (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, page_id)
);
alter table public.wiki_favorites enable row level security;
drop policy if exists "wiki_favorites_select_own" on public.wiki_favorites;
create policy "wiki_favorites_select_own" on public.wiki_favorites for select using (user_id = auth.uid());
drop policy if exists "wiki_favorites_insert_own" on public.wiki_favorites;
create policy "wiki_favorites_insert_own" on public.wiki_favorites for insert with check (user_id = auth.uid());
drop policy if exists "wiki_favorites_delete_own" on public.wiki_favorites;
create policy "wiki_favorites_delete_own" on public.wiki_favorites for delete using (user_id = auth.uid());
grant select, insert, delete on public.wiki_favorites to authenticated;



-- Wiki Runde 4: Karten mit Markierungen (Pins). Ein Pin kann auf eine Wiki-Seite oder auf eine weitere Karte zeigen.
-- Das Kartenbild liegt im Bucket wiki-covers (Pfad maps/...). Mitglieder der Welt dürfen Karten und Pins bearbeiten (wie Wiki-Seiten);
-- Karten löschen dürfen nur, wer sie angelegt hat, und die Welt-Besitzerin.
create table if not exists public.wiki_maps (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text check (description is null or char_length(description) <= 500),
  image_url text not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists wiki_maps_world_idx on public.wiki_maps (world_id);

create table if not exists public.wiki_map_pins (
  id uuid primary key default gen_random_uuid(),
  map_id uuid not null references public.wiki_maps (id) on delete cascade,
  x numeric(6, 3) not null check (x between 0 and 100),
  y numeric(6, 3) not null check (y between 0 and 100),
  label text not null check (char_length(label) between 1 and 80),
  icon text check (icon is null or char_length(icon) <= 40),
  page_id uuid references public.wiki_pages (id) on delete set null,
  target_map_id uuid references public.wiki_maps (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists wiki_map_pins_map_idx on public.wiki_map_pins (map_id);
create index if not exists wiki_map_pins_page_idx on public.wiki_map_pins (page_id);

-- Pins zeigen nur auf Seiten und Karten derselben Welt.
create or replace function public.wiki_map_pin_check() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.page_id is not null and not exists (
    select 1 from wiki_pages p join wiki_maps m on m.id = new.map_id where p.id = new.page_id and p.world_id = m.world_id
  ) then
    raise exception 'Die Seite gehört nicht zur Welt dieser Karte.';
  end if;
  if new.target_map_id is not null and not exists (
    select 1 from wiki_maps t join wiki_maps m on m.id = new.map_id where t.id = new.target_map_id and t.world_id = m.world_id
  ) then
    raise exception 'Die Zielkarte gehört nicht zur Welt dieser Karte.';
  end if;
  if new.target_map_id = new.map_id then
    raise exception 'Ein Pin kann nicht auf die eigene Karte zeigen.';
  end if;
  return new;
end $$;
drop trigger if exists wiki_map_pin_check on public.wiki_map_pins;
create trigger wiki_map_pin_check before insert or update on public.wiki_map_pins
  for each row execute function public.wiki_map_pin_check();

alter table public.wiki_maps enable row level security;
alter table public.wiki_map_pins enable row level security;

drop policy if exists "wiki_maps_select_member" on public.wiki_maps;
create policy "wiki_maps_select_member" on public.wiki_maps for select using (is_world_member(world_id));
drop policy if exists "wiki_maps_insert_member" on public.wiki_maps;
create policy "wiki_maps_insert_member" on public.wiki_maps for insert with check (created_by = auth.uid() and is_world_member(world_id));
drop policy if exists "wiki_maps_update_member" on public.wiki_maps;
create policy "wiki_maps_update_member" on public.wiki_maps for update using (is_world_member(world_id)) with check (is_world_member(world_id));
drop policy if exists "wiki_maps_delete_own_or_world_owner" on public.wiki_maps;
create policy "wiki_maps_delete_own_or_world_owner" on public.wiki_maps for delete using (
  created_by = auth.uid() or exists (select 1 from worlds w where w.id = wiki_maps.world_id and w.created_by = auth.uid())
);

drop policy if exists "wiki_map_pins_select_member" on public.wiki_map_pins;
create policy "wiki_map_pins_select_member" on public.wiki_map_pins for select using (
  exists (select 1 from wiki_maps m where m.id = map_id and is_world_member(m.world_id))
);
drop policy if exists "wiki_map_pins_insert_member" on public.wiki_map_pins;
create policy "wiki_map_pins_insert_member" on public.wiki_map_pins for insert with check (
  created_by = auth.uid() and exists (select 1 from wiki_maps m where m.id = map_id and is_world_member(m.world_id))
);
drop policy if exists "wiki_map_pins_update_member" on public.wiki_map_pins;
create policy "wiki_map_pins_update_member" on public.wiki_map_pins for update
  using (exists (select 1 from wiki_maps m where m.id = map_id and is_world_member(m.world_id)))
  with check (exists (select 1 from wiki_maps m where m.id = map_id and is_world_member(m.world_id)));
drop policy if exists "wiki_map_pins_delete_member" on public.wiki_map_pins;
create policy "wiki_map_pins_delete_member" on public.wiki_map_pins for delete using (
  exists (select 1 from wiki_maps m where m.id = map_id and is_world_member(m.world_id))
);

grant select, insert, update, delete on public.wiki_maps, public.wiki_map_pins to authenticated;



-- Wiki Runde 8: Zeitpunkt an Wiki-Seiten (z. B. Ereignisse) und ein frei einstellbarer Kalender je Welt.
-- Daten sind teilweise möglich (nur Jahr; Jahr und Monat; ganzes Datum) und können einen Zeitraum (Ende) haben.
alter table public.wiki_pages add column if not exists event_year integer;
alter table public.wiki_pages add column if not exists event_month smallint;
alter table public.wiki_pages add column if not exists event_day smallint;
alter table public.wiki_pages add column if not exists event_end_year integer;
alter table public.wiki_pages add column if not exists event_end_month smallint;
alter table public.wiki_pages add column if not exists event_end_day smallint;
alter table public.wiki_pages add constraint wiki_pages_event_ranges check (
  (event_month is null or event_month between 1 and 99) and (event_day is null or event_day between 1 and 999)
  and (event_end_month is null or event_end_month between 1 and 99) and (event_end_day is null or event_end_day between 1 and 999)
);
create index if not exists wiki_pages_event_idx on public.wiki_pages (world_id, event_year) where event_year is not null;

-- Kalender der Welt: Liste der Monate (Name, Anzahl Tage) und eine Bezeichnung für die Jahreszählung (z. B. „n. d. Zeitenwende“).
create table if not exists public.wiki_calendars (
  world_id uuid primary key references public.worlds (id) on delete cascade,
  months jsonb not null,
  era text check (era is null or char_length(era) <= 40),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.wiki_calendars enable row level security;
drop policy if exists "wiki_calendars_select_member" on public.wiki_calendars;
create policy "wiki_calendars_select_member" on public.wiki_calendars for select using (is_world_member(world_id));
drop policy if exists "wiki_calendars_insert_member" on public.wiki_calendars;
create policy "wiki_calendars_insert_member" on public.wiki_calendars for insert with check (is_world_member(world_id) and updated_by = auth.uid());
drop policy if exists "wiki_calendars_update_member" on public.wiki_calendars;
create policy "wiki_calendars_update_member" on public.wiki_calendars for update using (is_world_member(world_id)) with check (is_world_member(world_id));
grant select, insert, update on public.wiki_calendars to authenticated;


-- Wiki: Icon (durchsichtig, nicht zugeschnitten) zusätzlich zum Titelbild
alter table public.wiki_pages add column if not exists icon_url text check (icon_url is null or char_length(icon_url) <= 500);


-- Wiki-Ordner: frei wählbares Icon (Emoji oder :eigenes:) und Farbe aus einer festen Auswahl.
alter table public.wiki_folders add column if not exists icon text check (icon is null or char_length(icon) <= 40);
alter table public.wiki_folders add column if not exists color text check (color is null or color in ('rose','peach','gold','sage','teal','sky','slate','plum','gray'));

-- Wiki: Seitenarten (Ort, Spezies, ...) als Daten pro Welt. Alle Mitglieder dürfen eigene anlegen und bearbeiten;
-- löschen dürfen die Ersteller:in und die Welt-Besitzer:in (die mitgelieferten Arten gehören der Welt-Besitzer:in).
create table if not exists public.wiki_types (
  world_id uuid not null references public.worlds (id) on delete cascade,
  id text not null check (id ~ '^[a-z0-9_]{1,40}$'),
  label text not null check (char_length(label) between 1 and 40),
  plural text not null check (char_length(plural) between 1 and 60),
  icon text not null default 'file-text' check (char_length(icon) <= 40),
  color text check (color is null or color in ('rose','peach','gold','sage','teal','sky','slate','plum','gray')),
  hint text not null default '' check (char_length(hint) <= 120),
  fields text[] not null default '{}' check (cardinality(fields) <= 20),
  outline text[] not null default '{}' check (cardinality(outline) <= 20),
  portrait boolean not null default false,
  sort_order int not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (world_id, id)
);

-- Der feste Katalog an Seitenarten gilt nicht mehr.
alter table public.wiki_pages drop constraint if exists wiki_pages_page_type_check;
alter table public.wiki_pages add constraint wiki_pages_page_type_check
  check (page_type is null or page_type ~ '^[a-z0-9_]{1,40}$');

alter table public.wiki_types enable row level security;

drop policy if exists "wiki_types_select_member" on public.wiki_types;
create policy "wiki_types_select_member" on public.wiki_types
  for select to authenticated using (public.is_world_member(world_id));

drop policy if exists "wiki_types_insert_member" on public.wiki_types;
create policy "wiki_types_insert_member" on public.wiki_types
  for insert to authenticated with check (public.is_world_member(world_id) and created_by = auth.uid());

drop policy if exists "wiki_types_update_member" on public.wiki_types;
create policy "wiki_types_update_member" on public.wiki_types
  for update to authenticated
  using (public.is_world_member(world_id))
  with check (public.is_world_member(world_id));

grant select, insert, update on public.wiki_types to authenticated;

-- Mitgelieferte Arten für eine Welt anlegen (nur intern, nicht aufrufbar).
create or replace function public.seed_wiki_types(p_world uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  select created_by into v_owner from public.worlds where id = p_world;
  insert into public.wiki_types (world_id, id, label, plural, icon, color, hint, fields, outline, portrait, sort_order, created_by) values
    (p_world, 'ort', 'Ort', 'Orte', 'map-pin', 'sage', 'Städte, Landschaften, Gebäude',
      array['Art des Ortes','Lage','Einwohner','Herrschaft','Gegründet'], array['Beschreibung','Geschichte','Bewohner','Sehenswertes','Gerüchte'], false, 1, v_owner),
    (p_world, 'spezies', 'Spezies / Wesen', 'Spezies und Wesen', 'paw-print', 'peach', 'Völker, Rassen, Kreaturen',
      array['Art','Entstehung','Lebensdauer','Fähigkeiten','Schwäche'], array['Aussehen','Fähigkeiten und Schwächen','Lebensweise','Geschichte','Mythen und Irrtümer'], false, 2, v_owner),
    (p_world, 'organisation', 'Organisation / Haus', 'Organisationen und Häuser', 'users', 'plum', 'Fraktionen, Familien, Gruppen',
      array['Anführer:in','Sitz','Mitglieder','Gegründet','Ziele'], array['Überblick','Geschichte','Aufbau und Ränge','Mitglieder','Ziele und Gegner'], false, 3, v_owner),
    (p_world, 'person', 'Person', 'Personen', 'user', 'sky', 'Figuren der Welt, die keine Spielfigur sind',
      array['Alter','Beruf','Wohnort','Familie'], array['Wer ist die Person?','Lebensweg','Beziehungen','Geheimnisse'], true, 4, v_owner),
    (p_world, 'ereignis', 'Ereignis', 'Ereignisse', 'calendar-days', 'rose', 'Schlachten, Feste, Wendepunkte',
      array['Datum','Ort','Beteiligte','Folgen'], array['Was geschah?','Vorgeschichte','Ablauf','Folgen'], false, 5, v_owner),
    (p_world, 'mythos', 'Mythos', 'Mythen', 'scroll-text', 'gold', 'Legenden, Religionen, Bräuche',
      array['Herkunft','Verbreitung','Wahrheitsgehalt'], array['Die Erzählung','Ursprung','Deutungen','Was wirklich dahintersteckt'], false, 6, v_owner),
    (p_world, 'gegenstand', 'Gegenstand', 'Gegenstände', 'gem', 'slate', 'Waffen, Artefakte, Besonderes',
      array['Art','Besitzer:in','Herkunft','Wirkung'], array['Beschreibung','Geschichte','Kräfte und Preis','Aufenthaltsort'], false, 7, v_owner)
  on conflict (world_id, id) do nothing;
end;
$$;

revoke all on function public.seed_wiki_types(uuid) from public, anon, authenticated;

create or replace function public.seed_wiki_types_for_new_world()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.seed_wiki_types(new.id);
  return new;
end;
$$;

revoke all on function public.seed_wiki_types_for_new_world() from public, anon, authenticated;

drop trigger if exists wiki_types_seed_trg on public.worlds;
create trigger wiki_types_seed_trg after insert on public.worlds
  for each row execute procedure public.seed_wiki_types_for_new_world();

-- Bestehende Welten bekommen die mitgelieferten Arten.
select public.seed_wiki_types(id) from public.worlds;

-- Art löschen: Seiten dieser Art verlieren nur ihre Art (Inhalt bleibt). Ersteller:in oder Welt-Besitzer:in.
create or replace function public.delete_wiki_type(p_world uuid, p_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_creator uuid;
  v_owner uuid;
begin
  select created_by into v_creator from public.wiki_types where world_id = p_world and id = p_id;
  if not found then
    raise exception 'Seitenart nicht gefunden';
  end if;
  select created_by into v_owner from public.worlds where id = p_world;
  if not (v_creator = auth.uid() or v_owner = auth.uid()) then
    raise exception 'Keine Berechtigung';
  end if;
  update public.wiki_pages set page_type = null where world_id = p_world and page_type = p_id;
  delete from public.wiki_types where world_id = p_world and id = p_id;
end;
$$;

revoke all on function public.delete_wiki_type(uuid, text) from public, anon;
grant execute on function public.delete_wiki_type(uuid, text) to authenticated;


-- Story: selbst geschriebene Zusammenfassung pro Szene (zum Nachlesen). Getrennt von ai_summary (KI) und den Kapitelzeilen.
alter table public.story_posts
  add column if not exists recap text check (recap is null or char_length(recap) <= 8000),
  add column if not exists recap_by uuid references public.profiles (id) on delete set null,
  add column if not exists recap_at timestamptz;

-- Kurzzeitig gebaute Kapitel-Zusammenfassungen (ersetzt durch Szenen-Zusammenfassungen).
drop function if exists public.set_chapter_recap(uuid, text);
alter table public.story_entries
  drop column if exists chapter_recap,
  drop column if exists chapter_recap_by,
  drop column if exists chapter_recap_at;

-- Jede Person mit einem Charakter in der Welt (und die Welt-Besitzer:in) darf die Zusammenfassung einer Szene schreiben, ändern oder
-- (leerer Text) entfernen. Normale Änderungen an der Szene bleiben auf die Autor:in beschränkt.
create or replace function public.set_scene_recap(p_story_post_id uuid, p_text text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_world uuid;
  v_text text := nullif(btrim(coalesce(p_text, '')), '');
begin
  select world_id into v_world from public.story_posts where id = p_story_post_id;
  if v_world is null then
    raise exception 'Szene nicht gefunden';
  end if;
  if not (
    exists (select 1 from public.characters c where c.owner_id = auth.uid() and c.world_id = v_world)
    or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = auth.uid())
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if v_text is not null and char_length(v_text) > 8000 then
    raise exception 'Die Zusammenfassung ist zu lang (höchstens 8000 Zeichen).';
  end if;
  update public.story_posts
    set recap = v_text,
        recap_by = case when v_text is null then null else auth.uid() end,
        recap_at = case when v_text is null then null else now() end
    where id = p_story_post_id;
end;
$$;

revoke all on function public.set_scene_recap(uuid, text) from public, anon;
grant execute on function public.set_scene_recap(uuid, text) to authenticated;


-- Feed pro Welt: Mitglieder einer Welt sehen alle Beiträge der Charaktere dieser Welt, und alle Charaktere einer Welt folgen sich automatisch.

-- Beiträge: sichtbar für alle Mitglieder der Welt, zu der der Charakter gehört (zusätzlich zu den bisherigen Regeln für Freund:innen und gefolgte Welten).
create or replace function public.is_world_member_character(_character_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.characters c
    where c.id = _character_id and public.is_world_member(c.world_id)
  );
$$;

revoke all on function public.is_world_member_character(uuid) from public, anon;
grant execute on function public.is_world_member_character(uuid) to authenticated;

drop policy if exists "posts_select_world_member" on public.posts;
create policy "posts_select_world_member" on public.posts
  for select to authenticated using (public.is_world_member_character(character_id));

-- Automatisch folgen: bestehende Charaktere einer Welt folgen einander ...
insert into public.character_follows (follower_id, followed_id)
select a.id, b.id
from public.characters a
join public.characters b on b.world_id = a.world_id and b.id <> a.id
on conflict do nothing;

-- ... und jeder neue Charakter folgt allen anderen der Welt und wird von allen gefolgt (Entfolgen bleibt danach möglich).
create or replace function public.autofollow_world_characters()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.character_follows (follower_id, followed_id)
  select new.id, c.id from public.characters c where c.world_id = new.world_id and c.id <> new.id
  on conflict do nothing;
  insert into public.character_follows (follower_id, followed_id)
  select c.id, new.id from public.characters c where c.world_id = new.world_id and c.id <> new.id
  on conflict do nothing;
  return new;
end;
$$;

revoke all on function public.autofollow_world_characters() from public, anon, authenticated;

drop trigger if exists characters_autofollow_trg on public.characters;
create trigger characters_autofollow_trg after insert on public.characters
  for each row execute procedure public.autofollow_world_characters();


-- Szenen-Zusammenfassung ist jetzt formatierter Text (HTML wie bei den anderen Texten), daher größeres Zeichenlimit.
alter table public.story_posts drop constraint if exists story_posts_recap_check;
alter table public.story_posts add constraint story_posts_recap_check check (recap is null or char_length(recap) <= 30000);

create or replace function public.set_scene_recap(p_story_post_id uuid, p_text text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_world uuid;
  v_text text := nullif(btrim(coalesce(p_text, '')), '');
begin
  select world_id into v_world from public.story_posts where id = p_story_post_id;
  if v_world is null then
    raise exception 'Szene nicht gefunden';
  end if;
  if not (
    exists (select 1 from public.characters c where c.owner_id = auth.uid() and c.world_id = v_world)
    or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = auth.uid())
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if v_text is not null and char_length(v_text) > 30000 then
    raise exception 'Die Zusammenfassung ist zu lang.';
  end if;
  update public.story_posts
    set recap = v_text,
        recap_by = case when v_text is null then null else auth.uid() end,
        recap_at = case when v_text is null then null else now() end
    where id = p_story_post_id;
end;
$$;

revoke all on function public.set_scene_recap(uuid, text) from public, anon;
grant execute on function public.set_scene_recap(uuid, text) to authenticated;


-- Automatische Folgen (Welt-Automatik) von Hand gesetzten Folgen unterscheiden, damit sie bei den Follower-Badges nicht mitzählen.
alter table public.character_follows add column if not exists auto boolean not null default false;

-- Die einmalige Nachfüllung vom 3.10.2026 (17:52 UTC) war automatisch.
update public.character_follows set auto = true
where created_at >= '2026-10-03 17:52:00+00' and created_at < '2026-10-03 17:53:00+00';

create or replace function public.autofollow_world_characters()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.character_follows (follower_id, followed_id, auto)
  select new.id, c.id, true from public.characters c where c.world_id = new.world_id and c.id <> new.id
  on conflict do nothing;
  insert into public.character_follows (follower_id, followed_id, auto)
  select c.id, new.id, true from public.characters c where c.world_id = new.world_id and c.id <> new.id
  on conflict do nothing;
  return new;
end;
$$;

revoke all on function public.autofollow_world_characters() from public, anon, authenticated;



-- Szenen bekommen einen Zeitpunkt im Kalender der Welt (wie Wiki-Seiten), damit sie gemeinsam mit der Weltgeschichte auf der Zeitleiste stehen.
-- Teilweise Daten sind möglich (nur Jahr; Jahr und Monat) und ein Zeitraum (Ende). Das Freitextfeld in_world_time bleibt als Zusatz („Abenddämmerung“).
alter table public.story_posts add column if not exists event_year integer;
alter table public.story_posts add column if not exists event_month smallint;
alter table public.story_posts add column if not exists event_day smallint;
alter table public.story_posts add column if not exists event_end_year integer;
alter table public.story_posts add column if not exists event_end_month smallint;
alter table public.story_posts add column if not exists event_end_day smallint;
alter table public.story_posts drop constraint if exists story_posts_event_ranges;
alter table public.story_posts add constraint story_posts_event_ranges check (
  (event_month is null or event_month between 1 and 99) and (event_day is null or event_day between 1 and 999)
  and (event_end_month is null or event_end_month between 1 and 99) and (event_end_day is null or event_end_day between 1 and 999)
);
create index if not exists story_posts_event_idx on public.story_posts (world_id, event_year) where event_year is not null;


-- Bezeichnung zum Datum einer Wiki-Seite („Geboren“, „Gegründet“, „Gestorben“ …); eine für den Anfang, eine für das Ende des Zeitraums.
alter table public.wiki_pages add column if not exists event_label text;
alter table public.wiki_pages add column if not exists event_end_label text;
alter table public.wiki_pages drop constraint if exists wiki_pages_event_labels_len;
alter table public.wiki_pages add constraint wiki_pages_event_labels_len check (
  (event_label is null or char_length(event_label) <= 40) and (event_end_label is null or char_length(event_end_label) <= 40)
);


-- Charakterbogen („ChaBo“) pro Charakter: Attribute, Talente, persönliche Infos, Notizen, Bild.
-- Alles in einem JSON-Feld (Form wie der alte Charakterbogen), geprüft wird in der App (lib/sheet-rules.ts).
create table if not exists public.character_sheets (
  character_id uuid primary key references public.characters (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint character_sheets_size check (octet_length(data::text) <= 300000)
);

alter table public.character_sheets enable row level security;

drop policy if exists "character_sheets_select_world_member" on public.character_sheets;
create policy "character_sheets_select_world_member" on public.character_sheets
  for select to authenticated using (
    exists (select 1 from public.characters c where c.id = character_sheets.character_id and public.is_world_member(c.world_id))
  );

drop policy if exists "character_sheets_insert_owner" on public.character_sheets;
create policy "character_sheets_insert_owner" on public.character_sheets
  for insert to authenticated with check (
    exists (select 1 from public.characters c where c.id = character_sheets.character_id and c.owner_id = auth.uid())
  );

drop policy if exists "character_sheets_update_owner" on public.character_sheets;
create policy "character_sheets_update_owner" on public.character_sheets
  for update to authenticated
  using (exists (select 1 from public.characters c where c.id = character_sheets.character_id and c.owner_id = auth.uid()))
  with check (exists (select 1 from public.characters c where c.id = character_sheets.character_id and c.owner_id = auth.uid()));

drop policy if exists "character_sheets_delete_owner" on public.character_sheets;
create policy "character_sheets_delete_owner" on public.character_sheets
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_sheets.character_id and c.owner_id = auth.uid())
  );

revoke all on public.character_sheets from anon;
grant select, insert, update, delete on public.character_sheets to authenticated;


-- Verlauf der Änderungen am ChaBo: wer hat wann welches Feld geändert (alter → neuer Wert).
-- Aufeinanderfolgende Änderungen am selben Feld durch dieselbe Person innerhalb weniger Minuten werden von der App zu einer Zeile zusammengefasst.
create table if not exists public.character_sheet_log (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters (id) on delete cascade,
  actor_id uuid not null references auth.users (id) on delete cascade,
  field_key text not null check (char_length(field_key) <= 80),
  field_label text not null check (char_length(field_label) <= 80),
  old_value text check (old_value is null or char_length(old_value) <= 200),
  new_value text check (new_value is null or char_length(new_value) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists character_sheet_log_recent_idx on public.character_sheet_log (updated_at desc);
create index if not exists character_sheet_log_char_idx on public.character_sheet_log (character_id, actor_id, updated_at desc);

alter table public.character_sheet_log enable row level security;

drop policy if exists "character_sheet_log_select_world_member" on public.character_sheet_log;
create policy "character_sheet_log_select_world_member" on public.character_sheet_log
  for select to authenticated using (
    exists (select 1 from public.characters c where c.id = character_sheet_log.character_id and public.is_world_member(c.world_id))
  );

drop policy if exists "character_sheet_log_insert_owner" on public.character_sheet_log;
create policy "character_sheet_log_insert_owner" on public.character_sheet_log
  for insert to authenticated with check (
    actor_id = auth.uid()
    and exists (select 1 from public.characters c where c.id = character_sheet_log.character_id and c.owner_id = auth.uid())
  );

drop policy if exists "character_sheet_log_update_own" on public.character_sheet_log;
create policy "character_sheet_log_update_own" on public.character_sheet_log
  for update to authenticated using (actor_id = auth.uid()) with check (actor_id = auth.uid());

drop policy if exists "character_sheet_log_delete_own" on public.character_sheet_log;
create policy "character_sheet_log_delete_own" on public.character_sheet_log
  for delete to authenticated using (actor_id = auth.uid());

revoke all on public.character_sheet_log from anon;
grant select, insert, update, delete on public.character_sheet_log to authenticated;


-- Geheime Felder und Notizen im ChaBo: liegen bewusst in einer eigenen Tabelle, die nur die Besitzer:in des Charakters lesen und schreiben kann.
-- (Der normale ChaBo in character_sheets ist für alle in der Welt lesbar; Geheimes darf dort nie stehen.)
create table if not exists public.character_sheet_secrets (
  character_id uuid primary key references public.characters (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint character_sheet_secrets_size check (octet_length(data::text) <= 300000)
);

alter table public.character_sheet_secrets enable row level security;

drop policy if exists "character_sheet_secrets_select_owner" on public.character_sheet_secrets;
create policy "character_sheet_secrets_select_owner" on public.character_sheet_secrets
  for select to authenticated using (
    exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.owner_id = auth.uid())
  );

drop policy if exists "character_sheet_secrets_insert_owner" on public.character_sheet_secrets;
create policy "character_sheet_secrets_insert_owner" on public.character_sheet_secrets
  for insert to authenticated with check (
    exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.owner_id = auth.uid())
  );

drop policy if exists "character_sheet_secrets_update_owner" on public.character_sheet_secrets;
create policy "character_sheet_secrets_update_owner" on public.character_sheet_secrets
  for update to authenticated
  using (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.owner_id = auth.uid()))
  with check (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.owner_id = auth.uid()));

drop policy if exists "character_sheet_secrets_delete_owner" on public.character_sheet_secrets;
create policy "character_sheet_secrets_delete_owner" on public.character_sheet_secrets
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.owner_id = auth.uid())
  );

revoke all on public.character_sheet_secrets from anon;
grant select, insert, update, delete on public.character_sheet_secrets to authenticated;


-- Zustand beim Würfeln (z. B. „Betrunken (stark)“): der Malus steckt schon im Bonus des Wurfs, hier steht nur die Bezeichnung für die Anzeige.
alter table public.story_entries add column if not exists roll_condition text;
alter table public.story_entries drop constraint if exists story_entries_roll_condition_len;
alter table public.story_entries add constraint story_entries_roll_condition_len check (roll_condition is null or char_length(roll_condition) <= 40);


-- Online-Status pro Account: „online“ = andere sehen dich, solange die App offen ist; „offline“ = du erscheinst für andere offline (manuell).
alter table public.profiles add column if not exists presence_mode text not null default 'online';
alter table public.profiles drop constraint if exists profiles_presence_mode_check;
alter table public.profiles add constraint profiles_presence_mode_check check (presence_mode in ('online', 'offline'));


-- NPCs: Charaktere ohne Spieler:in dahinter. `owner_id` bleibt die Person, die den NPC angelegt hat (Anleger:in).
-- Alle Mitglieder der Welt dürfen NPCs anlegen (bestehende Policy characters_insert_own). Bearbeiten und löschen dürfen Anleger:in und
-- die Besitzerin der Welt. Zwischen NPC und normalem Charakter umschalten darf nur die Anleger:in selbst. NPCs folgen und werden nicht
-- automatisch gefolgt.
alter table public.characters add column if not exists is_npc boolean not null default false;
create index if not exists characters_npc_idx on public.characters (world_id) where is_npc;

create or replace function public.is_world_owner(_world_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.worlds w where w.id = _world_id and w.created_by = auth.uid());
$$;
revoke all on function public.is_world_owner(uuid) from public, anon;
grant execute on function public.is_world_owner(uuid) to authenticated;

-- Welt-Besitzerin darf NPCs ändern und löschen (normale Charaktere bleiben ihren Besitzer:innen vorbehalten).
drop policy if exists "characters_update_world_owner_npc" on public.characters;
create policy "characters_update_world_owner_npc" on public.characters for update
  using (is_npc and public.is_world_owner(world_id)) with check (is_npc and public.is_world_owner(world_id));
drop policy if exists "characters_delete_world_owner_npc" on public.characters;
create policy "characters_delete_world_owner_npc" on public.characters for delete
  using (is_npc and public.is_world_owner(world_id));

-- Nur die Besitzer:in schaltet um und nur sie gibt den Charakter weiter (die Welt-Besitzerin darf also nichts davon).
create or replace function public.characters_npc_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and old.owner_id <> auth.uid() then
    if new.is_npc is distinct from old.is_npc then
      raise exception 'Nur die Person, die den Charakter angelegt hat, kann ihn zum NPC machen oder zurückverwandeln.';
    end if;
    if new.owner_id is distinct from old.owner_id then
      raise exception 'Die Besitzer:in eines Charakters kann nur sie selbst ändern.';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.characters_npc_guard() from public, anon;
grant execute on function public.characters_npc_guard() to authenticated;
drop trigger if exists characters_npc_guard_trg on public.characters;
create trigger characters_npc_guard_trg before update on public.characters
  for each row execute function public.characters_npc_guard();

-- Charakterbogen, Geheimes und Verlauf von NPCs darf auch die Welt-Besitzerin bearbeiten.
drop policy if exists "character_sheets_insert_world_owner_npc" on public.character_sheets;
create policy "character_sheets_insert_world_owner_npc" on public.character_sheets for insert with check (
  exists (select 1 from public.characters c where c.id = character_sheets.character_id and c.is_npc and public.is_world_owner(c.world_id)));
drop policy if exists "character_sheets_update_world_owner_npc" on public.character_sheets;
create policy "character_sheets_update_world_owner_npc" on public.character_sheets for update
  using (exists (select 1 from public.characters c where c.id = character_sheets.character_id and c.is_npc and public.is_world_owner(c.world_id)))
  with check (exists (select 1 from public.characters c where c.id = character_sheets.character_id and c.is_npc and public.is_world_owner(c.world_id)));
drop policy if exists "character_sheets_delete_world_owner_npc" on public.character_sheets;
create policy "character_sheets_delete_world_owner_npc" on public.character_sheets for delete using (
  exists (select 1 from public.characters c where c.id = character_sheets.character_id and c.is_npc and public.is_world_owner(c.world_id)));

drop policy if exists "character_sheet_secrets_select_world_owner_npc" on public.character_sheet_secrets;
create policy "character_sheet_secrets_select_world_owner_npc" on public.character_sheet_secrets for select using (
  exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.is_npc and public.is_world_owner(c.world_id)));
drop policy if exists "character_sheet_secrets_insert_world_owner_npc" on public.character_sheet_secrets;
create policy "character_sheet_secrets_insert_world_owner_npc" on public.character_sheet_secrets for insert with check (
  exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.is_npc and public.is_world_owner(c.world_id)));
drop policy if exists "character_sheet_secrets_update_world_owner_npc" on public.character_sheet_secrets;
create policy "character_sheet_secrets_update_world_owner_npc" on public.character_sheet_secrets for update
  using (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.is_npc and public.is_world_owner(c.world_id)))
  with check (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.is_npc and public.is_world_owner(c.world_id)));
drop policy if exists "character_sheet_secrets_delete_world_owner_npc" on public.character_sheet_secrets;
create policy "character_sheet_secrets_delete_world_owner_npc" on public.character_sheet_secrets for delete using (
  exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.is_npc and public.is_world_owner(c.world_id)));

drop policy if exists "character_sheet_log_insert_world_owner_npc" on public.character_sheet_log;
create policy "character_sheet_log_insert_world_owner_npc" on public.character_sheet_log for insert with check (
  actor_id = auth.uid() and exists (select 1 from public.characters c where c.id = character_sheet_log.character_id and c.is_npc and public.is_world_owner(c.world_id)));

-- Automatisches Folgen: NPCs werden nicht einbezogen.
create or replace function public.autofollow_world_characters() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_npc then
    return new;
  end if;
  insert into public.character_follows (follower_id, followed_id, auto)
  select new.id, c.id, true from public.characters c where c.world_id = new.world_id and c.id <> new.id and not c.is_npc
  on conflict do nothing;
  insert into public.character_follows (follower_id, followed_id, auto)
  select c.id, new.id, true from public.characters c where c.world_id = new.world_id and c.id <> new.id and not c.is_npc
  on conflict do nothing;
  return new;
end $$;

-- Wird ein Charakter zum NPC, verschwinden seine automatischen Folgen; wird ein NPC zum Charakter, bekommt er sie wie ein neuer.
create or replace function public.npc_toggle_follows() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_npc then
    delete from public.character_follows where auto and (follower_id = new.id or followed_id = new.id);
  else
    insert into public.character_follows (follower_id, followed_id, auto)
    select new.id, c.id, true from public.characters c where c.world_id = new.world_id and c.id <> new.id and not c.is_npc
    on conflict do nothing;
    insert into public.character_follows (follower_id, followed_id, auto)
    select c.id, new.id, true from public.characters c where c.world_id = new.world_id and c.id <> new.id and not c.is_npc
    on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.npc_toggle_follows() from public, anon;
grant execute on function public.npc_toggle_follows() to authenticated;
drop trigger if exists characters_npc_toggle_trg on public.characters;
create trigger characters_npc_toggle_trg after update of is_npc on public.characters
  for each row when (old.is_npc is distinct from new.is_npc) execute function public.npc_toggle_follows();



-- Online-Status: Der grüne Punkt kann durch ein eigenes Emoji (und optional einen kurzen Text) ersetzt werden.
-- Einstellbar im Redaktionsprofil; die Werte gehören zum eigenen Account (Policy profiles_update_own).
alter table public.profiles add column if not exists presence_emoji text;
alter table public.profiles add column if not exists presence_text text;
alter table public.profiles drop constraint if exists profiles_presence_emoji_len;
alter table public.profiles add constraint profiles_presence_emoji_len check (presence_emoji is null or char_length(presence_emoji) <= 16);
alter table public.profiles drop constraint if exists profiles_presence_text_len;
alter table public.profiles add constraint profiles_presence_text_len check (presence_text is null or char_length(presence_text) <= 40);


-- Wer hat meine Story gesehen? Pro Story und Charakter ein Eintrag. Sehen darf die Liste nur der Account, dem die Story gehört
-- (nicht die Welt-Besitzerin, nicht andere Mitglieder). Eintragen darf jede Person mit einem eigenen Charakter, nicht für die eigene Story.
create table if not exists public.story_views (
  story_id uuid not null references public.stories (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, character_id)
);
create index if not exists story_views_character_idx on public.story_views (character_id);
alter table public.story_views enable row level security;

create policy "story_views_select_story_owner" on public.story_views
  for select to authenticated using (
    exists (
      select 1 from public.stories s join public.characters c on c.id = s.character_id
      where s.id = story_id and c.owner_id = auth.uid()
    )
  );
create policy "story_views_insert_own" on public.story_views
  for insert to authenticated with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())
    and not exists (
      select 1 from public.stories s join public.characters c on c.id = s.character_id
      where s.id = story_id and c.owner_id = auth.uid()
    )
  );


-- Eigene Zufallslisten pro Welt (Vornamen, Hobbys, Geheimnisse …): Der ChaBo-Generator mischt sie unter die mitgelieferten Listen.
-- Alle Mitglieder der Welt lesen und ergänzen; löschen dürfen die Person, die den Eintrag angelegt hat, und die Besitzerin der Welt.
create table if not exists public.world_random_entries (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  kind text not null check (kind in ('vorname', 'nachname', 'spitzname', 'hobby', 'beruf', 'eigenheit', 'lebensziel', 'geheimnis', 'angst')),
  text text not null check (char_length(text) between 1 and 200),
  created_by uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists world_random_entries_unique_idx on public.world_random_entries (world_id, kind, lower(text));
create index if not exists world_random_entries_world_idx on public.world_random_entries (world_id, kind);
alter table public.world_random_entries enable row level security;

create policy "world_random_entries_select_member" on public.world_random_entries
  for select to authenticated using (public.is_world_member(world_id));
create policy "world_random_entries_insert_member" on public.world_random_entries
  for insert to authenticated with check (created_by = auth.uid() and public.is_world_member(world_id));
create policy "world_random_entries_delete_own_or_world_owner" on public.world_random_entries
  for delete to authenticated using (
    created_by = auth.uid()
    or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
  );


-- Eigene Badges von Account zu Account (Redaktion): Badge-Definitionen ohne Welt (world_id = null) gehören zum Account der Gestalterin.
-- Gestalten darf jede:r. Verleihen darf nur, wer das Badge gestaltet hat, und nur an Freund:innen. Sehen dürfen es alle Angemeldeten
-- (nur Name, Symbol, Farbe, Beschreibung); wer es bekommen hat, sieht man wie bei den anderen Abzeichen (eigene Sammlung bzw. Freund:innen).
alter table public.badge_defs alter column world_id drop not null;

alter policy "badge_defs_select_member" on public.badge_defs
  using (world_id is null or public.is_world_member(world_id));

alter policy "badge_defs_insert_member" on public.badge_defs
  with check (created_by = auth.uid() and (world_id is null or public.is_world_member(world_id)));

alter policy "badge_awards_insert" on public.badge_awards
  with check (
    (badge_key like 'auto:%' and character_id is not null and awarded_by is null and exists (
      select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid()
    ))
    or (badge_key like 'account:%' and user_id = auth.uid() and awarded_by is null)
    or (badge_key like 'custom:%' and character_id is not null and def_id is not null and awarded_by = auth.uid() and exists (
      select 1
      from public.badge_defs d
      join public.characters c on c.world_id = d.world_id
      where d.id = def_id and c.id = character_id
        and (d.created_by = auth.uid() or exists (select 1 from public.worlds w where w.id = d.world_id and w.created_by = auth.uid()))
    ))
    or (badge_key = 'custom:' || def_id::text and user_id is not null and user_id <> auth.uid() and def_id is not null and awarded_by = auth.uid()
      and public.is_friend_of(user_id)
      and exists (select 1 from public.badge_defs d where d.id = def_id and d.world_id is null and d.created_by = auth.uid()))
  );

-- ===== Neues Kapitel = neue Szene (migration_scene_chapters.sql) =====
-- Neues Kapitel = neue Szene: Die Folgeszene verweist auf die vorherige, die vorherige wird abgeschlossen (und bekommt auf Wunsch eine Zusammenfassung).
alter table public.story_posts
  add column if not exists previous_story_id uuid references public.story_posts (id) on delete set null;

-- Höchstens eine Folgeszene je Szene
create unique index if not exists story_posts_previous_unique on public.story_posts (previous_story_id) where previous_story_id is not null;

-- Schließt die vorherige Szene ab. Erlaubt, wenn die Folgeszene von dir stammt und auf sie verweist und du in der alten Szene mitgespielt hast
-- (angelegt, Beitrag geschrieben) oder Welt-Besitzer:in bist.
create or replace function public.finish_scene_for_next(p_previous uuid, p_next uuid, p_recap text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_world uuid;
  v_recap text := nullif(btrim(coalesce(p_recap, '')), '');
begin
  select world_id into v_world from public.story_posts where id = p_previous;
  if v_world is null then
    raise exception 'Szene nicht gefunden';
  end if;
  if not exists (
    select 1 from public.story_posts n
    join public.characters c on c.id = n.character_id
    where n.id = p_next and n.previous_story_id = p_previous and n.world_id = v_world and c.owner_id = auth.uid()
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if not (
    exists (select 1 from public.story_posts p join public.characters c on c.id = p.character_id where p.id = p_previous and c.owner_id = auth.uid())
    or exists (select 1 from public.story_entries e join public.characters c on c.id = e.character_id where e.story_post_id = p_previous and c.owner_id = auth.uid())
    or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = auth.uid())
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if v_recap is not null and char_length(v_recap) > 30000 then
    raise exception 'Die Zusammenfassung ist zu lang.';
  end if;
  update public.story_posts
    set locked = true,
        recap = coalesce(v_recap, recap),
        recap_by = case when v_recap is null then recap_by else auth.uid() end,
        recap_at = case when v_recap is null then recap_at else now() end
    where id = p_previous;
end;
$$;

revoke all on function public.finish_scene_for_next(uuid, uuid, text) from public, anon;
grant execute on function public.finish_scene_for_next(uuid, uuid, text) to authenticated;

-- ===== Folgeszene nachträglich ändern (migration_scene_chapter_link.sql) =====
-- Verknüpfung „Folgeszene“ nachträglich ändern: Die Datenbank sorgt dafür, dass die vorherige Szene aus derselben Welt stammt, nicht die Szene selbst ist und keine Kette im Kreis läuft.
create or replace function public.story_posts_check_previous()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  cur uuid;
  depth int := 0;
  v_world uuid;
begin
  if new.previous_story_id is null then
    return new;
  end if;
  if new.previous_story_id = new.id then
    raise exception 'Eine Szene kann nicht auf sich selbst folgen';
  end if;
  select world_id into v_world from public.story_posts where id = new.previous_story_id;
  if v_world is distinct from new.world_id then
    raise exception 'Die vorherige Szene muss aus derselben Welt sein';
  end if;
  cur := new.previous_story_id;
  while cur is not null and depth < 1000 loop
    if cur = new.id then
      raise exception 'Die Szenen würden im Kreis laufen';
    end if;
    select previous_story_id into cur from public.story_posts where id = cur;
    depth := depth + 1;
  end loop;
  return new;
end;
$$;

drop trigger if exists story_posts_check_previous_trg on public.story_posts;
create trigger story_posts_check_previous_trg
  before insert or update of previous_story_id on public.story_posts
  for each row execute function public.story_posts_check_previous();

-- ===== Kapitel-Marken bearbeiten und datieren (migration_chapter_edit.sql) =====
-- Kapitel-Marken in einer Szene (story_entries.kind = 'chapter') lassen sich nachträglich bearbeiten und datieren.
-- Das Datum steht im Kalender der Welt und taucht auf Zeitleiste und Kalender auf.
alter table public.story_entries add column if not exists event_year integer;
alter table public.story_entries add column if not exists event_month smallint;
alter table public.story_entries add column if not exists event_day smallint;
alter table public.story_entries drop constraint if exists story_entries_event_ranges;
alter table public.story_entries add constraint story_entries_event_ranges check (
  (event_month is null or event_month between 1 and 99) and (event_day is null or event_day between 1 and 999)
);
create index if not exists story_entries_event_idx on public.story_entries (event_year) where event_year is not null;

-- Außer der Schreibenden dürfen auch die Autor:in der Szene und die Welt-Besitzer:in eine Kapitel-Marke ändern.
drop policy if exists "story_entries_update_chapter_staff" on public.story_entries;
create policy "story_entries_update_chapter_staff" on public.story_entries
  for update to authenticated using (
    kind = 'chapter' and (
      exists (select 1 from public.story_posts sp join public.characters c on c.id = sp.character_id where sp.id = story_post_id and c.owner_id = auth.uid())
      or exists (select 1 from public.story_posts sp join public.worlds w on w.id = sp.world_id where sp.id = story_post_id and w.created_by = auth.uid())
    )
  ) with check (
    kind = 'chapter' and (
      exists (select 1 from public.story_posts sp join public.characters c on c.id = sp.character_id where sp.id = story_post_id and c.owner_id = auth.uid())
      or exists (select 1 from public.story_posts sp join public.worlds w on w.id = sp.world_id where sp.id = story_post_id and w.created_by = auth.uid())
    )
  );

-- ===== Kapitel-Marke in eigene Szene umwandeln (migration_chapter_to_scene.sql) =====
-- Kapitel-Marke in einer Szene → eigene Szene („Neues Kapitel = neue Szene“ auch für ältere Kapitel).
-- Die neue Szene bekommt den Namen und das Datum des Kapitels und folgt auf die alte Szene. Der erste Beitrag nach der Marke wird ihr Eröffnungstext,
-- alle weiteren Beiträge ziehen mit um. Die alte Szene wird abgeschlossen (Zusammenfassung = die des Kapitels, falls sie noch keine hat);
-- der Zug (wer ist dran) geht an die neue Szene. Hängt schon eine Folgeszene an der alten, folgt sie danach der neuen.
create or replace function public.chapter_to_scene(p_entry uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.story_entries%rowtype;
  s public.story_posts%rowtype;
  o public.story_entries%rowtype;
  v_new uuid;
  v_next uuid;
  v_recap text;
begin
  select * into m from public.story_entries where id = p_entry and kind = 'chapter';
  if not found then
    raise exception 'Kapitel nicht gefunden';
  end if;
  select * into s from public.story_posts where id = m.story_post_id;
  if not (
    exists (select 1 from public.characters c where c.id = s.character_id and c.owner_id = auth.uid())
    or exists (select 1 from public.characters c where c.id = m.character_id and c.owner_id = auth.uid())
    or exists (select 1 from public.worlds w where w.id = s.world_id and w.created_by = auth.uid())
  ) then
    raise exception 'Keine Berechtigung';
  end if;

  select * into o from public.story_entries
    where story_post_id = s.id and created_at > m.created_at and kind in ('entry', 'narrator') and roll_label is null
    order by created_at limit 1;

  select id into v_next from public.story_posts where previous_story_id = s.id;
  if v_next is not null then
    update public.story_posts set previous_story_id = null where id = v_next;
  end if;

  insert into public.story_posts (world_id, character_id, arc_id, title, content, tags, is_private, locked, narrator, location,
                                  event_year, event_month, event_day, previous_story_id, turn_character_id, turn_set_at, created_at)
  values (s.world_id, coalesce(o.character_id, m.character_id), s.arc_id, coalesce(nullif(btrim(m.chapter_title), ''), m.content),
          coalesce(o.content, ''), '{}', s.is_private, false, coalesce(o.kind = 'narrator', false), s.location,
          m.event_year, m.event_month, m.event_day, s.id, s.turn_character_id, s.turn_set_at, coalesce(o.created_at, m.created_at))
  returning id into v_new;

  if s.is_private then
    insert into public.story_post_viewers (story_post_id, character_id)
      select v_new, v.character_id from public.story_post_viewers v where v.story_post_id = s.id
      on conflict do nothing;
  end if;

  update public.story_entries set story_post_id = v_new
    where story_post_id = s.id and created_at > m.created_at and (o.id is null or id <> o.id);
  delete from public.story_entries where id = m.id or id = o.id;

  if v_next is not null then
    update public.story_posts set previous_story_id = v_new where id = v_next;
  end if;

  v_recap := nullif(btrim(coalesce(m.chapter_summary, '')), '');
  update public.story_posts
    set locked = true, turn_character_id = null, turn_set_at = null, ai_summary = null, ai_summary_count = null,
        recap = coalesce(recap, case when v_recap is null then null
                                     else '<p>' || replace(replace(replace(v_recap, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</p>' end),
        recap_by = case when recap is null and v_recap is not null then auth.uid() else recap_by end,
        recap_at = case when recap is null and v_recap is not null then now() else recap_at end
    where id = s.id;

  return v_new;
end;
$$;

revoke all on function public.chapter_to_scene(uuid) from public, anon;
grant execute on function public.chapter_to_scene(uuid) to authenticated;

-- ===== Ereignis aus einer Story-Nachricht (migration_event_from_entry.sql) =====
-- Aus einer Nachricht in der Story ein Ereignis machen: Die Wiki-Seite (Art „Ereignis“) merkt sich Nachricht und Szene,
-- damit die Zeitleiste/der Kalender zur Nachricht zurückführen und die Nachricht als „markiert“ erscheint.
alter table public.wiki_pages add column if not exists source_entry_id uuid references public.story_entries (id) on delete set null;
alter table public.wiki_pages add column if not exists source_story_id uuid references public.story_posts (id) on delete set null;
create index if not exists wiki_pages_source_entry_idx on public.wiki_pages (source_entry_id) where source_entry_id is not null;
create index if not exists wiki_pages_source_story_idx on public.wiki_pages (source_story_id) where source_story_id is not null;

-- ===== Welt-Admins (migration_world_admins.sql) =====
-- Welt-Admins: Die Besitzer:in kann Mitglieder zu Admins ernennen. Admins dürfen die Welt bearbeiten (Name, Bild, Beschreibung), Freund:innen einladen,
-- normale Mitglieder entfernen und Szenen moderieren (anpinnen, abschließen, archivieren). Löschen der Welt, Admins ernennen/entziehen und
-- das Entfernen anderer Admins bleibt bei der Besitzer:in.
alter table public.world_members add column if not exists role text not null default 'member';
alter table public.world_members add constraint world_members_role_check check (role in ('member', 'admin'));

create or replace function public.is_world_admin(_world_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (select 1 from public.worlds w where w.id = _world_id and w.created_by = auth.uid())
      or exists (select 1 from public.world_members wm where wm.world_id = _world_id and wm.user_id = auth.uid() and wm.role = 'admin');
$$;

revoke all on function public.is_world_admin(uuid) from public, anon;
grant execute on function public.is_world_admin(uuid) to authenticated;

-- Die Besitzer:in einer Welt darf nicht wechseln (sonst könnte eine Admin sich zur Besitzer:in machen)
create or replace function public.worlds_keep_owner()
returns trigger
language plpgsql
as $$
begin
  if new.created_by is distinct from old.created_by then
    raise exception 'Die Besitzer:in einer Welt lässt sich nicht ändern';
  end if;
  return new;
end;
$$;

create trigger worlds_keep_owner_trg before update on public.worlds for each row execute function public.worlds_keep_owner();

alter policy "worlds_update_own" on public.worlds using (public.is_world_admin(id));

alter policy "world_members_insert" on public.world_members with check (
  role = 'member' and (
  user_id = auth.uid()
  or (public.is_world_admin(world_id) and public.is_friend_of(user_id))
  )
);

alter policy "world_members_delete_own" on public.world_members using (
  user_id = auth.uid()
  or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
  or (
    public.is_world_admin(world_id)
    and role = 'member'
    and not exists (select 1 from public.worlds w where w.id = world_id and w.created_by = world_members.user_id)
  )
);

-- Nur die Besitzer:in ändert Rollen (Mitglied ↔ Admin); niemand ändert die eigene Rolle über andere Wege
create policy "world_members_update_role" on public.world_members
  for update to authenticated
  using (exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid()))
  with check (exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid()));

alter policy "story_posts_update_world_owner" on public.story_posts using (public.is_world_admin(world_id));

-- ===== Bezeichnung von Kapitel-Marken (migration_chapter_label.sql) =====
-- Kapitel-Marken bekommen eine frei wählbare Bezeichnung statt „Kapitel N“ (z. B. „Teil 2“, „Akt III“, „Nachspiel“); leer = „Kapitel N“.
alter table public.story_entries add column if not exists chapter_label text;
alter table public.story_entries drop constraint if exists story_entries_chapter_label_len;
alter table public.story_entries add constraint story_entries_chapter_label_len check (chapter_label is null or char_length(chapter_label) <= 40);

-- ===== Kurzbeschreibung von Szenen (migration_scene_short_summary.sql) =====
-- Kurzbeschreibung einer Szene (höchstens 300 Zeichen): erscheint kompakt auf der Zeitleiste, damit man sofort sieht, worum es geht.
alter table public.story_posts add column if not exists short_summary text;
alter table public.story_posts drop constraint if exists story_posts_short_summary_len;
alter table public.story_posts add constraint story_posts_short_summary_len check (short_summary is null or char_length(short_summary) <= 300);

-- ===== Ort, Zeit, Datum, Kurzbeschreibung für alle Mitspielenden (migration_scene_meta_rpc.sql) =====
-- Ort, Zeit, Datum und Kurzbeschreibung einer Szene dürfen alle ändern, die in der Welt mitspielen (und die Welt-Besitzer:in/Admins), nicht nur die Autor:in.
-- Geheime Szenen: nur wer sie sehen darf (Autor:in, ausgewählte Charaktere, Welt-Besitzer:in).
create or replace function public.set_scene_meta(
  p_story_post_id uuid,
  p_location text, p_in_world_time text, p_short_summary text,
  p_year integer, p_month smallint, p_day smallint,
  p_end_year integer, p_end_month smallint, p_end_day smallint
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_world uuid;
  v_private boolean;
begin
  select world_id, is_private into v_world, v_private from public.story_posts where id = p_story_post_id;
  if v_world is null then
    raise exception 'Szene nicht gefunden';
  end if;
  if not (
    exists (select 1 from public.characters c where c.owner_id = auth.uid() and c.world_id = v_world)
    or public.is_world_admin(v_world)
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if v_private and not (
    exists (select 1 from public.story_posts p join public.characters c on c.id = p.character_id where p.id = p_story_post_id and c.owner_id = auth.uid())
    or exists (select 1 from public.story_post_viewers v join public.characters c on c.id = v.character_id where v.story_post_id = p_story_post_id and c.owner_id = auth.uid())
    or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = auth.uid())
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if char_length(coalesce(p_short_summary, '')) > 300 or char_length(coalesce(p_location, '')) > 80 or char_length(coalesce(p_in_world_time, '')) > 80 then
    raise exception 'Eingabe zu lang';
  end if;
  update public.story_posts
    set location = nullif(btrim(coalesce(p_location, '')), ''),
        in_world_time = nullif(btrim(coalesce(p_in_world_time, '')), ''),
        short_summary = nullif(btrim(coalesce(p_short_summary, '')), ''),
        event_year = p_year, event_month = p_month, event_day = p_day,
        event_end_year = p_end_year, event_end_month = p_end_month, event_end_day = p_end_day
    where id = p_story_post_id;
end;
$$;

revoke all on function public.set_scene_meta(uuid, text, text, text, integer, smallint, smallint, integer, smallint, smallint) from public, anon;
grant execute on function public.set_scene_meta(uuid, text, text, text, integer, smallint, smallint, integer, smallint, smallint) to authenticated;

-- Migration: Bilder im Redaktions-Chat (Account-Chat)
-- Nachrichten dürfen ein Bild haben; dann darf der Text leer sein. Hochgeladen wird in den bestehenden Bucket "chat-media".

alter table public.account_messages add column if not exists image_url text;

alter table public.account_messages drop constraint if exists account_messages_content_check;
alter table public.account_messages drop constraint if exists account_messages_content_or_image;
alter table public.account_messages
  add constraint account_messages_content_or_image check (
    char_length(content) <= 4000 and (char_length(content) >= 1 or image_url is not null)
  );

-- Migration: Welt-Chat und Gruppenchats im Redaktions-Chat
-- * kind: 'direct' (1:1, wie bisher), 'group' (frei angelegt, Name + Mitglieder), 'world' (ein Chat pro Welt).
-- * Der Welt-Chat wird automatisch angelegt; seine Mitglieder sind genau die Mitglieder der Welt
--   (Trigger auf world_members). Name und Bild kommen live aus der Welt.
-- * Gruppen: die Ersteller:in legt an (nur mit Freund:innen), benennt um, fügt hinzu und entfernt;
--   jede:r kann selbst gehen. Verlässt die Ersteller:in die Gruppe, wird die am längsten dabei Seiende zur Verwalter:in.

alter table public.account_chats add column if not exists kind text not null default 'direct';
alter table public.account_chats add column if not exists name text;
alter table public.account_chats add column if not exists avatar_url text;
alter table public.account_chats add column if not exists world_id uuid references public.worlds (id) on delete cascade;
alter table public.account_chat_participants add column if not exists joined_at timestamptz not null default now();

alter table public.account_chats drop constraint if exists account_chats_kind_check;
alter table public.account_chats add constraint account_chats_kind_check check (kind in ('direct', 'group', 'world'));
alter table public.account_chats drop constraint if exists account_chats_world_shape;
alter table public.account_chats add constraint account_chats_world_shape check ((kind = 'world') = (world_id is not null));
alter table public.account_chats drop constraint if exists account_chats_name_length;
alter table public.account_chats add constraint account_chats_name_length check (name is null or char_length(name) between 1 and 60);

create unique index if not exists account_chats_world_uidx on public.account_chats (world_id) where kind = 'world';

-- 1:1-Chats dürfen nicht mit einer (zufällig zweiköpfigen) Gruppe verwechselt werden.
create or replace function public.start_account_chat(p_other uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_chat uuid;
begin
  if v_me is null then
    raise exception 'Nicht angemeldet.';
  end if;
  if p_other is null or p_other = v_me then
    raise exception 'Ungültige Person.';
  end if;
  if not public.is_friend_of(p_other) then
    raise exception 'Nur mit Freund:innen möglich.';
  end if;

  select c.id into v_chat
  from public.account_chats c
  where c.kind = 'direct'
    and exists (select 1 from public.account_chat_participants a where a.chat_id = c.id and a.user_id = v_me)
    and exists (select 1 from public.account_chat_participants b where b.chat_id = c.id and b.user_id = p_other)
    and (select count(*) from public.account_chat_participants x where x.chat_id = c.id) = 2
  limit 1;

  if v_chat is null then
    insert into public.account_chats (created_by) values (v_me) returning id into v_chat;
    insert into public.account_chat_participants (chat_id, user_id) values (v_chat, v_me), (v_chat, p_other);
  end if;

  return v_chat;
end;
$$;

-- Welt-Chat: legt ihn bei Bedarf an (nur intern, von den Triggern genutzt).
create or replace function public.ensure_world_chat(p_world uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chat uuid;
  v_owner uuid;
begin
  select id into v_chat from public.account_chats where kind = 'world' and world_id = p_world;
  if v_chat is not null then
    return v_chat;
  end if;
  select created_by into v_owner from public.worlds where id = p_world;
  if v_owner is null then
    return null;
  end if;
  insert into public.account_chats (created_by, kind, world_id)
  values (v_owner, 'world', p_world)
  on conflict (world_id) where kind = 'world' do nothing
  returning id into v_chat;
  if v_chat is null then
    select id into v_chat from public.account_chats where kind = 'world' and world_id = p_world;
  end if;
  return v_chat;
end;
$$;

revoke all on function public.ensure_world_chat(uuid) from public, anon, authenticated;

create or replace function public.world_members_chat_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chat uuid;
begin
  if tg_op = 'INSERT' then
    v_chat := public.ensure_world_chat(new.world_id);
    if v_chat is not null then
      insert into public.account_chat_participants (chat_id, user_id)
      values (v_chat, new.user_id)
      on conflict do nothing;
    end if;
    return new;
  end if;
  delete from public.account_chat_participants p
  using public.account_chats c
  where c.id = p.chat_id and c.kind = 'world' and c.world_id = old.world_id and p.user_id = old.user_id;
  return old;
end;
$$;

drop trigger if exists world_members_chat_sync_trg on public.world_members;
create trigger world_members_chat_sync_trg
  after insert or delete on public.world_members
  for each row execute function public.world_members_chat_sync();

-- Bestehende Welten: Chat anlegen und alle aktuellen Mitglieder eintragen.
do $$
declare
  w record;
  v_chat uuid;
begin
  for w in select id from public.worlds loop
    v_chat := public.ensure_world_chat(w.id);
    if v_chat is not null then
      insert into public.account_chat_participants (chat_id, user_id)
      select v_chat, m.user_id from public.world_members m where m.world_id = w.id
      on conflict do nothing;
    end if;
  end loop;
end;
$$;

-- Gruppe anlegen: Name und mindestens zwei weitere Personen, alle müssen mit der Ersteller:in befreundet sein.
create or replace function public.create_account_group(p_name text, p_members uuid[])
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_others uuid[];
  v_other uuid;
  v_chat uuid;
begin
  if v_me is null then
    raise exception 'Nicht angemeldet.';
  end if;
  if char_length(v_name) not between 1 and 60 then
    raise exception 'Bitte einen Gruppennamen angeben (bis 60 Zeichen).';
  end if;
  select coalesce(array_agg(distinct m), '{}') into v_others from unnest(coalesce(p_members, '{}')) m where m <> v_me;
  if coalesce(array_length(v_others, 1), 0) < 2 then
    raise exception 'Eine Gruppe braucht mindestens zwei weitere Personen.';
  end if;
  if array_length(v_others, 1) > 49 then
    raise exception 'Eine Gruppe kann höchstens 50 Personen haben.';
  end if;
  foreach v_other in array v_others loop
    if not public.is_friend_of(v_other) then
      raise exception 'Nur mit Freund:innen möglich.';
    end if;
  end loop;

  insert into public.account_chats (created_by, kind, name) values (v_me, 'group', v_name) returning id into v_chat;
  insert into public.account_chat_participants (chat_id, user_id)
  select v_chat, u from unnest(array_append(v_others, v_me)) u;
  return v_chat;
end;
$$;

-- Gruppe umbenennen / Bild ändern (nur die Verwalter:in).
create or replace function public.update_account_group(p_chat uuid, p_name text, p_avatar_url text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
begin
  if char_length(v_name) not between 1 and 60 then
    raise exception 'Bitte einen Gruppennamen angeben (bis 60 Zeichen).';
  end if;
  update public.account_chats
    set name = v_name, avatar_url = nullif(btrim(coalesce(p_avatar_url, '')), '')
    where id = p_chat and kind = 'group' and created_by = auth.uid();
  if not found then
    raise exception 'Das darf nur die Verwalter:in der Gruppe.';
  end if;
end;
$$;

-- Personen zur Gruppe hinzufügen (nur die Verwalter:in, nur Freund:innen).
create or replace function public.add_account_group_members(p_chat uuid, p_members uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_member uuid;
begin
  if not exists (select 1 from public.account_chats where id = p_chat and kind = 'group' and created_by = v_me) then
    raise exception 'Das darf nur die Verwalter:in der Gruppe.';
  end if;
  foreach v_member in array coalesce(p_members, '{}') loop
    if not public.is_friend_of(v_member) then
      raise exception 'Nur mit Freund:innen möglich.';
    end if;
    insert into public.account_chat_participants (chat_id, user_id) values (p_chat, v_member) on conflict do nothing;
  end loop;
  if (select count(*) from public.account_chat_participants where chat_id = p_chat) > 50 then
    raise exception 'Eine Gruppe kann höchstens 50 Personen haben.';
  end if;
end;
$$;

-- Aus der Gruppe gehen (jede:r selbst) oder jemanden entfernen (Verwalter:in).
create or replace function public.remove_account_group_member(p_chat uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_creator uuid;
  v_next uuid;
begin
  select created_by into v_creator from public.account_chats where id = p_chat and kind = 'group';
  if v_creator is null then
    raise exception 'Gruppe nicht gefunden.';
  end if;
  if p_user <> v_me and v_creator <> v_me then
    raise exception 'Das darf nur die Verwalter:in der Gruppe.';
  end if;
  delete from public.account_chat_participants where chat_id = p_chat and user_id = p_user;

  select user_id into v_next from public.account_chat_participants where chat_id = p_chat order by joined_at, user_id limit 1;
  if v_next is null then
    delete from public.account_chats where id = p_chat;
  elsif p_user = v_creator then
    update public.account_chats set created_by = v_next where id = p_chat;
  end if;
end;
$$;

revoke all on function public.create_account_group(text, uuid[]) from public, anon;
revoke all on function public.update_account_group(uuid, text, text) from public, anon;
revoke all on function public.add_account_group_members(uuid, uuid[]) from public, anon;
revoke all on function public.remove_account_group_member(uuid, uuid) from public, anon;
grant execute on function public.create_account_group(text, uuid[]) to authenticated;
grant execute on function public.update_account_group(uuid, text, text) to authenticated;
grant execute on function public.add_account_group_members(uuid, uuid[]) to authenticated;
grant execute on function public.remove_account_group_member(uuid, uuid) to authenticated;

-- Migration: Videos im Chat
-- Videos liegen wie Bilder im Bucket "chat-media" (Nachrichten-Spalte `image_url`, erkannt an der Dateiendung).
-- Dafür wird die Größengrenze des Buckets von 5 MB auf 50 MB angehoben (wie bei "post-media").

update storage.buckets set file_size_limit = 52428800 where id = 'chat-media';

-- Migration: Charaktere werden nicht mehr wirklich gelöscht
-- Das Löschen eines Charakters hat bisher per ON DELETE CASCADE seine Chat-Nachrichten, Story-Einträge, Szenen,
-- Beiträge, Kommentare, Stories, Beziehungen, ChaBo und mehr mitgelöscht. Jetzt setzt „Löschen“ nur noch `deleted_at`:
-- Der Charakter taucht in keiner Auswahl mehr auf, alles, was er geschrieben hat, bleibt unverändert sichtbar.
-- Wiederherstellen = `deleted_at` wieder auf null.

alter table public.characters add column if not exists deleted_at timestamptz;

create index if not exists characters_active_idx on public.characters (world_id) where deleted_at is null;

-- Migration: Freundschaft beenden verliert keine Gespräche mehr
-- Beiträge von Charakteren der eigenen Welten sind für Weltmitglieder schon sichtbar (posts_select_world_member).
-- Ihre Kommentare und Reaktionen waren es nur für Freund:innen: Wer jemanden als Freund:in entfernte, sah danach
-- zwar den Beitrag, aber nicht mehr die Unterhaltung darunter (auch die eigenen Kommentare nicht).
-- Jetzt gilt für Kommentare und Reaktionen dieselbe Sichtbarkeit wie für den Beitrag.

drop policy if exists "comments_select_world_member" on public.comments;
create policy "comments_select_world_member" on public.comments
  for select to authenticated using (
    exists (
      select 1 from public.posts p
      where p.id = comments.post_id and public.is_world_member_character(p.character_id)
    )
  );

alter policy "reactions_select_post_visible" on public.reactions using (
  (post_id is not null) and exists (
    select 1
    from public.posts p
    join public.characters pc on pc.id = p.character_id
    where p.id = reactions.post_id
      and (
        pc.owner_id = auth.uid()
        or public.is_friend_of(pc.owner_id)
        or public.is_followed_world_character(pc.id)
        or public.is_world_member(pc.world_id)
      )
  )
);

-- Migration: Redaktions-Chat: Antworten, Reaktionen, Anheften, @-Erwähnungen
-- * reply_to_id: Antwort auf eine Nachricht (bleibt leer, wenn die Ursprungsnachricht gelöscht wird).
-- * account_message_reactions: Emoji-Reaktionen pro Account (jede:r Mitglied darf reagieren, eigene entfernen).
-- * pinned_at/pinned_by: angeheftete Nachrichten; anheften dürfen alle Mitglieder (über die Funktion).
-- * mentioned_user_ids: bei der Nachricht erwähnte Accounts (Benachrichtigung auch bei stummem Chat).

alter table public.account_messages add column if not exists reply_to_id uuid references public.account_messages (id) on delete set null;
alter table public.account_messages add column if not exists pinned_at timestamptz;
alter table public.account_messages add column if not exists pinned_by uuid references public.profiles (id) on delete set null;
alter table public.account_messages add column if not exists mentioned_user_ids uuid[] not null default '{}';

create index if not exists account_messages_pinned_idx on public.account_messages (chat_id, pinned_at) where pinned_at is not null;

create table if not exists public.account_message_reactions (
  message_id uuid not null references public.account_messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 64),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

alter table public.account_message_reactions enable row level security;

create or replace function public.can_see_account_message(p_message_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.account_messages m
    where m.id = p_message_id and public.is_account_chat_member(m.chat_id)
  );
$$;

revoke all on function public.can_see_account_message(uuid) from public, anon;
grant execute on function public.can_see_account_message(uuid) to authenticated;

drop policy if exists "account_message_reactions_select" on public.account_message_reactions;
create policy "account_message_reactions_select" on public.account_message_reactions
  for select to authenticated using (public.can_see_account_message(message_id));

drop policy if exists "account_message_reactions_insert" on public.account_message_reactions;
create policy "account_message_reactions_insert" on public.account_message_reactions
  for insert to authenticated with check (user_id = auth.uid() and public.can_see_account_message(message_id));

drop policy if exists "account_message_reactions_delete" on public.account_message_reactions;
create policy "account_message_reactions_delete" on public.account_message_reactions
  for delete to authenticated using (user_id = auth.uid());

alter publication supabase_realtime add table public.account_message_reactions;

-- Anheften / Lösen: jedes Mitglied des Chats.
create or replace function public.set_account_message_pin(p_message uuid, p_pin boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chat uuid;
begin
  select chat_id into v_chat from public.account_messages where id = p_message;
  if v_chat is null or not public.is_account_chat_member(v_chat) then
    raise exception 'Keine Berechtigung';
  end if;
  update public.account_messages
    set pinned_at = case when p_pin then now() else null end,
        pinned_by = case when p_pin then auth.uid() else null end
    where id = p_message;
end;
$$;

revoke all on function public.set_account_message_pin(uuid, boolean) from public, anon;
grant execute on function public.set_account_message_pin(uuid, boolean) to authenticated;

-- Migration: Atmosphäre einer Szene (Hintergrundbild und Musik-Link)
-- Wie Ort/Zeit/Datum dürfen alle ändern, die in der Welt mitspielen (und Admins); bei geheimen Szenen nur, wer sie sehen darf.

alter table public.story_posts add column if not exists ambience_image_url text;
alter table public.story_posts add column if not exists ambience_music_url text;

create or replace function public.set_scene_ambience(p_story_post_id uuid, p_image text, p_music text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_world uuid;
  v_private boolean;
begin
  select world_id, is_private into v_world, v_private from public.story_posts where id = p_story_post_id;
  if v_world is null then
    raise exception 'Szene nicht gefunden';
  end if;
  if not (
    exists (select 1 from public.characters c where c.owner_id = auth.uid() and c.world_id = v_world and c.deleted_at is null)
    or public.is_world_admin(v_world)
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if v_private and not (
    exists (select 1 from public.story_posts p join public.characters c on c.id = p.character_id where p.id = p_story_post_id and c.owner_id = auth.uid())
    or exists (select 1 from public.story_post_viewers v join public.characters c on c.id = v.character_id where v.story_post_id = p_story_post_id and c.owner_id = auth.uid())
    or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = auth.uid())
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if char_length(coalesce(p_image, '')) > 500 or char_length(coalesce(p_music, '')) > 500 then
    raise exception 'Eingabe zu lang';
  end if;
  update public.story_posts
    set ambience_image_url = nullif(btrim(coalesce(p_image, '')), ''),
        ambience_music_url = nullif(btrim(coalesce(p_music, '')), '')
    where id = p_story_post_id;
end;
$$;

revoke all on function public.set_scene_ambience(uuid, text, text) from public, anon;
grant execute on function public.set_scene_ambience(uuid, text, text) to authenticated;

-- Migration: Spoiler-Marke für ganze Szenen und einzelne Story-Nachrichten
-- Markierte Szenen/Nachrichten werden in der App verborgen, bis man sie anklickt. Gesetzt wird die Marke von den
-- bisherigen Berechtigten (Autor:in bzw. Welt-Besitzer:in, über die vorhandenen Update-Policies).

alter table public.story_posts add column if not exists is_spoiler boolean not null default false;
alter table public.story_entries add column if not exists is_spoiler boolean not null default false;

-- Migration: Chat nur für eine Szene (außerhalb des Spiels, zwischen den Accounts)
-- Neue Art kind = 'scene' bei account_chats. Der Chat gehört zu genau einer Szene (story_post_id) und taucht nicht in der
-- Chatliste oder der Chat-Blase auf, sondern nur in der Szene selbst (Reiter „Chat“ neben Schreiben und Würfeln).
-- Mitglieder: wer die Szene geschrieben hat oder mitschreibt, plus alle, die den Reiter öffnen (und die Szene sehen dürfen).

alter table public.account_chats add column if not exists story_post_id uuid references public.story_posts (id) on delete cascade;

alter table public.account_chats drop constraint if exists account_chats_kind_check;
alter table public.account_chats add constraint account_chats_kind_check check (kind in ('direct', 'group', 'world', 'scene'));
alter table public.account_chats drop constraint if exists account_chats_scene_shape;
alter table public.account_chats add constraint account_chats_scene_shape check ((kind = 'scene') = (story_post_id is not null));

create unique index if not exists account_chats_scene_uidx on public.account_chats (story_post_id) where kind = 'scene';

-- Öffnet den Chat der Szene (legt ihn bei Bedarf an) und trägt die aufrufende Person ein.
-- Erlaubt: wer in der Welt mitspielt (mindestens ein nicht gelöschter Charakter) oder Admin ist; bei geheimen Szenen nur, wer sie sehen darf.
create or replace function public.open_scene_chat(p_story_post_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_world uuid;
  v_private boolean;
  v_chat uuid;
begin
  if v_me is null then
    raise exception 'Nicht angemeldet.';
  end if;
  select world_id, is_private into v_world, v_private from public.story_posts where id = p_story_post_id;
  if v_world is null then
    raise exception 'Szene nicht gefunden.';
  end if;
  if not (
    exists (select 1 from public.characters c where c.owner_id = v_me and c.world_id = v_world and c.deleted_at is null)
    or public.is_world_admin(v_world)
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if v_private and not (
    exists (select 1 from public.story_posts p join public.characters c on c.id = p.character_id where p.id = p_story_post_id and c.owner_id = v_me)
    or exists (select 1 from public.story_post_viewers v join public.characters c on c.id = v.character_id where v.story_post_id = p_story_post_id and c.owner_id = v_me)
    or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = v_me)
  ) then
    raise exception 'Keine Berechtigung';
  end if;

  select id into v_chat from public.account_chats where kind = 'scene' and story_post_id = p_story_post_id;
  if v_chat is null then
    insert into public.account_chats (created_by, kind, story_post_id)
    values (v_me, 'scene', p_story_post_id)
    on conflict (story_post_id) where kind = 'scene' do nothing
    returning id into v_chat;
    if v_chat is null then
      select id into v_chat from public.account_chats where kind = 'scene' and story_post_id = p_story_post_id;
    else
      -- Beim Anlegen: alle, die in der Szene schon mitgeschrieben haben (und die Autor:in), kommen gleich mit hinein
      insert into public.account_chat_participants (chat_id, user_id)
      select v_chat, u.owner_id
      from (
        select c.owner_id from public.story_posts p join public.characters c on c.id = p.character_id where p.id = p_story_post_id
        union
        select c.owner_id from public.story_entries e join public.characters c on c.id = e.character_id where e.story_post_id = p_story_post_id
      ) u
      where (not v_private) or u.owner_id = v_me
        or exists (select 1 from public.story_post_viewers v join public.characters c2 on c2.id = v.character_id where v.story_post_id = p_story_post_id and c2.owner_id = u.owner_id)
        or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = u.owner_id)
        or exists (select 1 from public.story_posts p2 join public.characters c3 on c3.id = p2.character_id where p2.id = p_story_post_id and c3.owner_id = u.owner_id)
      on conflict do nothing;
    end if;
  end if;

  insert into public.account_chat_participants (chat_id, user_id) values (v_chat, v_me) on conflict do nothing;
  return v_chat;
end;
$$;

revoke all on function public.open_scene_chat(uuid) from public, anon;
grant execute on function public.open_scene_chat(uuid) to authenticated;


-- Migration: Wichtige Momente (Ausschnitte aus Szenen) und Zitate im Szenen-Chat
-- * scene_clips: ein gespeicherter Ausschnitt (eine oder mehrere Story-Nachrichten einer Szene) mit Titel und Notiz.
--   Der Wortlaut wird beim Speichern als Kopie (items) mitgespeichert und bleibt lesbar, auch wenn das Original
--   später geändert oder gelöscht wird. Er gehört der Spieler:in (privat).
-- * clip_collections: frei benannte Sammlungen pro Charakter (z. B. „Erinnerungen“, „Unfälle“); sie erscheinen im ChaBo.
-- * clip_collection_items: welcher Ausschnitt in welcher Sammlung steht (ein Ausschnitt kann in mehreren stehen).
-- * account_messages.quote: Zitat aus der Szene (Nachrichten oder Ausschnitt) in einer Chat-Nachricht des Szenen-Chats.

create table if not exists public.scene_clips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  story_post_id uuid references public.story_posts (id) on delete set null,
  scene_title text not null default '',
  title text not null check (char_length(title) between 1 and 120),
  note text check (note is null or char_length(note) <= 1000),
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists scene_clips_owner_idx on public.scene_clips (owner_id, created_at desc);

create table if not exists public.clip_collections (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create unique index if not exists clip_collections_name_uidx on public.clip_collections (character_id, lower(name));

create table if not exists public.clip_collection_items (
  collection_id uuid not null references public.clip_collections (id) on delete cascade,
  clip_id uuid not null references public.scene_clips (id) on delete cascade,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (collection_id, clip_id)
);

alter table public.scene_clips enable row level security;
alter table public.clip_collections enable row level security;
alter table public.clip_collection_items enable row level security;

-- Hilfsfunktion: gehört der Charakter dem aufrufenden Konto? (ohne Rekursion über die RLS von characters)
create or replace function public.owns_character(p_character_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (select 1 from public.characters c where c.id = p_character_id and c.owner_id = auth.uid());
$$;

revoke all on function public.owns_character(uuid) from public, anon;
grant execute on function public.owns_character(uuid) to authenticated;

drop policy if exists "scene_clips_own" on public.scene_clips;
create policy "scene_clips_own" on public.scene_clips
  for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "clip_collections_own" on public.clip_collections;
create policy "clip_collections_own" on public.clip_collections
  for all to authenticated using (public.owns_character(character_id)) with check (public.owns_character(character_id));

drop policy if exists "clip_collection_items_own" on public.clip_collection_items;
create policy "clip_collection_items_own" on public.clip_collection_items
  for all to authenticated
  using (exists (select 1 from public.scene_clips s where s.id = clip_id and s.owner_id = auth.uid()))
  with check (
    exists (select 1 from public.scene_clips s where s.id = clip_id and s.owner_id = auth.uid())
    and exists (select 1 from public.clip_collections k where k.id = collection_id and public.owns_character(k.character_id))
  );

alter table public.account_messages add column if not exists quote jsonb;


-- Migration: Eine Chat-Nachricht darf auch nur aus einem Zitat (Szene) bestehen, ohne Text und Bild.
alter table public.account_messages drop constraint if exists account_messages_content_or_image;
alter table public.account_messages add constraint account_messages_content_or_image
  check (char_length(content) <= 4000 and (char_length(content) >= 1 or image_url is not null or quote is not null));


-- Migration: Ausschnitte („Wichtige Momente“) lassen sich im Wiki für alle in der Welt zeigen.
-- * neue mitgelieferte Seitenart „Wichtiger Moment“ (für bestehende Welten nachgetragen, für neue per Trigger)
-- * scene_clips.wiki_page_id: die Wiki-Seite, die aus dem Ausschnitt entstanden ist (feste Kopie des Wortlauts)

alter table public.scene_clips add column if not exists wiki_page_id uuid references public.wiki_pages (id) on delete set null;

create or replace function public.seed_wiki_types(p_world uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  select created_by into v_owner from public.worlds where id = p_world;
  insert into public.wiki_types (world_id, id, label, plural, icon, color, hint, fields, outline, portrait, sort_order, created_by) values
    (p_world, 'ort', 'Ort', 'Orte', 'map-pin', 'sage', 'Städte, Landschaften, Gebäude',
      array['Art des Ortes','Lage','Einwohner','Herrschaft','Gegründet'], array['Beschreibung','Geschichte','Bewohner','Sehenswertes','Gerüchte'], false, 1, v_owner),
    (p_world, 'spezies', 'Spezies / Wesen', 'Spezies und Wesen', 'paw-print', 'peach', 'Völker, Rassen, Kreaturen',
      array['Art','Entstehung','Lebensdauer','Fähigkeiten','Schwäche'], array['Aussehen','Fähigkeiten und Schwächen','Lebensweise','Geschichte','Mythen und Irrtümer'], false, 2, v_owner),
    (p_world, 'organisation', 'Organisation / Haus', 'Organisationen und Häuser', 'users', 'plum', 'Fraktionen, Familien, Gruppen',
      array['Anführer:in','Sitz','Mitglieder','Gegründet','Ziele'], array['Überblick','Geschichte','Aufbau und Ränge','Mitglieder','Ziele und Gegner'], false, 3, v_owner),
    (p_world, 'person', 'Person', 'Personen', 'user', 'sky', 'Figuren der Welt, die keine Spielfigur sind',
      array['Alter','Beruf','Wohnort','Familie'], array['Wer ist die Person?','Lebensweg','Beziehungen','Geheimnisse'], true, 4, v_owner),
    (p_world, 'ereignis', 'Ereignis', 'Ereignisse', 'calendar-days', 'rose', 'Schlachten, Feste, Wendepunkte',
      array['Datum','Ort','Beteiligte','Folgen'], array['Was geschah?','Vorgeschichte','Ablauf','Folgen'], false, 5, v_owner),
    (p_world, 'mythos', 'Mythos', 'Mythen', 'scroll-text', 'gold', 'Legenden, Religionen, Bräuche',
      array['Herkunft','Verbreitung','Wahrheitsgehalt'], array['Die Erzählung','Ursprung','Deutungen','Was wirklich dahintersteckt'], false, 6, v_owner),
    (p_world, 'gegenstand', 'Gegenstand', 'Gegenstände', 'gem', 'slate', 'Waffen, Artefakte, Besonderes',
      array['Art','Besitzer:in','Herkunft','Wirkung'], array['Beschreibung','Geschichte','Kräfte und Preis','Aufenthaltsort'], false, 7, v_owner),
    (p_world, 'wichtiger_moment', 'Wichtiger Moment', 'Wichtige Momente', '🔖', 'gold', 'Ausschnitte aus Szenen für alle',
      array['Szene'], array[]::text[], false, 8, v_owner)
  on conflict (world_id, id) do nothing;
end;
$$;
revoke all on function public.seed_wiki_types(uuid) from public, anon, authenticated;

select public.seed_wiki_types(id) from public.worlds;


-- Migration: Eigene Emojis gelten weltübergreifend.
-- * Ein Emoji gehört dem Konto, das es hochgeladen hat, und ist in allen Welten (und Chats) für alle Konten sichtbar und nutzbar.
-- * Namen sind jetzt insgesamt eindeutig (vorher je Welt). world_id bleibt nur als Herkunft (alte Emojis) und ist optional.
-- * Löschen einer Welt löscht ihre Emojis nicht mehr.

alter table public.custom_emojis alter column world_id drop not null;
alter table public.custom_emojis drop constraint if exists custom_emojis_world_id_fkey;
alter table public.custom_emojis add constraint custom_emojis_world_id_fkey foreign key (world_id) references public.worlds (id) on delete set null;

drop index if exists public.custom_emojis_world_name_idx;
create unique index if not exists custom_emojis_name_idx on public.custom_emojis (name);

drop policy if exists "custom_emojis_select_member" on public.custom_emojis;
drop policy if exists "custom_emojis_select_all" on public.custom_emojis;
create policy "custom_emojis_select_all" on public.custom_emojis
  for select to authenticated using (true);

drop policy if exists "custom_emojis_insert_member" on public.custom_emojis;
drop policy if exists "custom_emojis_insert_own" on public.custom_emojis;
create policy "custom_emojis_insert_own" on public.custom_emojis
  for insert to authenticated with check (created_by = auth.uid());


-- Migration: Eigene Zufallslisten-Einträge bearbeiten.
-- Ändern dürfen die Person, die den Eintrag angelegt hat, und die Besitzerin der Welt (wie beim Löschen).
drop policy if exists "world_random_entries_update_own_or_world_owner" on public.world_random_entries;
create policy "world_random_entries_update_own_or_world_owner" on public.world_random_entries
  for update to authenticated
  using (
    created_by = auth.uid()
    or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
  )
  with check (
    char_length(text) between 1 and 200
    and (
      created_by = auth.uid()
      or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
    )
  );


-- Migration: Online/Offline je Charakter (grüner/grauer Punkt). Gilt, bis die Besitzer:in es ändert.
-- Ersetzt den Chat-Status („AFK“, „denkt nach“ …), der nur im Browser lebte.
alter table public.characters add column if not exists presence_online boolean not null default false;


-- Migration: „Mit dabei“ – Charaktere, die beim Anlegen einer Szene als sicher beteiligt verlinkt werden.
-- Sehen darf die Liste, wer die Szene sehen darf; eintragen und ändern darf die Autor:in der Szene.
create table if not exists public.story_post_cast (
  story_post_id uuid not null references public.story_posts (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_post_id, character_id)
);

alter table public.story_post_cast enable row level security;

drop policy if exists "story_post_cast_select" on public.story_post_cast;
create policy "story_post_cast_select" on public.story_post_cast
  for select to authenticated using (
    exists (select 1 from public.story_posts sp where sp.id = story_post_id)
  );

drop policy if exists "story_post_cast_insert_author" on public.story_post_cast;
create policy "story_post_cast_insert_author" on public.story_post_cast
  for insert to authenticated with check (
    exists (
      select 1 from public.story_posts sp
      join public.characters c on c.id = sp.character_id
      where sp.id = story_post_id and c.owner_id = auth.uid()
    )
  );

drop policy if exists "story_post_cast_delete_author" on public.story_post_cast;
create policy "story_post_cast_delete_author" on public.story_post_cast
  for delete to authenticated using (
    exists (
      select 1 from public.story_posts sp
      join public.characters c on c.id = sp.character_id
      where sp.id = story_post_id and c.owner_id = auth.uid()
    )
  );


-- Migration: Eigene Schicksale für den Schicksalswürfel, pro Welt. Sie werden unter die eingebauten gemischt.
-- Text mit {character1}..{character3}; die Zahl der Zusatz-Charaktere ergibt sich aus den Platzhaltern (targets).
-- Alle Mitglieder der Welt lesen und ergänzen; ändern und löschen dürfen die Person, die es angelegt hat, und die Besitzerin der Welt.
create table if not exists public.world_custom_fates (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  category text not null check (category in ('Beziehung','Familie','Gefahr','Kriminalität','Vergangenheit','Vampir','Werwolf')),
  severity text not null check (severity in ('leicht','mittel','schwer','sehr schwer','extrem')),
  text text not null check (char_length(text) between 5 and 500),
  targets smallint not null default 0 check (targets between 0 and 2),
  created_by uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists world_custom_fates_world_idx on public.world_custom_fates (world_id);

alter table public.world_custom_fates enable row level security;

drop policy if exists "world_custom_fates_select_member" on public.world_custom_fates;
create policy "world_custom_fates_select_member" on public.world_custom_fates
  for select to authenticated using (public.is_world_member(world_id));

drop policy if exists "world_custom_fates_insert_member" on public.world_custom_fates;
create policy "world_custom_fates_insert_member" on public.world_custom_fates
  for insert to authenticated with check (created_by = auth.uid() and public.is_world_member(world_id));

drop policy if exists "world_custom_fates_update_own_or_world_owner" on public.world_custom_fates;
create policy "world_custom_fates_update_own_or_world_owner" on public.world_custom_fates
  for update to authenticated
  using (created_by = auth.uid() or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid()))
  with check (created_by = auth.uid() or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid()));

drop policy if exists "world_custom_fates_delete_own_or_world_owner" on public.world_custom_fates;
create policy "world_custom_fates_delete_own_or_world_owner" on public.world_custom_fates
  for delete to authenticated
  using (created_by = auth.uid() or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid()));


-- Migration: Bedingungen je Rolle bei eigenen Schicksalen.
-- roles = {"1": {"gender": "weiblich", "species": ["vampir"]}, "2": {"relation": "partner"}, ...}
-- Schlüssel 1 = Charakter 1, 2 = {character2}, 3 = {character3}; relation nur für 2 und 3 (Partner:in bzw. beste:r Freund:in von Charakter 1).
alter table public.world_custom_fates add column if not exists roles jsonb not null default '{}'::jsonb;
alter table public.world_custom_fates drop constraint if exists world_custom_fates_roles_object;
alter table public.world_custom_fates add constraint world_custom_fates_roles_object check (jsonb_typeof(roles) = 'object');

-- === migration_world_auto_friends.sql ===
-- Migration: Wer in derselben Welt ist, ist automatisch befreundet.
-- * Trigger: tritt jemand einer Welt bei, wird sie/er mit allen bisherigen Mitgliedern befreundet (bestehende offene Anfragen gelten als angenommen)
-- * Einmalig für bestehende Welten nachgetragen
-- Beendet jemand eine Freundschaft, bleibt sie beendet, bis eine der beiden Personen einer weiteren gemeinsamen Welt beitritt.

create or replace function public.world_members_auto_friends()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.friendships (requester_id, addressee_id, status)
  select new.user_id, m.user_id, 'accepted'
  from public.world_members m
  where m.world_id = new.world_id
    and m.user_id <> new.user_id
    and not exists (
      select 1 from public.friendships f
      where (f.requester_id = new.user_id and f.addressee_id = m.user_id)
         or (f.requester_id = m.user_id and f.addressee_id = new.user_id)
    );

  update public.friendships f
  set status = 'accepted'
  where f.status = 'pending'
    and exists (
      select 1 from public.world_members m
      where m.world_id = new.world_id
        and m.user_id <> new.user_id
        and ((f.requester_id = new.user_id and f.addressee_id = m.user_id)
          or (f.requester_id = m.user_id and f.addressee_id = new.user_id))
    );
  return new;
end;
$$;
revoke all on function public.world_members_auto_friends() from public, anon, authenticated;

drop trigger if exists world_members_auto_friends_trg on public.world_members;
create trigger world_members_auto_friends_trg
  after insert on public.world_members
  for each row execute function public.world_members_auto_friends();

-- Bestehende Welten: alle Paare, die eine Welt teilen
insert into public.friendships (requester_id, addressee_id, status)
select distinct a.user_id, b.user_id, 'accepted'
from public.world_members a
join public.world_members b on b.world_id = a.world_id and a.user_id < b.user_id
where not exists (
  select 1 from public.friendships f
  where (f.requester_id = a.user_id and f.addressee_id = b.user_id)
     or (f.requester_id = b.user_id and f.addressee_id = a.user_id)
);

update public.friendships f
set status = 'accepted'
where f.status = 'pending'
  and exists (
    select 1 from public.world_members a
    join public.world_members b on b.world_id = a.world_id and a.user_id <> b.user_id
    where (f.requester_id = a.user_id and f.addressee_id = b.user_id)
  );

-- === migration_scene_tracks.sql ===
-- Migration: Musikliste pro Szene (statt eines einzelnen Musik-Links)
-- * scene_tracks: Links zu Spotify, YouTube, SoundCloud oder Audiodateien; alle Mitspielenden der Welt dürfen welche hinzufügen
--   (bei geheimen Szenen nur, wer sie sehen darf), entfernen darf, wer ihn hinzugefügt hat, die Autor:in der Szene und Welt-Admins
-- * bisherige Musik-Links (story_posts.ambience_music_url) werden als erster Titel übernommen und danach geleert

create table if not exists public.scene_tracks (
  id uuid primary key default gen_random_uuid(),
  story_post_id uuid not null references public.story_posts (id) on delete cascade,
  url text not null check (char_length(url) between 1 and 500),
  title text check (title is null or char_length(title) <= 80),
  added_by uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists scene_tracks_story_idx on public.scene_tracks (story_post_id, created_at);

alter table public.scene_tracks enable row level security;

-- Lesen: wer die Szene sehen darf (die Prüfung der Szene folgt ihren eigenen Policies)
drop policy if exists "scene_tracks_select_visible" on public.scene_tracks;
create policy "scene_tracks_select_visible" on public.scene_tracks
  for select to authenticated
  using (exists (select 1 from public.story_posts sp where sp.id = story_post_id));

-- Entfernen: wer hinzugefügt hat, die Autor:in der Szene, Welt-Admins
drop policy if exists "scene_tracks_delete_allowed" on public.scene_tracks;
create policy "scene_tracks_delete_allowed" on public.scene_tracks
  for delete to authenticated
  using (
    added_by = auth.uid()
    or exists (
      select 1 from public.story_posts sp
      join public.characters c on c.id = sp.character_id
      where sp.id = story_post_id and (c.owner_id = auth.uid() or public.is_world_admin(sp.world_id))
    )
  );

-- Hinzufügen nur über die Funktion (gleiche Berechtigung wie Ort/Zeit/Atmosphäre einer Szene)
create or replace function public.add_scene_track(p_story_post_id uuid, p_url text, p_title text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_world uuid;
  v_private boolean;
  v_id uuid;
begin
  select world_id, is_private into v_world, v_private from public.story_posts where id = p_story_post_id;
  if v_world is null then
    raise exception 'Szene nicht gefunden';
  end if;
  if not (
    exists (select 1 from public.characters c where c.owner_id = auth.uid() and c.world_id = v_world and c.deleted_at is null)
    or public.is_world_admin(v_world)
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if v_private and not (
    exists (select 1 from public.story_posts p join public.characters c on c.id = p.character_id where p.id = p_story_post_id and c.owner_id = auth.uid())
    or exists (select 1 from public.story_post_viewers v join public.characters c on c.id = v.character_id where v.story_post_id = p_story_post_id and c.owner_id = auth.uid())
    or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = auth.uid())
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if char_length(btrim(coalesce(p_url, ''))) not between 1 and 500 or char_length(coalesce(p_title, '')) > 80 then
    raise exception 'Eingabe ungültig';
  end if;
  if (select count(*) from public.scene_tracks where story_post_id = p_story_post_id) >= 30 then
    raise exception 'Zu viele Titel';
  end if;
  insert into public.scene_tracks (story_post_id, url, title, added_by)
  values (p_story_post_id, btrim(p_url), nullif(btrim(coalesce(p_title, '')), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.add_scene_track(uuid, text, text) from public, anon;
grant execute on function public.add_scene_track(uuid, text, text) to authenticated;

-- Bisherige Einzel-Links übernehmen (Besitzer:in der Szenen-Figur als Hinzufügende:r) und die alte Spalte leeren
insert into public.scene_tracks (story_post_id, url, added_by)
select sp.id, sp.ambience_music_url, c.owner_id
from public.story_posts sp
join public.characters c on c.id = sp.character_id
where sp.ambience_music_url is not null and btrim(sp.ambience_music_url) <> ''
  and not exists (select 1 from public.scene_tracks t where t.story_post_id = sp.id);

update public.story_posts set ambience_music_url = null where ambience_music_url is not null;

-- === migration_scene_arc_rpc.sql ===
-- Migration: Handlungsstrang einer Szene darf jede:r Mitspielende der Welt setzen, auch bei abgeschlossenen Szenen und fremden Szenen
-- (gleiche Berechtigung wie Ort/Zeit/Atmosphäre: Mitspielende der Welt, bei geheimen Szenen nur wer sie sehen darf)

create or replace function public.set_scene_arc(p_story_post_id uuid, p_arc_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_world uuid;
  v_private boolean;
begin
  select world_id, is_private into v_world, v_private from public.story_posts where id = p_story_post_id;
  if v_world is null then
    raise exception 'Szene nicht gefunden';
  end if;
  if not (
    exists (select 1 from public.characters c where c.owner_id = auth.uid() and c.world_id = v_world and c.deleted_at is null)
    or public.is_world_admin(v_world)
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if v_private and not (
    exists (select 1 from public.story_posts p join public.characters c on c.id = p.character_id where p.id = p_story_post_id and c.owner_id = auth.uid())
    or exists (select 1 from public.story_post_viewers v join public.characters c on c.id = v.character_id where v.story_post_id = p_story_post_id and c.owner_id = auth.uid())
    or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = auth.uid())
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if p_arc_id is not null and not exists (select 1 from public.story_arcs a where a.id = p_arc_id and a.world_id = v_world) then
    raise exception 'Handlungsstrang nicht gefunden';
  end if;
  update public.story_posts set arc_id = p_arc_id where id = p_story_post_id;
end;
$$;
revoke all on function public.set_scene_arc(uuid, uuid) from public, anon;
grant execute on function public.set_scene_arc(uuid, uuid) to authenticated;

-- Beziehungsnetz <-> ChaBo (siehe migration_relationship_sheet_sync.sql)
-- Beziehungsnetz und ChaBo-Abschnitt „Familie/Beziehungen“ gleichen sich ab.
-- Eine Zeile im ChaBo trägt `relId` (= Beziehung im Netz). Diese Funktion schreibt eine Beziehung in die ChaBo-Zeilen
-- beider Figuren (oder entfernt sie dort). Sie läuft als Definer, weil man den Bogen der anderen Figur sonst nicht ändern darf.
create or replace function public.sync_relationship_sheets(p_rel uuid, p_skip uuid default null, p_remove boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  e record;
  side uuid;
  other uuid;
  other_name text;
  lbl text;
  doc jsonb;
  fam jsonb;
  newrows jsonb;
  item jsonb;
  has_row boolean;
  adopt_idx int;
  idx int;
begin
  select * into e from public.character_relationships where id = p_rel;
  if not found then return; end if;
  if auth.uid() is not null and not public.is_world_member(e.world_id) then
    raise exception 'Nicht erlaubt';
  end if;

  foreach side in array array[e.character_a_id, e.character_b_id] loop
    if p_skip is not null and side = p_skip then continue; end if;
    other := case when side = e.character_a_id then e.character_b_id else e.character_a_id end;
    select name into other_name from public.characters where id = other;
    if other_name is null then continue; end if;
    lbl := case
      when e.family_role = 'eltern' then (case when side = e.character_a_id then 'Kind' else 'Elternteil' end)
      else left(e.type, 40)
    end;

    select data into doc from public.character_sheets where character_id = side;
    -- Figuren ohne ChaBo (nur der alte Bogen) bleiben unberührt
    if doc is null then continue; end if;
    fam := coalesce(doc -> 'family', '[]'::jsonb);
    newrows := '[]'::jsonb;
    has_row := false;
    -- Gibt es schon eine eigene, noch nicht verknüpfte Zeile, die diese Figur nennt, wird sie übernommen statt eine zweite anzulegen
    adopt_idx := -1;
    if not p_remove and not exists (select 1 from jsonb_array_elements(fam) f where f ->> 'relId' = p_rel::text) then
      select ord - 1 into adopt_idx
      from jsonb_array_elements(fam) with ordinality as t(f, ord)
      where coalesce(f ->> 'relId', '') = ''
        and coalesce((f ->> 'secret')::boolean, false) = false
        and position(lower('@' || other_name) in lower(coalesce(f ->> 'value', ''))) > 0
      order by ord
      limit 1;
      adopt_idx := coalesce(adopt_idx, -1);
    end if;
    idx := 0;
    for item in select value from jsonb_array_elements(fam) loop
      if item ->> 'relId' = p_rel::text then
        if p_remove then idx := idx + 1; continue; end if;
        has_row := true;
        newrows := newrows || jsonb_build_array(item || jsonb_build_object('label', lbl, 'value', '@' || other_name));
      elsif idx = adopt_idx then
        has_row := true;
        newrows := newrows || jsonb_build_array(item || jsonb_build_object('relId', p_rel::text));
      else
        newrows := newrows || jsonb_build_array(item);
      end if;
      idx := idx + 1;
    end loop;
    if not has_row and not p_remove then
      if jsonb_array_length(newrows) >= 30 then continue; end if;
      newrows := newrows || jsonb_build_array(jsonb_build_object('label', lbl, 'value', '@' || other_name, 'relId', p_rel::text));
    end if;

    insert into public.character_sheets (character_id, data, updated_at)
    values (side, jsonb_set(doc, '{family}', newrows), now())
    on conflict (character_id) do update set data = excluded.data, updated_at = excluded.updated_at;
  end loop;
end;
$$;

revoke all on function public.sync_relationship_sheets(uuid, uuid, boolean) from public, anon;
grant execute on function public.sync_relationship_sheets(uuid, uuid, boolean) to authenticated;

-- Beim Löschen einer Beziehung: Zeilen mit dieser relId aus beiden ChaBo-Bögen nehmen (nur wenn die Beziehung nicht mehr existiert)
create or replace function public.unlink_relationship_sheets(p_rel uuid, p_a uuid, p_b uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  side uuid;
  w uuid;
begin
  if exists (select 1 from public.character_relationships where id = p_rel) then return; end if;
  select world_id into w from public.characters where id = p_a;
  if w is null then return; end if;
  if auth.uid() is not null and not public.is_world_member(w) then
    raise exception 'Nicht erlaubt';
  end if;
  foreach side in array array[p_a, p_b] loop
    update public.character_sheets s
    set data = jsonb_set(
          s.data, '{family}',
          coalesce((select jsonb_agg(f) from jsonb_array_elements(coalesce(s.data -> 'family', '[]'::jsonb)) f
                    where coalesce(f ->> 'relId', '') <> p_rel::text), '[]'::jsonb)
        ),
        updated_at = now()
    where s.character_id = side
      and exists (select 1 from jsonb_array_elements(coalesce(s.data -> 'family', '[]'::jsonb)) f where f ->> 'relId' = p_rel::text);
  end loop;
end;
$$;

revoke all on function public.unlink_relationship_sheets(uuid, uuid, uuid) from public, anon;
grant execute on function public.unlink_relationship_sheets(uuid, uuid, uuid) to authenticated;

-- Beziehungsnetz v2 (siehe migration_relationship_v2.sql)
-- Beziehungsnetz, zweite Runde: gegenseitige Sicht, geheime Beziehungen, beenden statt löschen, weitere Familienrollen.
alter table public.character_relationships
  add column if not exists type_b text,
  add column if not exists is_secret boolean not null default false,
  add column if not exists ended_on date,
  add column if not exists ended_label text;

alter table public.character_relationships drop constraint if exists character_relationships_family_role_check;
alter table public.character_relationships
  add constraint character_relationships_family_role_check
  check (family_role is null or family_role in ('eltern', 'partner', 'geschwister', 'verwandt', 'halbgeschwister', 'adoptiv'));

-- Geheime Beziehungen sieht nur, wer sie eingetragen hat.
drop policy if exists "character_relationships_select_member" on public.character_relationships;
create policy "character_relationships_select_member" on public.character_relationships
  for select to authenticated using (
    public.is_world_member(world_id) and (not is_secret or created_by = auth.uid())
  );

-- Löschen dürfen: Ersteller:in, Welt-Besitzer:in und die Besitzer:innen der beiden Charaktere.
drop policy if exists "character_relationships_delete_own_or_world_owner" on public.character_relationships;
drop policy if exists "character_relationships_delete_involved" on public.character_relationships;
create policy "character_relationships_delete_involved" on public.character_relationships
  for delete to authenticated using (
    created_by = auth.uid()
    or exists (select 1 from public.worlds w where w.id = world_id and w.created_by = auth.uid())
    or exists (
      select 1 from public.characters c
      where c.id in (character_a_id, character_b_id) and c.owner_id = auth.uid()
    )
  );

-- Verlauf: Beenden und gegenseitige Sicht mitführen
alter table public.relationship_history
  add column if not exists type_b text,
  add column if not exists ended_on date,
  add column if not exists ended_label text;

drop policy if exists "relationship_history_select_member" on public.relationship_history;
create policy "relationship_history_select_member" on public.relationship_history
  for select to authenticated using (
    public.is_world_member(world_id)
    and exists (select 1 from public.character_relationships r where r.id = relationship_id)
  );

create or replace function public.log_relationship_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.relationship_history (relationship_id, world_id, type, category, color, label, note, type_b, ended_on, ended_label, created_by)
    values (new.id, new.world_id, new.type, new.category, new.color, new.label, null, new.type_b, new.ended_on, new.ended_label, auth.uid());
  elsif new.type is distinct from old.type
     or new.category is distinct from old.category
     or new.color is distinct from old.color
     or new.label is distinct from old.label
     or new.type_b is distinct from old.type_b
     or new.ended_on is distinct from old.ended_on
     or new.ended_label is distinct from old.ended_label then
    insert into public.relationship_history (relationship_id, world_id, type, category, color, label, note, type_b, ended_on, ended_label, created_by)
    values (new.id, new.world_id, new.type, new.category, new.color, new.label, new.change_note, new.type_b, new.ended_on, new.ended_label, auth.uid());
    new.change_note := null;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- ChaBo-Zeilen: Bezeichnung je Seite (gegenseitige Sicht), beendete Beziehungen, geheime werden nicht übertragen
create or replace function public.sync_relationship_sheets(p_rel uuid, p_skip uuid default null, p_remove boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  e record;
  side uuid;
  other uuid;
  other_name text;
  lbl text;
  doc jsonb;
  fam jsonb;
  newrows jsonb;
  item jsonb;
  has_row boolean;
  adopt_idx int;
  idx int;
begin
  select * into e from public.character_relationships where id = p_rel;
  if not found then return; end if;
  if e.is_secret and not p_remove then return; end if;
  if auth.uid() is not null and not public.is_world_member(e.world_id) then
    raise exception 'Nicht erlaubt';
  end if;

  foreach side in array array[e.character_a_id, e.character_b_id] loop
    if p_skip is not null and side = p_skip then continue; end if;
    other := case when side = e.character_a_id then e.character_b_id else e.character_a_id end;
    select name into other_name from public.characters where id = other;
    if other_name is null then continue; end if;
    lbl := case
      when e.family_role = 'eltern' then (case when side = e.character_a_id then 'Kind' else 'Elternteil' end)
      when e.family_role = 'adoptiv' then (case when side = e.character_a_id then 'Adoptivkind' else 'Adoptivelternteil' end)
      when side = e.character_a_id then left(e.type, 40)
      else left(coalesce(nullif(e.type_b, ''), e.type), 40)
    end;
    if e.ended_on is not null or coalesce(e.ended_label, '') <> '' then
      lbl := left(coalesce(nullif(e.ended_label, ''), 'Ehemals ' || lbl), 40);
    end if;

    select data into doc from public.character_sheets where character_id = side;
    if doc is null then continue; end if;
    fam := coalesce(doc -> 'family', '[]'::jsonb);
    newrows := '[]'::jsonb;
    has_row := false;
    adopt_idx := -1;
    if not p_remove and not exists (select 1 from jsonb_array_elements(fam) f where f ->> 'relId' = p_rel::text) then
      select ord - 1 into adopt_idx
      from jsonb_array_elements(fam) with ordinality as t(f, ord)
      where coalesce(f ->> 'relId', '') = ''
        and coalesce((f ->> 'secret')::boolean, false) = false
        and position(lower('@' || other_name) in lower(coalesce(f ->> 'value', ''))) > 0
      order by ord
      limit 1;
      adopt_idx := coalesce(adopt_idx, -1);
    end if;
    idx := 0;
    for item in select value from jsonb_array_elements(fam) loop
      if item ->> 'relId' = p_rel::text then
        if p_remove then idx := idx + 1; continue; end if;
        has_row := true;
        newrows := newrows || jsonb_build_array(item || jsonb_build_object('label', lbl, 'value', '@' || other_name));
      elsif idx = adopt_idx then
        has_row := true;
        newrows := newrows || jsonb_build_array(item || jsonb_build_object('relId', p_rel::text));
      else
        newrows := newrows || jsonb_build_array(item);
      end if;
      idx := idx + 1;
    end loop;
    if not has_row and not p_remove then
      if jsonb_array_length(newrows) >= 30 then continue; end if;
      newrows := newrows || jsonb_build_array(jsonb_build_object('label', lbl, 'value', '@' || other_name, 'relId', p_rel::text));
    end if;

    insert into public.character_sheets (character_id, data, updated_at)
    values (side, jsonb_set(doc, '{family}', newrows), now())
    on conflict (character_id) do update set data = excluded.data, updated_at = excluded.updated_at;
  end loop;
end;
$$;

-- Talente je Welt (siehe migration_world_talent_config.sql)
alter table public.worlds add column if not exists talent_config jsonb;

-- Zitat des Charakters (kurze Zeile im Profil) und Bildergalerie je Charakter
alter table public.characters add column if not exists quote text;
alter table public.characters drop constraint if exists characters_quote_len;
alter table public.characters add constraint characters_quote_len check (quote is null or char_length(quote) <= 200);

create table if not exists public.character_gallery (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters (id) on delete cascade,
  image_url text not null,
  caption text,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  constraint character_gallery_caption_len check (caption is null or char_length(caption) <= 140)
);
create index if not exists character_gallery_character_idx on public.character_gallery (character_id, position);
alter table public.character_gallery enable row level security;

drop policy if exists "character_gallery_select_member" on public.character_gallery;
create policy "character_gallery_select_member" on public.character_gallery
  for select to authenticated using (public.is_world_member_character(character_id));

drop policy if exists "character_gallery_write_owner" on public.character_gallery;
create policy "character_gallery_write_owner" on public.character_gallery
  for all to authenticated
  using (exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid()))
  with check (exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid()));

-- Papierkorb: gelöschte Nachrichten (Szenen) und Beziehungen werden aufgehoben und lassen sich wiederherstellen.
create table if not exists public.trash_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('story_entry', 'relationship')),
  world_id uuid references public.worlds (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  deleted_by uuid,
  label text not null,
  payload jsonb not null,
  deleted_at timestamptz not null default now()
);
create index if not exists trash_items_owner_idx on public.trash_items (owner_id, deleted_at desc);
alter table public.trash_items enable row level security;

drop policy if exists "trash_items_select" on public.trash_items;
create policy "trash_items_select" on public.trash_items
  for select to authenticated using (owner_id = auth.uid() or deleted_by = auth.uid());
drop policy if exists "trash_items_delete" on public.trash_items;
create policy "trash_items_delete" on public.trash_items
  for delete to authenticated using (owner_id = auth.uid() or deleted_by = auth.uid());

create or replace function public.trash_story_entry()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  owner uuid;
  w uuid;
begin
  -- Wird die ganze Szene gelöscht, ist sie nicht mehr da: dann nichts aufheben
  select world_id into w from public.story_posts where id = old.story_post_id;
  if w is null then return old; end if;
  select owner_id into owner from public.characters where id = old.character_id;
  if owner is null then return old; end if;
  insert into public.trash_items (kind, world_id, owner_id, deleted_by, label, payload)
  values ('story_entry', w, owner, auth.uid(), left(regexp_replace(coalesce(old.content, ''), '<[^>]+>', ' ', 'g'), 120), to_jsonb(old));
  return old;
end;
$$;
drop trigger if exists story_entries_trash on public.story_entries;
create trigger story_entries_trash before delete on public.story_entries
  for each row execute procedure public.trash_story_entry();

create or replace function public.trash_relationship()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  na text;
  nb text;
begin
  if not exists (select 1 from public.worlds where id = old.world_id) then return old; end if;
  select name into na from public.characters where id = old.character_a_id;
  select name into nb from public.characters where id = old.character_b_id;
  if na is null or nb is null then return old; end if;
  insert into public.trash_items (kind, world_id, owner_id, deleted_by, label, payload)
  values ('relationship', old.world_id, old.created_by, auth.uid(), na || ' · ' || old.type || ' · ' || nb, to_jsonb(old));
  return old;
end;
$$;
drop trigger if exists character_relationships_trash on public.character_relationships;
create trigger character_relationships_trash before delete on public.character_relationships
  for each row execute procedure public.trash_relationship();

create or replace function public.restore_trash_item(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
begin
  select * into t from public.trash_items where id = p_id and (owner_id = auth.uid() or deleted_by = auth.uid());
  if not found then return 'Nicht gefunden.'; end if;

  if t.kind = 'story_entry' then
    if not exists (select 1 from public.story_posts where id = (t.payload ->> 'story_post_id')::uuid) then
      return 'Die Szene gibt es nicht mehr.';
    end if;
    if exists (select 1 from public.story_entries where id = (t.payload ->> 'id')::uuid) then
      delete from public.trash_items where id = p_id;
      return 'ok';
    end if;
    insert into public.story_entries select * from jsonb_populate_record(null::public.story_entries, t.payload);
  elsif t.kind = 'relationship' then
    if exists (select 1 from public.character_relationships where id = (t.payload ->> 'id')::uuid) then
      delete from public.trash_items where id = p_id;
      return 'ok';
    end if;
    if not exists (select 1 from public.characters where id = (t.payload ->> 'character_a_id')::uuid)
       or not exists (select 1 from public.characters where id = (t.payload ->> 'character_b_id')::uuid) then
      return 'Eine der Figuren gibt es nicht mehr.';
    end if;
    insert into public.character_relationships select * from jsonb_populate_record(null::public.character_relationships, t.payload);
    perform public.sync_relationship_sheets((t.payload ->> 'id')::uuid);
  end if;

  delete from public.trash_items where id = p_id;
  return 'ok';
end;
$$;
revoke all on function public.restore_trash_item(uuid) from public, anon;
grant execute on function public.restore_trash_item(uuid) to authenticated;

-- Willkommenstext der Welt (Regeln, Orte, offene Rollen), von Besitzer:in/Admins gepflegt
alter table public.worlds add column if not exists welcome_html text;
alter table public.worlds drop constraint if exists worlds_welcome_len;
alter table public.worlds add constraint worlds_welcome_len check (welcome_html is null or char_length(welcome_html) <= 30000);

-- Wiki-Startseite der Welt (Baukasten aus Bausteinen), von Besitzer:in/Admins gepflegt; null = keine eigene Startseite
alter table public.worlds add column if not exists wiki_home jsonb;
alter table public.worlds drop constraint if exists worlds_wiki_home_size;
alter table public.worlds add constraint worlds_wiki_home_size check (wiki_home is null or pg_column_size(wiki_home) <= 120000);

-- Mehrere Handlungsstränge je Szene. `story_posts.arc_id` bleibt der erste Strang (Buch, Zeitleiste, Abwärtskompatibilität).
create table if not exists public.story_post_arcs (
  story_post_id uuid not null references public.story_posts (id) on delete cascade,
  arc_id uuid not null references public.story_arcs (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_post_id, arc_id)
);
create index if not exists story_post_arcs_arc_idx on public.story_post_arcs (arc_id);
alter table public.story_post_arcs enable row level security;

-- Lesen: wer die Szene sehen darf (RLS auf story_posts greift in der Unterabfrage)
drop policy if exists "story_post_arcs_select" on public.story_post_arcs;
create policy "story_post_arcs_select" on public.story_post_arcs
  for select to authenticated using (exists (select 1 from public.story_posts p where p.id = story_post_id));

-- Bestehende Zuordnungen übernehmen
insert into public.story_post_arcs (story_post_id, arc_id)
select id, arc_id from public.story_posts where arc_id is not null
on conflict do nothing;

create or replace function public.set_scene_arcs(p_story_post_id uuid, p_arc_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_world uuid;
  v_private boolean;
  v_ids uuid[];
begin
  select world_id, is_private into v_world, v_private from public.story_posts where id = p_story_post_id;
  if v_world is null then
    raise exception 'Szene nicht gefunden';
  end if;
  if not (
    exists (select 1 from public.characters c where c.owner_id = auth.uid() and c.world_id = v_world and c.deleted_at is null)
    or public.is_world_admin(v_world)
  ) then
    raise exception 'Keine Berechtigung';
  end if;
  if v_private and not (
    exists (select 1 from public.story_posts p join public.characters c on c.id = p.character_id where p.id = p_story_post_id and c.owner_id = auth.uid())
    or exists (select 1 from public.story_post_viewers v join public.characters c on c.id = v.character_id where v.story_post_id = p_story_post_id and c.owner_id = auth.uid())
    or exists (select 1 from public.worlds w where w.id = v_world and w.created_by = auth.uid())
  ) then
    raise exception 'Keine Berechtigung';
  end if;

  -- nur Stränge dieser Welt, ohne Doppelte, Reihenfolge bleibt, höchstens 12
  select coalesce(array_agg(id order by ord), '{}') into v_ids
  from (
    select a.id, min(t.ord) as ord
    from unnest(coalesce(p_arc_ids, '{}')) with ordinality as t(id, ord)
    join public.story_arcs a on a.id = t.id and a.world_id = v_world
    group by a.id
    order by min(t.ord)
    limit 12
  ) s;

  delete from public.story_post_arcs where story_post_id = p_story_post_id and not (arc_id = any (v_ids));
  insert into public.story_post_arcs (story_post_id, arc_id)
  select p_story_post_id, unnest(v_ids)
  on conflict do nothing;
  update public.story_posts set arc_id = case when array_length(v_ids, 1) is null then null else v_ids[1] end where id = p_story_post_id;
end;
$$;
revoke all on function public.set_scene_arcs(uuid, uuid[]) from public, anon;
grant execute on function public.set_scene_arcs(uuid, uuid[]) to authenticated;

-- Der alte Aufruf (ein Strang) nutzt jetzt dieselbe Tabelle
create or replace function public.set_scene_arc(p_story_post_id uuid, p_arc_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  select public.set_scene_arcs(p_story_post_id, case when p_arc_id is null then '{}'::uuid[] else array[p_arc_id] end);
$$;
revoke all on function public.set_scene_arc(uuid, uuid) from public, anon;
grant execute on function public.set_scene_arc(uuid, uuid) to authenticated;

-- Status: eigene Emojis (:name:) und Emojis im Text brauchen etwas mehr Platz
alter table public.profiles drop constraint if exists profiles_presence_emoji_len;
alter table public.profiles add constraint profiles_presence_emoji_len check (presence_emoji is null or char_length(presence_emoji) <= 40);
alter table public.profiles drop constraint if exists profiles_presence_text_len;
alter table public.profiles add constraint profiles_presence_text_len check (presence_text is null or char_length(presence_text) <= 80);

-- Sicherheit und Tempo (12. Oktober 2026), nach der Supabase-Prüfung (Advisors)

-- 1) Funktionen ohne Login nicht mehr aufrufbar. Offen bleiben nur Registrierung (username_available),
--    Login (get_email_for_username), Cron (digest_due) und die Funktionen des Hundeplans (anderes Projekt).
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function public.username_available(text, uuid) to anon;
grant execute on function public.digest_due(text) to anon;
grant execute on function public.get_email_for_username(text) to anon;
grant execute on function public.get_email_for_username(text, text) to anon;
grant execute on function public.hundeplan_get(text, text[]) to anon;
grant execute on function public.hundeplan_set(text, text, text, boolean, text) to anon;
grant execute on function public.hundeplan_set_v2(text, text, text, boolean, text, timestamptz) to anon;

-- Trigger-Funktionen sind nie als Funktionsaufruf (RPC) gedacht; Trigger laufen auch ohne EXECUTE-Recht.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'pg_catalog.trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;

alter function public.worlds_keep_owner() set search_path = public;

-- 2) Zugriffsregeln: auth.uid() nur einmal je Abfrage statt je Zeile auswerten.
do $$
declare
  r record;
  q text;
  c text;
  cmd text;
begin
  for r in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (coalesce(qual, '') ~* '(?<!select )auth\.(uid|role|jwt)\(\)' or coalesce(with_check, '') ~* '(?<!select )auth\.(uid|role|jwt)\(\)')
  loop
    q := regexp_replace(r.qual, '(?<!select )auth\.(uid|role|jwt)\(\)', '(select auth.\1())', 'gi');
    c := regexp_replace(r.with_check, '(?<!select )auth\.(uid|role|jwt)\(\)', '(select auth.\1())', 'gi');
    cmd := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    if q is not null then cmd := cmd || ' using (' || q || ')'; end if;
    if c is not null then cmd := cmd || ' with check (' || c || ')'; end if;
    execute cmd;
  end loop;
end $$;

-- 3) Index für Fremdschlüssel, die noch keinen haben (beschleunigt Löschen und Verknüpfungen)
do $$
declare
  r record;
  idx text;
begin
  for r in
    select c.conrelid, c.conrelid::regclass::text as tbl, c.conkey, c.conname,
      (select string_agg(quote_ident(a.attname), ', ' order by k.ord)
         from unnest(c.conkey) with ordinality k(attnum, ord)
         join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as cols
    from pg_constraint c
    join pg_namespace n on n.oid = c.connamespace
    where c.contype = 'f' and n.nspname = 'public'
      and not exists (
        select 1 from pg_index i
        where i.indrelid = c.conrelid
          and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] = c.conkey
      )
  loop
    idx := left(r.conname || '_idx', 63);
    execute format('create index if not exists %I on %s (%s)', idx, r.tbl, r.cols);
  end loop;
end $$;

-- Notizen der Spielleitung zu einer Szene: nur Besitzer:in und Admins der Welt sehen und ändern sie
create table if not exists public.scene_notes (
  story_post_id uuid primary key references public.story_posts (id) on delete cascade,
  world_id uuid not null references public.worlds (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 5000),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

create index if not exists scene_notes_world_idx on public.scene_notes (world_id);

alter table public.scene_notes enable row level security;

drop policy if exists scene_notes_select on public.scene_notes;
create policy scene_notes_select on public.scene_notes
  for select to authenticated using (public.is_world_admin(world_id));

drop policy if exists scene_notes_insert on public.scene_notes;
create policy scene_notes_insert on public.scene_notes
  for insert to authenticated with check (public.is_world_admin(world_id) and updated_by = (select auth.uid()));

drop policy if exists scene_notes_update on public.scene_notes;
create policy scene_notes_update on public.scene_notes
  for update to authenticated using (public.is_world_admin(world_id)) with check (public.is_world_admin(world_id));

drop policy if exists scene_notes_delete on public.scene_notes;
create policy scene_notes_delete on public.scene_notes
  for delete to authenticated using (public.is_world_admin(world_id));

-- Welten, aus denen es nur die tägliche Zusammenfassung gibt (kein sofortiger Push)
alter table public.notification_prefs add column if not exists digest_world_ids uuid[] not null default '{}';

-- Notizen zu einer Szene sind persönlich: jede:r sieht und ändert nur die eigene
alter table public.scene_notes add column if not exists user_id uuid references auth.users (id) on delete cascade;
update public.scene_notes set user_id = updated_by where user_id is null;
delete from public.scene_notes where user_id is null;
alter table public.scene_notes drop constraint if exists scene_notes_pkey;
alter table public.scene_notes alter column user_id set not null;
alter table public.scene_notes add primary key (story_post_id, user_id);

drop policy if exists scene_notes_select on public.scene_notes;
drop policy if exists scene_notes_insert on public.scene_notes;
drop policy if exists scene_notes_update on public.scene_notes;
drop policy if exists scene_notes_delete on public.scene_notes;

create policy scene_notes_select on public.scene_notes
  for select to authenticated using (user_id = (select auth.uid()));
create policy scene_notes_insert on public.scene_notes
  for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.story_posts p where p.id = story_post_id));
create policy scene_notes_update on public.scene_notes
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy scene_notes_delete on public.scene_notes
  for delete to authenticated using (user_id = (select auth.uid()));

create index if not exists scene_notes_user_idx on public.scene_notes (user_id);

-- Würfeln pro Welt an- und ausschaltbar (aus: kein Würfelreiter, keine Attribute/Talente im ChaBo)
alter table public.worlds add column if not exists dice_enabled boolean not null default true;

-- Öffentliche Welten und Übungswelt (Teil 1: Kennzeichen und Übersicht)
alter table public.worlds add column if not exists is_public boolean not null default false;
alter table public.worlds add column if not exists is_demo boolean not null default false;

-- Höchstens eine Übungswelt
create unique index if not exists worlds_one_demo_idx on public.worlds (is_demo) where is_demo;

-- Übersicht der öffentlichen Welten (und der Übungswelt) mit Zahlen; Nicht-Mitglieder dürfen sonst nichts zählen.
create or replace function public.public_worlds_overview()
returns table (
  id uuid,
  name text,
  description text,
  cover_image_url text,
  is_demo boolean,
  member_count bigint,
  scene_count bigint,
  last_activity timestamptz,
  is_member boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    w.id,
    w.name,
    w.description,
    w.cover_image_url,
    w.is_demo,
    (select count(*) from public.world_members m where m.world_id = w.id) as member_count,
    (select count(*) from public.story_posts s where s.world_id = w.id and not s.is_private) as scene_count,
    greatest(
      w.created_at,
      (select max(s.created_at) from public.story_posts s where s.world_id = w.id and not s.is_private),
      (select max(e.created_at) from public.story_entries e join public.story_posts s on s.id = e.story_post_id where s.world_id = w.id and not s.is_private)
    ) as last_activity,
    exists (select 1 from public.world_members m where m.world_id = w.id and m.user_id = auth.uid()) as is_member
  from public.worlds w
  where w.is_public or w.is_demo
  order by w.is_demo desc, last_activity desc nulls last;
$$;

revoke execute on function public.public_worlds_overview() from public, anon;
grant execute on function public.public_worlds_overview() to authenticated;

-- Beitritt zu Welten: offen, auf Anfrage (Genehmigung durch Admins) oder nur durch Einladung der Admins
alter table public.worlds add column if not exists join_mode text not null default 'open';
alter table public.worlds drop constraint if exists worlds_join_mode_check;
alter table public.worlds add constraint worlds_join_mode_check check (join_mode in ('open', 'request', 'invite'));

create table if not exists public.world_join_requests (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  message text not null default '' check (char_length(message) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz
);

create unique index if not exists world_join_requests_pending_idx on public.world_join_requests (world_id, user_id) where status = 'pending';
create index if not exists world_join_requests_world_idx on public.world_join_requests (world_id, status);
create index if not exists world_join_requests_user_idx on public.world_join_requests (user_id);

alter table public.world_join_requests enable row level security;

drop policy if exists world_join_requests_select on public.world_join_requests;
create policy world_join_requests_select on public.world_join_requests
  for select to authenticated using (user_id = (select auth.uid()) or public.is_world_admin(world_id));

drop policy if exists world_join_requests_insert on public.world_join_requests;
create policy world_join_requests_insert on public.world_join_requests
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and not public.is_world_member(world_id)
    and exists (select 1 from public.worlds w where w.id = world_id and w.join_mode = 'request')
  );

drop policy if exists world_join_requests_delete on public.world_join_requests;
create policy world_join_requests_delete on public.world_join_requests
  for delete to authenticated using (user_id = (select auth.uid()) and status = 'pending');

-- Selbst beitreten nur in offenen Welten (oder als Besitzer:in beim Anlegen); sonst per Genehmigung oder Einladung der Admins
alter policy "world_members_insert" on public.world_members with check (
  role = 'member'
  and (
    (user_id = (select auth.uid()) and exists (
      select 1 from public.worlds w
      where w.id = world_id and (w.join_mode = 'open' or w.created_by = (select auth.uid()))
    ))
    or (public.is_world_admin(world_id) and public.is_friend_of(user_id))
  )
);

-- Anfrage entscheiden (nur Admins der Welt); bei Annahme wird die Person Mitglied
create or replace function public.decide_join_request(p_request uuid, p_approve boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.world_join_requests;
begin
  select * into r from public.world_join_requests where id = p_request;
  if not found then return 'Anfrage nicht gefunden.'; end if;
  if not public.is_world_admin(r.world_id) then return 'Das dürfen nur Besitzer:in und Admins der Welt.'; end if;
  if r.status <> 'pending' then return 'Die Anfrage ist schon entschieden.'; end if;
  if p_approve then
    insert into public.world_members (world_id, user_id) values (r.world_id, r.user_id) on conflict do nothing;
  end if;
  update public.world_join_requests
    set status = case when p_approve then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now()
    where id = p_request;
  return null;
end;
$$;
revoke execute on function public.decide_join_request(uuid, boolean) from public, anon;
grant execute on function public.decide_join_request(uuid, boolean) to authenticated;

-- Admins anschreiben: privater Chat ist auch ohne Freundschaft möglich, solange eine offene Beitrittsanfrage besteht
create or replace function public.start_account_chat(p_other uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_chat uuid;
  v_allowed boolean;
begin
  if v_me is null then
    raise exception 'Nicht angemeldet.';
  end if;
  if p_other is null or p_other = v_me then
    raise exception 'Ungültige Person.';
  end if;
  v_allowed := public.is_friend_of(p_other) or exists (
    select 1 from public.world_join_requests r
    where r.status = 'pending'
      and (
        (r.user_id = v_me and (
          exists (select 1 from public.worlds w where w.id = r.world_id and w.created_by = p_other)
          or exists (select 1 from public.world_members m where m.world_id = r.world_id and m.user_id = p_other and m.role = 'admin')
        ))
        or (r.user_id = p_other and public.is_world_admin(r.world_id))
      )
  );
  if not v_allowed then
    raise exception 'Nur mit Freund:innen möglich.';
  end if;

  select c.id into v_chat
  from public.account_chats c
  where c.kind = 'direct'
    and exists (select 1 from public.account_chat_participants a where a.chat_id = c.id and a.user_id = v_me)
    and exists (select 1 from public.account_chat_participants b where b.chat_id = c.id and b.user_id = p_other)
    and (select count(*) from public.account_chat_participants x where x.chat_id = c.id) = 2
  limit 1;

  if v_chat is null then
    insert into public.account_chats (created_by) values (v_me) returning id into v_chat;
    insert into public.account_chat_participants (chat_id, user_id) values (v_chat, v_me), (v_chat, p_other);
  end if;

  return v_chat;
end;
$$;

-- Übersicht der öffentlichen Welten: jetzt mit Beitrittsart und eigener offener Anfrage
drop function if exists public.public_worlds_overview();
create or replace function public.public_worlds_overview()
returns table (
  id uuid,
  name text,
  description text,
  cover_image_url text,
  is_demo boolean,
  member_count bigint,
  scene_count bigint,
  last_activity timestamptz,
  is_member boolean,
  join_mode text,
  has_request boolean,
  created_by uuid
)
language sql
stable
security definer
set search_path = public
as $$
  select
    w.id,
    w.name,
    w.description,
    w.cover_image_url,
    w.is_demo,
    (select count(*) from public.world_members m where m.world_id = w.id) as member_count,
    (select count(*) from public.story_posts s where s.world_id = w.id and not s.is_private) as scene_count,
    greatest(
      w.created_at,
      (select max(s.created_at) from public.story_posts s where s.world_id = w.id and not s.is_private),
      (select max(e.created_at) from public.story_entries e join public.story_posts s on s.id = e.story_post_id where s.world_id = w.id and not s.is_private)
    ) as last_activity,
    exists (select 1 from public.world_members m where m.world_id = w.id and m.user_id = auth.uid()) as is_member,
    w.join_mode,
    exists (select 1 from public.world_join_requests r where r.world_id = w.id and r.user_id = auth.uid() and r.status = 'pending') as has_request,
    w.created_by
  from public.worlds w
  where w.is_public or w.is_demo
  order by w.is_demo desc, last_activity desc nulls last;
$$;
revoke execute on function public.public_worlds_overview() from public, anon;
grant execute on function public.public_worlds_overview() to authenticated;

-- Welt vor dem Beitritt erkunden: je Welt einstellbar (aus / Info: Willkommen, Wiki, Charaktere / alles: auch Szenen).
-- Die Vorschau läuft nur über diese Funktionen (security definer): nur freigegebene Inhalte, nie Entwürfe, private Szenen,
-- Geheimes oder Chats.
alter table public.worlds add column if not exists preview text not null default 'none';
alter table public.worlds drop constraint if exists worlds_preview_check;
alter table public.worlds add constraint worlds_preview_check check (preview in ('none', 'info', 'full'));

create or replace function public.world_preview_info(p_world uuid)
returns table (id uuid, name text, description text, cover_image_url text, welcome_html text, preview text, join_mode text, created_by uuid,
               is_member boolean, has_request boolean, member_count bigint)
language sql stable security definer set search_path = public
as $$
  select w.id, w.name, w.description, w.cover_image_url, w.welcome_html, w.preview, w.join_mode, w.created_by,
         exists (select 1 from public.world_members m where m.world_id = w.id and m.user_id = auth.uid()),
         exists (select 1 from public.world_join_requests r where r.world_id = w.id and r.user_id = auth.uid() and r.status = 'pending'),
         (select count(*) from public.world_members m where m.world_id = w.id)
  from public.worlds w
  where w.id = p_world and w.preview <> 'none';
$$;

create or replace function public.world_preview_wiki(p_world uuid)
returns table (id uuid, title text, page_type text, lead text, cover_image_url text, icon_url text)
language sql stable security definer set search_path = public
as $$
  select p.id, p.title, p.page_type, p.lead, p.cover_image_url, p.icon_url
  from public.wiki_pages p join public.worlds w on w.id = p.world_id
  where p.world_id = p_world and w.preview <> 'none' and not p.is_draft
  order by p.title
  limit 300;
$$;

create or replace function public.world_preview_wiki_page(p_page uuid)
returns table (id uuid, world_id uuid, title text, page_type text, lead text, content text, cover_image_url text, icon_url text)
language sql stable security definer set search_path = public
as $$
  select p.id, p.world_id, p.title, p.page_type, p.lead, p.content, p.cover_image_url, p.icon_url
  from public.wiki_pages p join public.worlds w on w.id = p.world_id
  where p.id = p_page and w.preview <> 'none' and not p.is_draft;
$$;

create or replace function public.world_preview_characters(p_world uuid)
returns table (id uuid, name text, avatar_url text, bio text, is_npc boolean)
language sql stable security definer set search_path = public
as $$
  select c.id, c.name, c.avatar_url, c.bio, coalesce(c.is_npc, false)
  from public.characters c join public.worlds w on w.id = c.world_id
  where c.world_id = p_world and w.preview <> 'none' and c.deleted_at is null
  order by c.name
  limit 300;
$$;

create or replace function public.world_preview_scenes(p_world uuid)
returns table (id uuid, title text, content text, author_name text, author_avatar_url text, created_at timestamptz, entry_count bigint, location text)
language sql stable security definer set search_path = public
as $$
  select s.id, s.title, s.content, c.name, c.avatar_url, s.created_at,
         (select count(*) from public.story_entries e where e.story_post_id = s.id and e.kind is distinct from 'chapter'),
         s.location
  from public.story_posts s join public.worlds w on w.id = s.world_id left join public.characters c on c.id = s.character_id
  where s.world_id = p_world and w.preview = 'full' and not s.is_private and not s.archived
  order by s.created_at desc
  limit 100;
$$;

create or replace function public.world_preview_scene(p_story uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', s.id, 'world_id', s.world_id, 'title', s.title, 'content', s.content, 'location', s.location, 'created_at', s.created_at,
    'author', c.name,
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'content', e.content, 'created_at', e.created_at, 'author', ec.name, 'avatar_url', ec.avatar_url, 'kind', e.kind, 'roll_label', e.roll_label) order by e.created_at)
      from (select * from public.story_entries x where x.story_post_id = s.id order by x.created_at limit 200) e
      left join public.characters ec on ec.id = e.character_id
    ), '[]'::jsonb)
  )
  from public.story_posts s join public.worlds w on w.id = s.world_id left join public.characters c on c.id = s.character_id
  where s.id = p_story and w.preview = 'full' and not s.is_private;
$$;

revoke execute on function public.world_preview_info(uuid), public.world_preview_wiki(uuid), public.world_preview_wiki_page(uuid),
  public.world_preview_characters(uuid), public.world_preview_scenes(uuid), public.world_preview_scene(uuid) from public, anon;
grant execute on function public.world_preview_info(uuid), public.world_preview_wiki(uuid), public.world_preview_wiki_page(uuid),
  public.world_preview_characters(uuid), public.world_preview_scenes(uuid), public.world_preview_scene(uuid) to authenticated;

-- Übersicht: jetzt auch mit Vorschau-Einstellung
drop function if exists public.public_worlds_overview();
create or replace function public.public_worlds_overview()
returns table (
  id uuid, name text, description text, cover_image_url text, is_demo boolean, member_count bigint, scene_count bigint,
  last_activity timestamptz, is_member boolean, join_mode text, has_request boolean, created_by uuid, preview text
)
language sql stable security definer set search_path = public
as $$
  select
    w.id, w.name, w.description, w.cover_image_url, w.is_demo,
    (select count(*) from public.world_members m where m.world_id = w.id) as member_count,
    (select count(*) from public.story_posts s where s.world_id = w.id and not s.is_private) as scene_count,
    greatest(
      w.created_at,
      (select max(s.created_at) from public.story_posts s where s.world_id = w.id and not s.is_private),
      (select max(e.created_at) from public.story_entries e join public.story_posts s on s.id = e.story_post_id where s.world_id = w.id and not s.is_private)
    ) as last_activity,
    exists (select 1 from public.world_members m where m.world_id = w.id and m.user_id = auth.uid()) as is_member,
    w.join_mode,
    exists (select 1 from public.world_join_requests r where r.world_id = w.id and r.user_id = auth.uid() and r.status = 'pending') as has_request,
    w.created_by,
    w.preview
  from public.worlds w
  where w.is_public or w.is_demo
  order by w.is_demo desc, last_activity desc nulls last;
$$;
revoke execute on function public.public_worlds_overview() from public, anon;
grant execute on function public.public_worlds_overview() to authenticated;

-- Rechte-Tabelle je Welt (migration_world_permissions.sql)
-- Rechte-Tabelle je Welt: wer darf Wiki-Seiten anlegen/bearbeiten, Struktur ändern, Szenen starten, Handlungsstränge anlegen.
-- Werte je Schlüssel: 'all' (alle Mitglieder), 'own' (nur Eigenes, nur wiki_edit), 'admins'. Fehlt ein Schlüssel, gilt 'all'
-- (bestehende Welten bleiben offen). Admins (Besitzer:in, ernannte) dürfen immer.
alter table public.worlds add column if not exists permissions jsonb not null default '{}'::jsonb;

create or replace function public.world_allows(p_world uuid, p_key text, p_owner uuid default null)
returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_world_admin(p_world)
    or (
      public.is_world_member(p_world)
      and coalesce((
        select case coalesce(w.permissions ->> p_key, 'all')
          when 'all' then true
          when 'own' then p_owner is not null and p_owner = auth.uid()
          else false
        end
        from public.worlds w where w.id = p_world
      ), false)
    );
$$;
revoke execute on function public.world_allows(uuid, text, uuid) from anon, public;
grant execute on function public.world_allows(uuid, text, uuid) to authenticated;

-- Wiki-Seiten
alter policy wiki_pages_insert_member on public.wiki_pages
  with check (created_by = (select auth.uid()) and public.world_allows(world_id, 'wiki_create'));
alter policy wiki_pages_update_member on public.wiki_pages
  using (public.world_allows(world_id, 'wiki_edit', created_by))
  with check (public.world_allows(world_id, 'wiki_edit', created_by));

-- Ordner, Karten, Kartenmarker, Typen
alter policy wiki_folders_insert_member on public.wiki_folders
  with check (created_by = (select auth.uid()) and public.world_allows(world_id, 'wiki_structure'));
alter policy wiki_folders_update_member on public.wiki_folders
  using (public.world_allows(world_id, 'wiki_structure')) with check (public.world_allows(world_id, 'wiki_structure'));
alter policy wiki_maps_insert_member on public.wiki_maps
  with check (created_by = (select auth.uid()) and public.world_allows(world_id, 'wiki_structure'));
alter policy wiki_maps_update_member on public.wiki_maps
  using (public.world_allows(world_id, 'wiki_structure')) with check (public.world_allows(world_id, 'wiki_structure'));
alter policy wiki_types_insert_member on public.wiki_types
  with check (public.world_allows(world_id, 'wiki_structure') and created_by = (select auth.uid()));
alter policy wiki_types_update_member on public.wiki_types
  using (public.world_allows(world_id, 'wiki_structure')) with check (public.world_allows(world_id, 'wiki_structure'));
alter policy wiki_map_pins_insert_member on public.wiki_map_pins
  with check (created_by = (select auth.uid()) and exists (
    select 1 from public.wiki_maps m where m.id = wiki_map_pins.map_id and public.world_allows(m.world_id, 'wiki_structure')));
alter policy wiki_map_pins_update_member on public.wiki_map_pins
  using (exists (select 1 from public.wiki_maps m where m.id = wiki_map_pins.map_id and public.world_allows(m.world_id, 'wiki_structure')))
  with check (exists (select 1 from public.wiki_maps m where m.id = wiki_map_pins.map_id and public.world_allows(m.world_id, 'wiki_structure')));
alter policy wiki_map_pins_delete_member on public.wiki_map_pins
  using (exists (select 1 from public.wiki_maps m where m.id = wiki_map_pins.map_id and public.world_allows(m.world_id, 'wiki_structure')));

-- Szenen und Handlungsstränge
alter policy story_posts_insert_member on public.story_posts
  with check (
    exists (select 1 from public.characters c where c.id = story_posts.character_id and c.owner_id = (select auth.uid()) and c.world_id = story_posts.world_id)
    and public.world_allows(world_id, 'story_create')
  );
alter policy story_arcs_insert_member on public.story_arcs
  with check (created_by = (select auth.uid()) and public.world_allows(world_id, 'arc_create'));

-- Unterseiten rücken beim Löschen hoch, auch wenn sie anderen gehören (läuft mit Rechten der Funktion).
create or replace function public.wiki_page_reparent_children()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.wiki_pages set parent_page_id = old.parent_page_id where parent_page_id = old.id;
  return old;
end;
$$;
revoke execute on function public.wiki_page_reparent_children() from anon, authenticated, public;

-- Löschen: Admins immer, sonst nur Eigenes und nur, wenn die Welt es der Person erlaubt.
alter policy wiki_pages_delete_own_or_world_owner on public.wiki_pages
  using (public.is_world_admin(world_id) or (created_by = (select auth.uid()) and public.world_allows(world_id, 'wiki_edit', created_by)));
alter policy wiki_folders_delete_own_or_world_owner on public.wiki_folders
  using (public.is_world_admin(world_id) or (created_by = (select auth.uid()) and public.world_allows(world_id, 'wiki_structure')));
alter policy wiki_maps_delete_own_or_world_owner on public.wiki_maps
  using (public.is_world_admin(world_id) or (created_by = (select auth.uid()) and public.world_allows(world_id, 'wiki_structure')));

create or replace function public.delete_wiki_folder(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_parent uuid;
  v_world uuid;
  v_creator uuid;
begin
  select parent_id, world_id, created_by into v_parent, v_world, v_creator from public.wiki_folders where id = p_id;
  if not found then
    raise exception 'Ordner nicht gefunden';
  end if;
  if not (public.is_world_admin(v_world) or (v_creator = auth.uid() and public.world_allows(v_world, 'wiki_structure'))) then
    raise exception 'Keine Berechtigung';
  end if;
  update public.wiki_folders set parent_id = v_parent where parent_id = p_id;
  update public.wiki_pages set folder_id = v_parent where folder_id = p_id;
  delete from public.wiki_folders where id = p_id;
end;
$$;

create or replace function public.delete_wiki_type(p_world uuid, p_id text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_creator uuid;
begin
  select created_by into v_creator from public.wiki_types where world_id = p_world and id = p_id;
  if not found then
    raise exception 'Seitenart nicht gefunden';
  end if;
  if not (public.is_world_admin(p_world) or (v_creator = auth.uid() and public.world_allows(p_world, 'wiki_structure'))) then
    raise exception 'Keine Berechtigung';
  end if;
  update public.wiki_pages set page_type = null where world_id = p_world and page_type = p_id;
  delete from public.wiki_types where world_id = p_world and id = p_id;
end;
$$;

-- Übungswelt: Funktionen (migration_demo_world_functions.sql); Beispielinhalt steht in seed_demo_world.sql
-- Übungswelt: Beitritt macht niemanden zum Freund aller anderen, nächtliches Zurücksetzen.
create or replace function public.world_members_auto_friends()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- In der Übungswelt entstehen keine automatischen Freundschaften (sonst wären alle Übenden miteinander befreundet).
  if exists (select 1 from public.worlds w where w.id = new.world_id and w.is_demo) then
    return new;
  end if;
  insert into public.friendships (requester_id, addressee_id, status)
  select new.user_id, m.user_id, 'accepted'
  from public.world_members m
  where m.world_id = new.world_id
    and m.user_id <> new.user_id
    and not exists (
      select 1 from public.friendships f
      where (f.requester_id = new.user_id and f.addressee_id = m.user_id)
         or (f.requester_id = m.user_id and f.addressee_id = new.user_id)
    );

  update public.friendships f
  set status = 'accepted'
  where f.status = 'pending'
    and exists (
      select 1 from public.world_members m
      where m.world_id = new.world_id
        and m.user_id <> new.user_id
        and ((f.requester_id = new.user_id and f.addressee_id = m.user_id)
          or (f.requester_id = m.user_id and f.addressee_id = new.user_id))
    );
  return new;
end;
$$;
revoke execute on function public.world_members_auto_friends() from anon, authenticated, public;

-- Zeiten der Beispielinhalte relativ zu „jetzt“ setzen, damit der Feed lebendig aussieht (Nummer steckt in der festen ID).
create or replace function public.demo_world_refresh_dates()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_world uuid;
begin
  select id into v_world from public.worlds where is_demo limit 1;
  if v_world is null then return; end if;

  update public.posts p
  set created_at = now() - (('x' || substr(p.id::text, 27, 10))::bit(40)::bigint * interval '7 hours'), updated_at = null
  where p.id::text like 'de000000-%';

  update public.comments c
  set created_at = coalesce((select p.created_at from public.posts p where p.id = c.post_id), now())
        + (('x' || substr(c.id::text, 27, 10))::bit(40)::bigint * interval '40 minutes')
  where c.id::text like 'de000000-%';

  update public.story_posts s
  set created_at = now() - ((array['3 hours', '1 day', '9 days'])[('x' || substr(s.id::text, 27, 10))::bit(40)::bigint::int])::interval
  where s.id::text like 'de000000-%' and s.world_id = v_world;

  update public.story_entries e
  set created_at = (select s.created_at from public.story_posts s where s.id = e.story_post_id)
        + ((('x' || substr(e.id::text, 27, 10))::bit(40)::bigint % 100) * interval '23 minutes')
  where e.id::text like 'de000000-%';

  update public.wiki_pages w
  set created_at = now() - (('x' || substr(w.id::text, 27, 10))::bit(40)::bigint * interval '30 hours'),
      updated_at = now() - (('x' || substr(w.id::text, 27, 10))::bit(40)::bigint * interval '30 hours')
  where w.id::text like 'de000000-%' and w.world_id = v_world;
end;
$$;
revoke execute on function public.demo_world_refresh_dates() from anon, authenticated, public;

-- Räumt alles weg, was Übende in der Übungswelt angelegt haben; Beispielinhalt (IDs de000000-…) und Mitgliedschaften bleiben.
create or replace function public.demo_world_reset()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_world uuid;
begin
  select id into v_world from public.worlds where is_demo limit 1;
  if v_world is null then return; end if;

  -- Charaktere der Übenden: die Kaskade entfernt deren Beiträge, Kommentare, Reaktionen, Szenen und Nachrichten
  delete from public.characters where world_id = v_world and id::text not like 'de000000-%';
  delete from public.story_posts where world_id = v_world and id::text not like 'de000000-%';
  delete from public.story_entries e using public.story_posts s
    where e.story_post_id = s.id and s.world_id = v_world and e.id::text not like 'de000000-%';
  delete from public.posts p using public.characters c
    where p.character_id = c.id and c.world_id = v_world and p.id::text not like 'de000000-%';
  delete from public.comments cm using public.posts p, public.characters c
    where cm.post_id = p.id and p.character_id = c.id and c.world_id = v_world and cm.id::text not like 'de000000-%';
  delete from public.story_arcs where world_id = v_world and id::text not like 'de000000-%';
  delete from public.wiki_pages where world_id = v_world and id::text not like 'de000000-%';
  delete from public.wiki_maps where world_id = v_world and id::text not like 'de000000-%';
  delete from public.wiki_folders where world_id = v_world and id::text not like 'de000000-%';
  delete from public.character_relationships where world_id = v_world and id::text not like 'de000000-%';
  delete from public.scene_notes where world_id = v_world;
  delete from public.account_messages where chat_id in (select id from public.account_chats where world_id = v_world and kind in ('world', 'scene'));
  delete from public.trash_items where world_id = v_world;

  perform public.demo_world_refresh_dates();
end;
$$;
revoke execute on function public.demo_world_reset() from anon, authenticated, public;

-- Aufruf durch den Cron-Job (Vercel): mit dem gleichen Geheimnis wie digest_due.
create or replace function public.reset_demo_world(p_secret text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_secret is distinct from (select value from public.app_secrets where key = 'cron') then
    raise exception 'Nicht erlaubt';
  end if;
  perform public.demo_world_reset();
end;
$$;
revoke execute on function public.reset_demo_world(text) from public;
grant execute on function public.reset_demo_world(text) to anon, authenticated;

-- Auswahllisten je Welt (migration_world_choice_lists.sql)
-- Auswahllisten je Welt (Wesen, Haus/Fraktion, Beruf …): Admins legen Listen mit Einträgen an, je Liste als Dropdown
-- oder freies Textfeld. Die Liste „Wesen“ (is_species) gibt es in jeder Welt; sie ersetzt beim Anlegen die feste Auswahl,
-- sobald sie Einträge hat oder als Textfeld läuft. Gewählte Werte stehen je Charakter in characters.choices (Listen-ID → Text).
create table if not exists public.world_choice_lists (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 40),
  mode text not null default 'dropdown' check (mode in ('dropdown', 'text')),
  is_species boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists world_choice_lists_species_idx on public.world_choice_lists (world_id) where is_species;
create unique index if not exists world_choice_lists_label_idx on public.world_choice_lists (world_id, lower(label));

create table if not exists public.world_choice_options (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.world_choice_lists(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 60),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (list_id, label)
);
create index if not exists world_choice_options_list_idx on public.world_choice_options (list_id);

alter table public.characters add column if not exists choices jsonb not null default '{}'::jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'characters_choices_object') then
    alter table public.characters add constraint characters_choices_object check (jsonb_typeof(choices) = 'object');
  end if;
end $$;

alter table public.world_choice_lists enable row level security;
alter table public.world_choice_options enable row level security;

create policy world_choice_lists_select on public.world_choice_lists
  for select to authenticated using (public.is_world_member(world_id));
create policy world_choice_lists_insert on public.world_choice_lists
  for insert to authenticated with check (public.is_world_admin(world_id) and not is_species);
create policy world_choice_lists_update on public.world_choice_lists
  for update to authenticated using (public.is_world_admin(world_id)) with check (public.is_world_admin(world_id));
create policy world_choice_lists_delete on public.world_choice_lists
  for delete to authenticated using (public.is_world_admin(world_id) and not is_species);

create policy world_choice_options_select on public.world_choice_options
  for select to authenticated using (exists (select 1 from public.world_choice_lists l where l.id = list_id and public.is_world_member(l.world_id)));
create policy world_choice_options_write on public.world_choice_options
  for all to authenticated
  using (exists (select 1 from public.world_choice_lists l where l.id = list_id and public.is_world_admin(l.world_id)))
  with check (exists (select 1 from public.world_choice_lists l where l.id = list_id and public.is_world_admin(l.world_id)));

-- Jede Welt hat von Anfang an die Liste „Wesen“ (ohne Einträge bleibt die feste Auswahl aktiv).
create or replace function public.seed_species_list_for_new_world()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.world_choice_lists (world_id, label, mode, is_species) values (new.id, 'Wesen', 'dropdown', true)
  on conflict do nothing;
  return new;
end;
$$;
revoke execute on function public.seed_species_list_for_new_world() from anon, authenticated, public;
drop trigger if exists world_species_list_trg on public.worlds;
create trigger world_species_list_trg after insert on public.worlds for each row execute function public.seed_species_list_for_new_world();

insert into public.world_choice_lists (world_id, label, mode, is_species)
select w.id, 'Wesen', 'dropdown', true from public.worlds w
where not exists (select 1 from public.world_choice_lists l where l.world_id = w.id and l.is_species)
on conflict do nothing;

-- Welt verlassen / Besitz übertragen / Konto löschen (migration_leave_delete.sql)
-- Welt verlassen (Besitz übertragen) und Konto löschen.
-- Gelöschte Konten hinterlassen keine Lücken in fremden Szenen: ihre Charaktere und Wiki-Seiten gehen an das Konto
-- „Gelöschter Account“ (Charaktere werden dabei als gelöscht markiert), alles Persönliche (Chats, Benachrichtigungen,
-- Freundschaften, Redaktion) wird mit dem Konto entfernt.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'de000000-0000-4000-8000-0000000000ff', 'authenticated', 'authenticated', 'geloescht@wortwinkel.invalid',
        crypt(gen_random_uuid()::text, gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now())
on conflict (id) do nothing;
insert into public.profiles (id, username, nickname) values ('de000000-0000-4000-8000-0000000000ff', 'geloeschter-account', 'Gelöschter Account')
on conflict (id) do update set nickname = 'Gelöschter Account';

-- Besitz einer Welt übertragen: nur die Besitzer:in, nur an ein Mitglied; die bisherige Besitzer:in wird Admin.
create or replace function public.worlds_keep_owner()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.created_by is distinct from old.created_by and coalesce(current_setting('app.transfer_world_owner', true), '') <> 'on' then
    raise exception 'Die Besitzer:in einer Welt lässt sich nicht ändern';
  end if;
  return new;
end;
$$;

create or replace function public.transfer_world_ownership(p_world uuid, p_new_owner uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_old uuid;
begin
  select created_by into v_old from public.worlds where id = p_world;
  if v_old is null or v_old <> auth.uid() then
    raise exception 'Das darf nur die Besitzer:in der Welt.';
  end if;
  if p_new_owner = v_old then
    return;
  end if;
  if not exists (select 1 from public.world_members where world_id = p_world and user_id = p_new_owner) then
    raise exception 'Die neue Besitzer:in muss Mitglied der Welt sein.';
  end if;
  perform set_config('app.transfer_world_owner', 'on', true);
  update public.worlds set created_by = p_new_owner where id = p_world;
  perform set_config('app.transfer_world_owner', 'off', true);
  update public.world_members set role = 'admin' where world_id = p_world and user_id = v_old;
  update public.world_members set role = 'member' where world_id = p_world and user_id = p_new_owner;
end;
$$;
revoke execute on function public.transfer_world_ownership(uuid, uuid) from anon, public;
grant execute on function public.transfer_world_ownership(uuid, uuid) to authenticated;

-- Eigene Welten, in denen es noch andere Mitglieder oder deren Charaktere gibt (blockieren das Löschen des Kontos).
create or replace function public.account_deletion_blockers()
returns table (world_id uuid, name text, member_count bigint)
language sql stable security definer set search_path = public as $$
  select w.id, w.name, count(distinct u.uid)
  from public.worlds w
  join lateral (
    select m.user_id as uid from public.world_members m where m.world_id = w.id and m.user_id <> auth.uid()
    union
    select c.owner_id from public.characters c
      where c.world_id = w.id and c.owner_id <> auth.uid() and c.owner_id <> 'de000000-0000-4000-8000-0000000000ff'
  ) u on true
  where w.created_by = auth.uid()
  group by w.id, w.name
  order by w.name;
$$;
revoke execute on function public.account_deletion_blockers() from anon, public;
grant execute on function public.account_deletion_blockers() to authenticated;

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare
  v_uid uuid := auth.uid();
  v_tomb constant uuid := 'de000000-0000-4000-8000-0000000000ff';
begin
  if v_uid is null then
    raise exception 'Nicht angemeldet.';
  end if;
  if v_uid in (v_tomb, 'de000000-0000-4000-8000-000000000001') then
    raise exception 'Dieses Konto kann nicht gelöscht werden.';
  end if;
  if exists (select 1 from public.account_deletion_blockers()) then
    raise exception 'Du besitzt noch Welten mit anderen Mitgliedern. Übertrage zuerst den Besitz.';
  end if;

  -- Welten, in denen niemand sonst Mitglied ist, verschwinden mit dem Konto
  delete from public.worlds where created_by = v_uid;

  -- Inhalte, die für andere sichtbar bleiben sollen, gehen an das Konto „Gelöschter Account“
  update public.characters set owner_id = v_tomb, deleted_at = coalesce(deleted_at, now()), username = null, partner_character_id = null
    where owner_id = v_uid;
  delete from public.wiki_pages where created_by = v_uid and is_draft;
  update public.wiki_pages set created_by = v_tomb where created_by = v_uid;
  update public.character_relationships set created_by = v_tomb where created_by = v_uid;
  update public.story_arcs set created_by = v_tomb where created_by = v_uid;
  update public.custom_emojis set created_by = v_tomb where created_by = v_uid;
  update public.badge_defs set created_by = v_tomb where created_by = v_uid;
  update public.world_custom_fates set created_by = v_tomb where created_by = v_uid;
  update public.world_random_entries set created_by = v_tomb where created_by = v_uid;
  update public.account_chats set created_by = v_tomb where created_by = v_uid and kind <> 'direct';
  update public.chats set created_by = v_tomb where created_by = v_uid;

  -- Alles Übrige (Profil, Mitgliedschaften, Chats, Benachrichtigungen, Redaktion, Freundschaften …) folgt per Kaskade
  delete from auth.users where id = v_uid;
end;
$$;
revoke execute on function public.delete_my_account() from anon, public;
grant execute on function public.delete_my_account() to authenticated;

-- Benachrichtigungen kennen ihre Welt (aus dem Link abgeleitet) und lassen sich auf die aktuelle Welt beschränken.

alter table public.notifications
  add column if not exists world_id uuid references public.worlds (id) on delete cascade;

alter table public.notification_prefs
  add column if not exists only_active_world boolean not null default false;

-- Welt zu einem Link wie /story/<id>, /posts/<id>, /characters/<id>, /wiki/<id>, /worlds/<id>; sonst null (weltübergreifend).
create or replace function public.notification_link_world(p_link text)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m text[];
  v_id uuid;
  v_world uuid;
begin
  m := regexp_match(coalesce(p_link, ''), '^/(story|posts|characters|wiki|worlds)/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})');
  if m is null then
    return null;
  end if;
  v_id := m[2]::uuid;
  if m[1] = 'story' then
    select world_id into v_world from public.story_posts where id = v_id;
  elsif m[1] = 'posts' then
    select c.world_id into v_world from public.posts p join public.characters c on c.id = p.character_id where p.id = v_id;
  elsif m[1] = 'characters' then
    select world_id into v_world from public.characters where id = v_id;
  elsif m[1] = 'wiki' then
    select world_id into v_world from public.wiki_pages where id = v_id;
  else
    select id into v_world from public.worlds where id = v_id;
  end if;
  return v_world;
end;
$$;

revoke all on function public.notification_link_world(text) from public, anon, authenticated;

create or replace function public.notifications_set_world()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.world_id is null then
    new.world_id := public.notification_link_world(new.link);
  end if;
  return new;
end;
$$;

revoke all on function public.notifications_set_world() from public, anon, authenticated;

drop trigger if exists notifications_set_world on public.notifications;
create trigger notifications_set_world
  before insert on public.notifications
  for each row execute function public.notifications_set_world();

update public.notifications set world_id = public.notification_link_world(link) where world_id is null;

create index if not exists notifications_user_world_idx on public.notifications (user_id, world_id, created_at desc);

-- Die alte Variante ohne Geheimnis gab jeder Person ohne Anmeldung die E-Mail-Adresse zu einem Benutzernamen.
-- Der Login nutzt nur noch get_email_for_username(text, text).
drop function if exists public.get_email_for_username(text);

-- Eine Welt mit eingeschaltetem „Erkunden“ (Info oder alles) erscheint auch unter „Welten entdecken“, selbst wenn sie nicht
-- „Öffentlich“ ist und nur auf Einladung beitritt: Wer anderen das Ansehen erlaubt, will auch gefunden werden.
drop function if exists public.public_worlds_overview();
create or replace function public.public_worlds_overview()
returns table (
  id uuid, name text, description text, cover_image_url text, is_demo boolean, member_count bigint, scene_count bigint,
  last_activity timestamptz, is_member boolean, join_mode text, has_request boolean, created_by uuid, preview text
)
language sql stable security definer set search_path = public
as $$
  select
    w.id, w.name, w.description, w.cover_image_url, w.is_demo,
    (select count(*) from public.world_members m where m.world_id = w.id) as member_count,
    (select count(*) from public.story_posts s where s.world_id = w.id and not s.is_private) as scene_count,
    greatest(
      w.created_at,
      (select max(s.created_at) from public.story_posts s where s.world_id = w.id and not s.is_private),
      (select max(e.created_at) from public.story_entries e join public.story_posts s on s.id = e.story_post_id where s.world_id = w.id and not s.is_private)
    ) as last_activity,
    exists (select 1 from public.world_members m where m.world_id = w.id and m.user_id = auth.uid()) as is_member,
    w.join_mode,
    exists (select 1 from public.world_join_requests r where r.world_id = w.id and r.user_id = auth.uid() and r.status = 'pending') as has_request,
    w.created_by,
    w.preview
  from public.worlds w
  where w.is_public or w.is_demo or w.preview <> 'none'
  order by w.is_demo desc, last_activity desc nulls last;
$$;
revoke execute on function public.public_worlds_overview() from public, anon;
grant execute on function public.public_worlds_overview() to authenticated;

-- Neue Emojis gelten nur in der Welt, in der sie hochgeladen wurden. Bestehende bleiben wie bisher in allen Welten nutzbar
-- (world_only = false); der Name ist unter diesen eindeutig, bei Welt-Emojis je Welt.
alter table public.custom_emojis add column if not exists world_only boolean not null default false;

drop index if exists public.custom_emojis_name_idx;
create unique index if not exists custom_emojis_name_idx on public.custom_emojis (name) where not world_only;
create unique index if not exists custom_emojis_world_name_idx on public.custom_emojis (world_id, name) where world_only;

alter table public.custom_emojis drop constraint if exists custom_emojis_world_only_check;
alter table public.custom_emojis add constraint custom_emojis_world_only_check check (not world_only or world_id is not null);

drop policy if exists "custom_emojis_select_all" on public.custom_emojis;
drop policy if exists "custom_emojis_select_visible" on public.custom_emojis;
create policy "custom_emojis_select_visible" on public.custom_emojis
  for select to authenticated using (not world_only or public.is_world_member(world_id));

drop policy if exists "custom_emojis_insert_own" on public.custom_emojis;
drop policy if exists "custom_emojis_insert_own_scoped" on public.custom_emojis;
create policy "custom_emojis_insert_own_scoped" on public.custom_emojis
  for insert to authenticated with check (created_by = auth.uid() and (not world_only or public.is_world_member(world_id)));

-- Wird eine Welt gelöscht, verschwinden ihre Welt-Emojis mit (die älteren, weltübergreifenden bleiben wie bisher).
create or replace function public.delete_world_emojis()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.custom_emojis where world_id = old.id and world_only;
  return old;
end;
$$;
revoke execute on function public.delete_world_emojis() from public, anon, authenticated;

drop trigger if exists worlds_delete_emojis on public.worlds;
create trigger worlds_delete_emojis before delete on public.worlds
  for each row execute function public.delete_world_emojis();

-- Erkunden: Figuren lassen sich anklicken (Profil mit Beiträgen und ChaBo). Wie die übrigen Vorschau-Funktionen nur, wenn die Welt das
-- Erkunden erlaubt; Beiträge nur bei „alles“; ein ChaBo nur ohne Geheimes (das liegt in character_sheet_secrets und ist hier nie dabei).
create or replace function public.world_preview_character(p_char uuid)
returns table (id uuid, world_id uuid, name text, username text, bio text, avatar_url text, banner_url text, is_npc boolean,
               theme_font text, theme_accent text, theme_bg text, post_count bigint, follower_count bigint, following_count bigint,
               has_sheet boolean, dice_enabled boolean, preview text, talent_config jsonb)
language sql stable security definer set search_path = public
as $$
  select c.id, c.world_id, c.name, c.username, c.bio, c.avatar_url, c.banner_url, coalesce(c.is_npc, false),
         c.theme_font, c.theme_accent, c.theme_bg,
         case when w.preview = 'full'
              then (select count(*) from public.posts p where p.character_id = c.id and coalesce(p.publish_at, now()) <= now())
              else 0 end,
         (select count(*) from public.character_follows f where f.followed_id = c.id),
         (select count(*) from public.character_follows f where f.follower_id = c.id),
         exists (select 1 from public.character_sheets s where s.character_id = c.id),
         coalesce(w.dice_enabled, true), w.preview, w.talent_config
  from public.characters c join public.worlds w on w.id = c.world_id
  where c.id = p_char and w.preview <> 'none' and c.deleted_at is null;
$$;

create or replace function public.world_preview_character_sheet(p_char uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select s.data
  from public.character_sheets s
  join public.characters c on c.id = s.character_id
  join public.worlds w on w.id = c.world_id
  where s.character_id = p_char and w.preview <> 'none' and c.deleted_at is null;
$$;

create or replace function public.world_preview_character_posts(p_char uuid)
returns table (id uuid, content text, media_url text, media_type text, media_urls text[], created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select p.id, p.content, p.media_url, p.media_type, p.media_urls, p.created_at
  from public.posts p
  join public.characters c on c.id = p.character_id
  join public.worlds w on w.id = c.world_id
  where p.character_id = p_char and w.preview = 'full' and c.deleted_at is null and coalesce(p.publish_at, now()) <= now()
  order by p.created_at desc
  limit 60;
$$;

revoke execute on function public.world_preview_character(uuid), public.world_preview_character_sheet(uuid), public.world_preview_character_posts(uuid) from public, anon;
grant execute on function public.world_preview_character(uuid), public.world_preview_character_sheet(uuid), public.world_preview_character_posts(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Besondere Naturen einer Welt (Name + Attribut-Boni je Natur); null = die zwei Standard-Naturen Werwolf und Vampir.
alter table public.worlds add column if not exists nature_config jsonb;

-- Neue Welten starten ohne Würfeln (bestehende Welten behalten ihren Wert).
alter table public.worlds alter column dice_enabled set default false;

-- ---------------------------------------------------------------------------
-- Erkunden: die Vorschau-Figur liefert auch die Naturen der Welt (für die Anzeige der Besonderen Natur im ChaBo).
drop function if exists public.world_preview_character(uuid);
create function public.world_preview_character(p_char uuid)
returns table (id uuid, world_id uuid, name text, username text, bio text, avatar_url text, banner_url text, is_npc boolean,
               theme_font text, theme_accent text, theme_bg text, post_count bigint, follower_count bigint, following_count bigint,
               has_sheet boolean, dice_enabled boolean, preview text, talent_config jsonb, nature_config jsonb)
language sql stable security definer set search_path = public
as $$
  select c.id, c.world_id, c.name, c.username, c.bio, c.avatar_url, c.banner_url, coalesce(c.is_npc, false),
         c.theme_font, c.theme_accent, c.theme_bg,
         case when w.preview = 'full'
              then (select count(*) from public.posts p where p.character_id = c.id and coalesce(p.publish_at, now()) <= now())
              else 0 end,
         (select count(*) from public.character_follows f where f.followed_id = c.id),
         (select count(*) from public.character_follows f where f.follower_id = c.id),
         exists (select 1 from public.character_sheets s where s.character_id = c.id),
         coalesce(w.dice_enabled, true), w.preview, w.talent_config, w.nature_config
  from public.characters c join public.worlds w on w.id = c.world_id
  where c.id = p_char and w.preview <> 'none' and c.deleted_at is null;
$$;

revoke execute on function public.world_preview_character(uuid) from public, anon;
grant execute on function public.world_preview_character(uuid) to authenticated;


notify pgrst, 'reload schema';

-- ===== migration_world_admin_tools.sql =====
-- Werkzeuge für Welt-Admins: Geheimes ein-/ausschalten, Meldungen über Ereignisse in der Welt, Übersicht mit Zahlen.

-- 1) Geheime Felder in dieser Welt erlaubt? Bestehende Welten bleiben auf „ja“.
alter table public.worlds add column if not exists allow_secrets boolean not null default true;

-- 2) Welche Admin-Meldungen hat eine Admin in einer Welt ausgeschaltet? (Standard: nichts, also alles an)
create table if not exists public.world_admin_notify_prefs (
  world_id uuid not null references public.worlds (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  muted_events text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (world_id, user_id)
);

alter table public.world_admin_notify_prefs enable row level security;

drop policy if exists world_admin_notify_prefs_select on public.world_admin_notify_prefs;
create policy world_admin_notify_prefs_select on public.world_admin_notify_prefs
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists world_admin_notify_prefs_write on public.world_admin_notify_prefs;
create policy world_admin_notify_prefs_write on public.world_admin_notify_prefs
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_world_admin(world_id))
  with check (user_id = (select auth.uid()) and public.is_world_admin(world_id));

-- Wer in dieser Welt soll von diesem Ereignis erfahren? Besitzer:in und Admins, die es nicht ausgeschaltet haben,
-- ohne die auslösende Person. Aufrufen darf nur, wer selbst Mitglied der Welt ist.
create or replace function public.world_admin_recipients(p_world uuid, p_event text)
returns setof uuid
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_world_member(p_world) then
    return;
  end if;
  return query
    select r.uid
    from (
      select w.created_by as uid from public.worlds w where w.id = p_world
      union
      select wm.user_id from public.world_members wm where wm.world_id = p_world and wm.role = 'admin'
    ) r
    where r.uid <> auth.uid()
      and not exists (
        select 1 from public.world_admin_notify_prefs np
        where np.world_id = p_world and np.user_id = r.uid and p_event = any (np.muted_events)
      );
end;
$$;

revoke all on function public.world_admin_recipients(uuid, text) from public, anon;
grant execute on function public.world_admin_recipients(uuid, text) to authenticated;

-- 3) Übersicht einer Welt (nur Besitzer:in, Admins und App-Admins). Zahlen und Namen, nie Inhalte oder Geheimes im Einzelnen.
create or replace function public.world_overview(p_world uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v jsonb;
begin
  if not (public.is_world_admin(p_world) or public.is_app_admin()) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;

  with
  w as (select * from public.worlds where id = p_world),
  chars as (
    select c.id, c.owner_id, c.name, c.avatar_url, c.choices, coalesce(c.is_npc, false) as is_npc
    from public.characters c where c.world_id = p_world and c.deleted_at is null
  ),
  writes as (
    select c.owner_id, c.id as character_id, x.created_at, 'post' as kind
      from chars c join public.posts x on x.character_id = c.id
    union all
    select c.owner_id, c.id, e.created_at, 'entry'
      from chars c join public.story_entries e on e.character_id = c.id
    union all
    select c.owner_id, c.id, m.created_at, 'message'
      from chars c join public.messages m on m.character_id = c.id
  ),
  mem as (
    select wm.user_id, wm.joined_at,
           case when wm.user_id = (select created_by from w) then 'owner' else wm.role end as role,
           p.username, p.nickname
    from public.world_members wm join public.profiles p on p.id = wm.user_id
    where wm.world_id = p_world
  )
  select jsonb_build_object(
    'members', jsonb_build_object(
      'total', (select count(*) from mem),
      'admins', (select count(*) from mem where role in ('owner', 'admin')),
      'new_7d', (select count(*) from mem where joined_at > now() - interval '7 days'),
      'new_30d', (select count(*) from mem where joined_at > now() - interval '30 days'),
      'pending_requests', (select count(*) from public.world_join_requests r where r.world_id = p_world and r.status = 'pending'),
      'list', (
        select coalesce(jsonb_agg(row_to_json(t) order by t.joined_at), '[]'::jsonb) from (
          select m.user_id, m.username, m.nickname, m.role, m.joined_at,
                 (select count(*) from chars c where c.owner_id = m.user_id and not c.is_npc) as characters,
                 (select count(*) from chars c where c.owner_id = m.user_id and c.is_npc) as npcs,
                 (select c.id from chars c where c.owner_id = m.user_id and not c.is_npc order by c.name limit 1) as character_id,
                 (select c.avatar_url from chars c where c.owner_id = m.user_id and not c.is_npc order by c.name limit 1) as avatar_url,
                 (select max(x.created_at) from writes x where x.owner_id = m.user_id) as last_written_at
          from mem m
        ) t
      )
    ),
    'characters', jsonb_build_object(
      'total', (select count(*) from chars where not is_npc),
      'npcs', (select count(*) from chars where is_npc),
      'lists', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', l.id, 'label', l.label, 'is_species', l.is_species, 'mode', l.mode,
          'options', (
            select coalesce(jsonb_agg(jsonb_build_object(
              'label', o.label, 'max_count', o.max_count,
              'used', (select count(*) from chars c where c.choices ->> l.id::text = o.label)
            ) order by o.sort_order, o.label), '[]'::jsonb)
            from public.world_choice_options o where o.list_id = l.id
          )
        ) order by l.is_species desc, l.sort_order, l.label), '[]'::jsonb)
        from public.world_choice_lists l where l.world_id = p_world
      )
    ),
    'activity', jsonb_build_object(
      'posts_7d', (select count(*) from writes where kind = 'post' and created_at > now() - interval '7 days'),
      'scene_entries_7d', (select count(*) from writes where kind = 'entry' and created_at > now() - interval '7 days'),
      'messages_7d', (select count(*) from writes where kind = 'message' and created_at > now() - interval '7 days'),
      'scenes_active', (select count(*) from public.story_posts s where s.world_id = p_world and not s.archived),
      'scenes_archived', (select count(*) from public.story_posts s where s.world_id = p_world and s.archived),
      'top_writers', (
        select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from (
          select c.name, count(*) as n
          from writes x join chars c on c.id = x.character_id
          where x.created_at > now() - interval '7 days' and not c.is_npc
          group by c.id, c.name order by count(*) desc, c.name limit 5
        ) t
      )
    ),
    'content', jsonb_build_object(
      'wiki_pages', (select count(*) from public.wiki_pages p where p.world_id = p_world),
      'arcs', (select count(*) from public.story_arcs a where a.world_id = p_world),
      'relationships', (select count(*) from public.character_relationships r where r.world_id = p_world),
      'secret_entries', (
        select coalesce(sum(
          coalesce(jsonb_array_length(case when jsonb_typeof(s.data -> 'personalFields') = 'array' then s.data -> 'personalFields' end), 0)
          + coalesce(jsonb_array_length(case when jsonb_typeof(s.data -> 'family') = 'array' then s.data -> 'family' end), 0)
          + coalesce(jsonb_array_length(case when jsonb_typeof(s.data -> 'notesBlocks') = 'array' then s.data -> 'notesBlocks' end), 0)
        ), 0)
        from public.character_sheet_secrets s join chars c on c.id = s.character_id
      ) + (select count(*) from public.character_relationships r where r.world_id = p_world and r.is_secret)
    )
  ) into v;

  return v;
end;
$$;

revoke all on function public.world_overview(uuid) from public, anon;
grant execute on function public.world_overview(uuid) to authenticated;

notify pgrst, 'reload schema';

-- ===== migration_character_claims.sql =====
-- Rollen zu vergeben: Admins legen NPCs an und geben sie zur Vergabe frei. Mitglieder fragen sie an (ein Admin entscheidet),
-- oder ein Admin bietet sie einer Person an (die Person nimmt an). Bei der Übergabe wechselt der Charakter samt Geschichte auf das
-- Konto der neuen Besitzer:in. Zurückgeben macht ihn wieder zu einer freien Rolle der Welt-Besitzerin.

alter table public.characters add column if not exists claimable boolean not null default false;

-- Anfragen (Mitglied → Admins) und Angebote (Admin → Mitglied)
create table if not exists public.character_claims (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  -- anfragende bzw. angebotene Person
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('request', 'offer')),
  message text not null default '' check (char_length(message) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  created_by uuid references public.profiles (id) on delete set null,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists character_claims_pending_idx on public.character_claims (character_id, user_id) where status = 'pending';
create index if not exists character_claims_world_idx on public.character_claims (world_id, status);
create index if not exists character_claims_user_idx on public.character_claims (user_id, status);

alter table public.character_claims enable row level security;
drop policy if exists character_claims_select on public.character_claims;
create policy character_claims_select on public.character_claims
  for select to authenticated using (user_id = (select auth.uid()) or public.is_world_admin(world_id));
-- Schreiben nur über die Funktionen unten

-- Protokoll der Übergaben
create table if not exists public.character_transfers (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  from_user uuid references public.profiles (id) on delete set null,
  to_user uuid references public.profiles (id) on delete set null,
  by_user uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists character_transfers_char_idx on public.character_transfers (character_id, created_at desc);
alter table public.character_transfers enable row level security;
drop policy if exists character_transfers_select on public.character_transfers;
create policy character_transfers_select on public.character_transfers
  for select to authenticated using (
    public.is_world_admin(world_id) or from_user = (select auth.uid()) or to_user = (select auth.uid())
  );

-- Die Sperre „Besitz ändert nur die Besitzer:in“ gilt weiter; die Übergabe-Funktionen setzen ein Zeichen, das nur innerhalb ihrer Transaktion gilt.
create or replace function public.characters_npc_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('app.character_transfer', true), '') = '1' then
    return new;
  end if;
  if auth.uid() is not null and old.owner_id <> auth.uid() then
    if new.is_npc is distinct from old.is_npc then
      raise exception 'Nur die Person, die den Charakter angelegt hat, kann ihn zum NPC machen oder zurückverwandeln.';
    end if;
    if new.owner_id is distinct from old.owner_id then
      raise exception 'Die Besitzer:in eines Charakters kann nur sie selbst ändern.';
    end if;
  end if;
  return new;
end $$;

-- Alle Admins (nicht nur die Besitzer:in der Welt) dürfen NPCs und freie Rollen bearbeiten, löschen und ihren Bogen pflegen
alter policy "characters_update_world_owner_npc" on public.characters
  using (is_npc and public.is_world_admin(world_id)) with check (is_npc and public.is_world_admin(world_id));
alter policy "characters_delete_world_owner_npc" on public.characters
  using (is_npc and public.is_world_admin(world_id));
alter policy "character_sheets_insert_world_owner_npc" on public.character_sheets
  with check (exists (select 1 from public.characters c where c.id = character_sheets.character_id and c.is_npc and public.is_world_admin(c.world_id)));
alter policy "character_sheets_update_world_owner_npc" on public.character_sheets
  using (exists (select 1 from public.characters c where c.id = character_sheets.character_id and c.is_npc and public.is_world_admin(c.world_id)))
  with check (exists (select 1 from public.characters c where c.id = character_sheets.character_id and c.is_npc and public.is_world_admin(c.world_id)));
alter policy "character_sheets_delete_world_owner_npc" on public.character_sheets
  using (exists (select 1 from public.characters c where c.id = character_sheets.character_id and c.is_npc and public.is_world_admin(c.world_id)));
alter policy "character_sheet_secrets_select_world_owner_npc" on public.character_sheet_secrets
  using (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.is_npc and public.is_world_admin(c.world_id)));
alter policy "character_sheet_secrets_insert_world_owner_npc" on public.character_sheet_secrets
  with check (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.is_npc and public.is_world_admin(c.world_id)));
alter policy "character_sheet_secrets_update_world_owner_npc" on public.character_sheet_secrets
  using (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.is_npc and public.is_world_admin(c.world_id)))
  with check (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.is_npc and public.is_world_admin(c.world_id)));
alter policy "character_sheet_secrets_delete_world_owner_npc" on public.character_sheet_secrets
  using (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and c.is_npc and public.is_world_admin(c.world_id)));
alter policy "character_sheet_log_insert_world_owner_npc" on public.character_sheet_log
  with check (actor_id = auth.uid() and exists (select 1 from public.characters c where c.id = character_sheet_log.character_id and c.is_npc and public.is_world_admin(c.world_id)));

-- Übergabe (nur intern): Besitz wechseln, kein NPC mehr, nicht mehr zu vergeben, andere offene Anfragen erledigen, protokollieren
create or replace function public._transfer_character(p_char uuid, p_to uuid, p_by uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
begin
  select id, world_id, owner_id, deleted_at into c from public.characters where id = p_char for update;
  if not found or c.deleted_at is not null then
    raise exception 'Diesen Charakter gibt es nicht mehr.';
  end if;
  if not exists (select 1 from public.world_members wm where wm.world_id = c.world_id and wm.user_id = p_to) then
    raise exception 'Die Person ist kein Mitglied dieser Welt.';
  end if;
  perform set_config('app.character_transfer', '1', true);
  update public.characters set owner_id = p_to, is_npc = false, claimable = false where id = p_char;
  perform set_config('app.character_transfer', '', true);
  update public.character_claims
     set status = 'declined', decided_by = p_by, decided_at = now()
   where character_id = p_char and status = 'pending';
  insert into public.character_transfers (world_id, character_id, from_user, to_user, by_user)
  values (c.world_id, p_char, c.owner_id, p_to, p_by);
end;
$$;
revoke all on function public._transfer_character(uuid, uuid, uuid) from public, anon, authenticated;

-- Rolle anfragen (Mitglied)
create or replace function public.request_character(p_character uuid, p_message text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select id, world_id, name, owner_id, is_npc, claimable, deleted_at into c from public.characters where id = p_character;
  if not found or c.deleted_at is not null or not c.is_npc or not c.claimable then
    raise exception 'Diese Rolle ist nicht zu vergeben.';
  end if;
  if not public.is_world_member(c.world_id) then
    raise exception 'Du musst Mitglied der Welt sein.';
  end if;
  if (select count(*) from public.character_claims x where x.world_id = c.world_id and x.user_id = auth.uid() and x.kind = 'request' and x.status = 'pending') >= 3 then
    raise exception 'Du hast schon drei offene Anfragen. Warte auf eine Antwort oder ziehe eine zurück.';
  end if;
  insert into public.character_claims (world_id, character_id, user_id, kind, message, created_by)
  values (c.world_id, c.id, auth.uid(), 'request', left(coalesce(p_message, ''), 500), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'world_id', c.world_id, 'character_name', c.name);
exception when unique_violation then
  raise exception 'Du hast diese Rolle schon angefragt.';
end;
$$;

-- Rolle einer Person anbieten (Admin)
create or replace function public.offer_character(p_character uuid, p_user uuid, p_message text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select id, world_id, name, is_npc, deleted_at into c from public.characters where id = p_character;
  if not found or c.deleted_at is not null or not c.is_npc then
    raise exception 'Nur NPCs lassen sich anbieten.';
  end if;
  if not public.is_world_admin(c.world_id) then
    raise exception 'Das dürfen nur Admins der Welt.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.world_members wm where wm.world_id = c.world_id and wm.user_id = p_user) then
    raise exception 'Die Person ist kein Mitglied dieser Welt.';
  end if;
  if exists (select 1 from public.character_claims x where x.character_id = c.id and x.kind = 'offer' and x.status = 'pending') then
    raise exception 'Diese Rolle ist schon jemandem angeboten. Ziehe das Angebot zurück, um sie jemand anderem anzubieten.';
  end if;
  insert into public.character_claims (world_id, character_id, user_id, kind, message, created_by)
  values (c.world_id, c.id, p_user, 'offer', left(coalesce(p_message, ''), 500), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'world_id', c.world_id, 'character_name', c.name, 'user_id', p_user);
exception when unique_violation then
  raise exception 'Dieser Person ist die Rolle schon angeboten.';
end;
$$;

-- Anfrage entscheiden (Admin) bzw. Angebot annehmen oder ablehnen (angebotene Person)
create or replace function public.decide_character_claim(p_claim uuid, p_approve boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  k record;
  c record;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select * into k from public.character_claims where id = p_claim for update;
  if not found or k.status <> 'pending' then
    raise exception 'Diese Anfrage ist schon erledigt.';
  end if;
  if k.kind = 'request' then
    if not public.is_world_admin(k.world_id) then
      raise exception 'Das dürfen nur Admins der Welt.' using errcode = '42501';
    end if;
  else
    if k.user_id <> auth.uid() then
      raise exception 'Dieses Angebot gilt einer anderen Person.' using errcode = '42501';
    end if;
  end if;
  select id, name, is_npc, deleted_at into c from public.characters where id = k.character_id;
  if p_approve and (not found or c.deleted_at is not null or not c.is_npc) then
    raise exception 'Diese Rolle ist nicht mehr frei.';
  end if;
  update public.character_claims
     set status = case when p_approve then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now()
   where id = k.id;
  if p_approve then
    perform public._transfer_character(k.character_id, k.user_id, auth.uid());
  end if;
  return jsonb_build_object(
    'kind', k.kind, 'approved', p_approve, 'world_id', k.world_id, 'character_id', k.character_id,
    'character_name', c.name, 'user_id', k.user_id, 'created_by', k.created_by
  );
end;
$$;

-- Zurückziehen: die anfragende Person ihre Anfrage, ein Admin ein Angebot
create or replace function public.withdraw_character_claim(p_claim uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  k record;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select * into k from public.character_claims where id = p_claim for update;
  if not found or k.status <> 'pending' then
    raise exception 'Das ist schon erledigt.';
  end if;
  if not ((k.kind = 'request' and k.user_id = auth.uid()) or (k.kind = 'offer' and public.is_world_admin(k.world_id))) then
    raise exception 'Das darfst du nicht.' using errcode = '42501';
  end if;
  update public.character_claims set status = 'withdrawn', decided_by = auth.uid(), decided_at = now() where id = k.id;
end;
$$;

-- Charakter an die Welt zurückgeben: wird wieder eine freie Rolle der Welt-Besitzerin
create or replace function public.release_character(p_character uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  w record;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select id, world_id, name, owner_id, is_npc, deleted_at into c from public.characters where id = p_character for update;
  if not found or c.deleted_at is not null then raise exception 'Diesen Charakter gibt es nicht.'; end if;
  if c.owner_id <> auth.uid() then raise exception 'Das ist nicht dein Charakter.' using errcode = '42501'; end if;
  select created_by into w from public.worlds where id = c.world_id;
  if w.created_by = auth.uid() then
    raise exception 'Als Besitzer:in der Welt machst du den Charakter einfach zum NPC.';
  end if;
  perform set_config('app.character_transfer', '1', true);
  update public.characters set owner_id = w.created_by, is_npc = true, claimable = true where id = p_character;
  perform set_config('app.character_transfer', '', true);
  insert into public.character_transfers (world_id, character_id, from_user, to_user, by_user)
  values (c.world_id, p_character, auth.uid(), w.created_by, auth.uid());
  return jsonb_build_object('world_id', c.world_id, 'character_name', c.name);
end;
$$;

revoke all on function public.request_character(uuid, text) from public, anon;
revoke all on function public.offer_character(uuid, uuid, text) from public, anon;
revoke all on function public.decide_character_claim(uuid, boolean) from public, anon;
revoke all on function public.withdraw_character_claim(uuid) from public, anon;
revoke all on function public.release_character(uuid) from public, anon;
grant execute on function public.request_character(uuid, text) to authenticated;
grant execute on function public.offer_character(uuid, uuid, text) to authenticated;
grant execute on function public.decide_character_claim(uuid, boolean) to authenticated;
grant execute on function public.withdraw_character_claim(uuid) to authenticated;
grant execute on function public.release_character(uuid) to authenticated;

notify pgrst, 'reload schema';

-- ===== migration_role_join.sql =====
-- Rollen schon vor dem Beitritt: freie Rollen in der Vorschau zeigen und sie beim Beitrittsantrag gleich mitanfragen.

-- Gewünschte Rolle eines Beitrittsantrags
alter table public.world_join_requests add column if not exists character_id uuid references public.characters (id) on delete set null;

-- Freie Rollen für die Vorschau (gleiche Freigabe wie die Figuren: Einstellung „Erkunden“ der Welt)
create or replace function public.world_preview_roles(p_world uuid)
returns table (id uuid, name text, avatar_url text, bio text, species text)
language sql stable security definer set search_path = public
as $$
  select c.id, c.name, c.avatar_url, c.bio,
         coalesce(
           nullif((select c.choices ->> l.id::text from public.world_choice_lists l where l.world_id = c.world_id and l.is_species limit 1), ''),
           case c.species when 'vampir' then 'Vampir' when 'werwolf' then 'Werwolf' when 'mensch' then 'Mensch' else null end
         )
  from public.characters c join public.worlds w on w.id = c.world_id
  where c.world_id = p_world and w.preview <> 'none' and c.deleted_at is null and c.is_npc and c.claimable
  order by c.name
  limit 100;
$$;
revoke execute on function public.world_preview_roles(uuid) from public, anon;
grant execute on function public.world_preview_roles(uuid) to authenticated;

-- Nach der Annahme eines Beitrittsantrags mit Rolle (Admin): Rolle gleich geben oder als offene Anfrage vormerken
create or replace function public.resolve_requested_role(p_request uuid, p_give boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  c record;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select * into r from public.world_join_requests where id = p_request;
  if not found or r.status <> 'approved' or r.character_id is null then
    return null;
  end if;
  if not public.is_world_admin(r.world_id) then
    raise exception 'Das dürfen nur Admins der Welt.' using errcode = '42501';
  end if;
  select id, name, is_npc, claimable, deleted_at into c from public.characters where id = r.character_id and world_id = r.world_id;
  if not found or c.deleted_at is not null or not c.is_npc or not c.claimable then
    return null;
  end if;
  if p_give then
    perform public._transfer_character(c.id, r.user_id, auth.uid());
  else
    insert into public.character_claims (world_id, character_id, user_id, kind, message, created_by)
    values (r.world_id, c.id, r.user_id, 'request', left(coalesce(r.message, ''), 500), r.user_id)
    on conflict do nothing;
  end if;
  return jsonb_build_object('character_id', c.id, 'character_name', c.name, 'user_id', r.user_id, 'world_id', r.world_id, 'given', p_give);
end;
$$;
revoke execute on function public.resolve_requested_role(uuid, boolean) from public, anon;
grant execute on function public.resolve_requested_role(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';

-- ===== migration_world_invites.sql =====
-- Einladungslinks mit Schlüssel: Wer den Link hat, tritt auch einer Welt „Nur auf Einladung“ oder „Auf Anfrage“ direkt bei.
-- Ohne Schlüssel (alter Link nur mit Welt-ID) gilt weiter die Beitrittsart der Welt.
create table if not exists public.world_invites (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists world_invites_world_idx on public.world_invites (world_id) where revoked_at is null;

alter table public.world_invites enable row level security;
drop policy if exists world_invites_admin on public.world_invites;
create policy world_invites_admin on public.world_invites
  for all to authenticated
  using (public.is_world_admin(world_id))
  with check (public.is_world_admin(world_id) and created_by = (select auth.uid()));

-- Ist dieser Schlüssel für diese Welt gültig? (für die Einladungsseite, auch für Nicht-Mitglieder)
create or replace function public.invite_valid(p_world uuid, p_token text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.world_invites i where i.world_id = p_world and i.token = p_token and i.revoked_at is null);
$$;
revoke execute on function public.invite_valid(uuid, text) from public, anon;
grant execute on function public.invite_valid(uuid, text) to authenticated;

-- Mit gültigem Schlüssel Mitglied werden
create or replace function public.join_world_by_invite(p_world uuid, p_token text)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then return 'Nicht angemeldet.'; end if;
  if not exists (select 1 from public.world_invites i where i.world_id = p_world and i.token = p_token and i.revoked_at is null) then
    return 'Dieser Einladungslink ist nicht mehr gültig. Bitte die Admins um einen neuen.';
  end if;
  insert into public.world_members (world_id, user_id, role) values (p_world, auth.uid(), 'member') on conflict do nothing;
  -- Eine offene Beitrittsanfrage ist damit erledigt
  update public.world_join_requests set status = 'approved', decided_at = now()
   where world_id = p_world and user_id = auth.uid() and status = 'pending';
  return null;
end;
$$;
revoke execute on function public.join_world_by_invite(uuid, text) from public, anon;
grant execute on function public.join_world_by_invite(uuid, text) to authenticated;

notify pgrst, 'reload schema';

-- Beitrittsanfragen auch für Welten „Nur auf Einladung“ (über alte Links ohne Schlüssel)
alter policy world_join_requests_insert on public.world_join_requests with check (
  user_id = (select auth.uid())
  and status = 'pending'
  and not public.is_world_member(world_id)
  and exists (select 1 from public.worlds w where w.id = world_id and w.join_mode in ('request', 'invite'))
);

-- ===== migration_welcome_cards.sql =====
-- Willkommens-Karten und Freunde finden: Beitritte werden in der Redaktion angekündigt (abschaltbar), mit „Befreunden“ und „Begrüßen“.
alter table public.profiles add column if not exists announce_joins boolean not null default true;
alter table public.profiles add column if not exists intro_public boolean not null default false;

create table if not exists public.welcome_announcements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Welt-Karte (nur für Mitglieder dieser Welt) oder App-weit (null, nur mit Zustimmung)
  world_id uuid references public.worlds (id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists welcome_announcements_world_idx on public.welcome_announcements (user_id, world_id) where world_id is not null;
create unique index if not exists welcome_announcements_app_idx on public.welcome_announcements (user_id) where world_id is null;
create index if not exists welcome_announcements_recent_idx on public.welcome_announcements (created_at desc);

alter table public.welcome_announcements enable row level security;
drop policy if exists welcome_announcements_select on public.welcome_announcements;
create policy welcome_announcements_select on public.welcome_announcements
  for select to authenticated using (world_id is null or public.is_world_member(world_id));

create table if not exists public.welcome_greetings (
  announcement_id uuid not null references public.welcome_announcements (id) on delete cascade,
  from_user uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (announcement_id, from_user)
);
alter table public.welcome_greetings enable row level security;
drop policy if exists welcome_greetings_select on public.welcome_greetings;
create policy welcome_greetings_select on public.welcome_greetings
  for select to authenticated using (from_user = (select auth.uid()));
drop policy if exists welcome_greetings_insert on public.welcome_greetings;
create policy welcome_greetings_insert on public.welcome_greetings
  for insert to authenticated with check (
    from_user = (select auth.uid())
    and exists (select 1 from public.welcome_announcements a where a.id = announcement_id and a.user_id <> (select auth.uid()))
  );

-- Beitritt zu einer Welt ankündigen (nicht die eigene Welt, nicht die Übungswelt, nicht Test- und offizielle Konten)
create or replace function public.announce_world_join()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  w record;
  p record;
begin
  select created_by, coalesce(is_demo, false) as is_demo into w from public.worlds where id = new.world_id;
  if not found or w.created_by = new.user_id or w.is_demo then
    return new;
  end if;
  select announce_joins into p from public.profiles where id = new.user_id;
  if not coalesce(p.announce_joins, true) then
    return new;
  end if;
  if exists (select 1 from public.account_marks m where m.user_id = new.user_id and m.kind in ('test', 'official')) then
    return new;
  end if;
  insert into public.welcome_announcements (user_id, world_id) values (new.user_id, new.world_id) on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists world_members_announce_trg on public.world_members;
create trigger world_members_announce_trg after insert on public.world_members
  for each row execute function public.announce_world_join();

-- Neues Konto: Vorstellung für alle nur, wenn bei der Registrierung gewünscht
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_intro boolean := coalesce((new.raw_user_meta_data ->> 'intro_public') = 'true', false);
begin
  insert into public.profiles (id, username, intro_public)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)), v_intro);
  if v_intro then
    insert into public.welcome_announcements (user_id, world_id) values (new.id, null) on conflict do nothing;
  end if;
  return new;
end;
$$;

-- Einstellungen: Beitritte ankündigen und App-weite Vorstellung ein-/ausschalten
create or replace function public.set_welcome_prefs(p_announce_joins boolean, p_intro_public boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  update public.profiles set announce_joins = p_announce_joins, intro_public = p_intro_public where id = auth.uid();
  if p_intro_public then
    insert into public.welcome_announcements (user_id, world_id) values (auth.uid(), null) on conflict do nothing;
  else
    delete from public.welcome_announcements where user_id = auth.uid() and world_id is null;
  end if;
  if not p_announce_joins then
    delete from public.welcome_announcements where user_id = auth.uid() and world_id is not null;
  end if;
end;
$$;
revoke all on function public.set_welcome_prefs(boolean, boolean) from public, anon;
grant execute on function public.set_welcome_prefs(boolean, boolean) to authenticated;

notify pgrst, 'reload schema';

-- ===== migration_character_created_by.sql =====
-- Wer hat den Charakter ursprünglich angelegt? (bleibt auch nach einer Übergabe erhalten; Grundlage der Liste „Angelegt“)
alter table public.characters add column if not exists created_by uuid references public.profiles (id) on delete set null;
update public.characters set created_by = owner_id where created_by is null;
create index if not exists characters_created_by_idx on public.characters (created_by, world_id) where deleted_at is null;

create or replace function public.characters_set_created_by() returns trigger
language plpgsql as $$
begin
  if new.created_by is null then
    new.created_by := new.owner_id;
  end if;
  return new;
end $$;
drop trigger if exists characters_set_created_by_trg on public.characters;
create trigger characters_set_created_by_trg before insert on public.characters
  for each row execute function public.characters_set_created_by();

notify pgrst, 'reload schema';

-- ===== migration_character_claims_main.sql =====
-- Auch Hauptcharaktere lassen sich vergeben (nicht nur NPCs): Die Besitzer:in gibt ihren Charakter frei oder bietet ihn an,
-- der Charakter bleibt ein normaler Charakter und wechselt samt Geschichte das Konto. Entscheiden dürfen Admins und die Besitzer:in.

-- Anfragen und Angebote sieht auch die Besitzer:in des Charakters
drop policy if exists character_claims_select on public.character_claims;
create policy character_claims_select on public.character_claims
  for select to authenticated using (
    user_id = (select auth.uid())
    or public.is_world_admin(world_id)
    or exists (select 1 from public.characters c where c.id = character_claims.character_id and c.owner_id = (select auth.uid()))
  );

-- Vorschau: freigegebene Rollen, NPC oder Hauptcharakter
create or replace function public.world_preview_roles(p_world uuid)
returns table (id uuid, name text, avatar_url text, bio text, species text)
language sql stable security definer set search_path = public
as $$
  select c.id, c.name, c.avatar_url, c.bio,
         coalesce(
           nullif((select c.choices ->> l.id::text from public.world_choice_lists l where l.world_id = c.world_id and l.is_species limit 1), ''),
           case c.species when 'vampir' then 'Vampir' when 'werwolf' then 'Werwolf' when 'mensch' then 'Mensch' else null end
         )
  from public.characters c join public.worlds w on w.id = c.world_id
  where c.world_id = p_world and w.preview <> 'none' and c.deleted_at is null and c.claimable
  order by c.name
  limit 100;
$$;

-- Rolle anfragen: jeder freigegebene Charakter (nicht der eigene)
create or replace function public.request_character(p_character uuid, p_message text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select id, world_id, name, owner_id, is_npc, claimable, deleted_at into c from public.characters where id = p_character;
  if not found or c.deleted_at is not null or not c.claimable then
    raise exception 'Diese Rolle ist nicht zu vergeben.';
  end if;
  if c.owner_id = auth.uid() then
    raise exception 'Das ist schon dein Charakter.';
  end if;
  if not public.is_world_member(c.world_id) then
    raise exception 'Du musst Mitglied der Welt sein.';
  end if;
  if (select count(*) from public.character_claims x where x.world_id = c.world_id and x.user_id = auth.uid() and x.kind = 'request' and x.status = 'pending') >= 3 then
    raise exception 'Du hast schon drei offene Anfragen. Warte auf eine Antwort oder ziehe eine zurück.';
  end if;
  insert into public.character_claims (world_id, character_id, user_id, kind, message, created_by)
  values (c.world_id, c.id, auth.uid(), 'request', left(coalesce(p_message, ''), 500), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'world_id', c.world_id, 'character_name', c.name, 'owner_id', c.owner_id, 'is_npc', c.is_npc);
exception when unique_violation then
  raise exception 'Du hast diese Rolle schon angefragt.';
end;
$$;

-- Anbieten: Admins (NPCs und Hauptcharaktere) und die Besitzer:in des Charakters
create or replace function public.offer_character(p_character uuid, p_user uuid, p_message text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select id, world_id, name, owner_id, is_npc, deleted_at into c from public.characters where id = p_character;
  if not found or c.deleted_at is not null then
    raise exception 'Diesen Charakter gibt es nicht.';
  end if;
  if not (c.owner_id = auth.uid() or (c.is_npc and public.is_world_admin(c.world_id))) then
    raise exception 'Das dürfen nur die Besitzer:in des Charakters und bei NPCs die Admins der Welt.' using errcode = '42501';
  end if;
  if p_user = c.owner_id then
    raise exception 'Der Charakter gehört dieser Person schon.';
  end if;
  if not exists (select 1 from public.world_members wm where wm.world_id = c.world_id and wm.user_id = p_user) then
    raise exception 'Die Person ist kein Mitglied dieser Welt.';
  end if;
  if exists (select 1 from public.character_claims x where x.character_id = c.id and x.kind = 'offer' and x.status = 'pending') then
    raise exception 'Diese Rolle ist schon jemandem angeboten. Ziehe das Angebot zurück, um sie jemand anderem anzubieten.';
  end if;
  insert into public.character_claims (world_id, character_id, user_id, kind, message, created_by)
  values (c.world_id, c.id, p_user, 'offer', left(coalesce(p_message, ''), 500), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'world_id', c.world_id, 'character_name', c.name, 'user_id', p_user);
exception when unique_violation then
  raise exception 'Dieser Person ist die Rolle schon angeboten.';
end;
$$;

-- Entscheiden: Anfragen die Admins oder die Besitzer:in, Angebote die angebotene Person
create or replace function public.decide_character_claim(p_claim uuid, p_approve boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  k record;
  c record;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select * into k from public.character_claims where id = p_claim for update;
  if not found or k.status <> 'pending' then
    raise exception 'Diese Anfrage ist schon erledigt.';
  end if;
  select id, name, owner_id, is_npc, claimable, deleted_at into c from public.characters where id = k.character_id;
  if k.kind = 'request' then
    if not (public.is_world_admin(k.world_id) and c.is_npc) and c.owner_id is distinct from auth.uid() then
      raise exception 'Das dürfen nur die Besitzer:in des Charakters und bei NPCs die Admins der Welt.' using errcode = '42501';
    end if;
  else
    if k.user_id <> auth.uid() then
      raise exception 'Dieses Angebot gilt einer anderen Person.' using errcode = '42501';
    end if;
  end if;
  if p_approve then
    if not found or c.deleted_at is not null then
      raise exception 'Diese Rolle gibt es nicht mehr.';
    end if;
    if k.kind = 'request' and not (c.is_npc or c.claimable) then
      raise exception 'Diese Rolle ist nicht mehr frei.';
    end if;
    if k.kind = 'offer' and not c.is_npc and c.owner_id is distinct from k.created_by then
      raise exception 'Dieses Angebot ist nicht mehr gültig.';
    end if;
  end if;
  update public.character_claims
     set status = case when p_approve then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now()
   where id = k.id;
  if p_approve then
    perform public._transfer_character(k.character_id, k.user_id, auth.uid());
  end if;
  return jsonb_build_object(
    'kind', k.kind, 'approved', p_approve, 'world_id', k.world_id, 'character_id', k.character_id,
    'character_name', c.name, 'user_id', k.user_id, 'created_by', k.created_by
  );
end;
$$;

-- Zurückziehen: die anfragende Person ihre Anfrage; Angebote die Person, die sie gemacht hat, die Besitzer:in oder die Admins
create or replace function public.withdraw_character_claim(p_claim uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  k record;
  v_owner uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select * into k from public.character_claims where id = p_claim for update;
  if not found or k.status <> 'pending' then
    raise exception 'Das ist schon erledigt.';
  end if;
  select owner_id into v_owner from public.characters where id = k.character_id;
  if not (
    (k.kind = 'request' and k.user_id = auth.uid())
    or (k.kind = 'offer' and (k.created_by = auth.uid() or v_owner = auth.uid() or public.is_world_admin(k.world_id)))
  ) then
    raise exception 'Das darfst du nicht.' using errcode = '42501';
  end if;
  update public.character_claims set status = 'withdrawn', decided_by = auth.uid(), decided_at = now() where id = k.id;
end;
$$;

-- Beitrittsantrag mit gewünschter Rolle: auch Hauptcharaktere; wer entscheidet, bleibt der Admin (er kann sie nur bei NPCs sofort geben)
create or replace function public.resolve_requested_role(p_request uuid, p_give boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  c record;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select * into r from public.world_join_requests where id = p_request;
  if not found or r.status <> 'approved' or r.character_id is null then
    return null;
  end if;
  if not public.is_world_admin(r.world_id) then
    raise exception 'Das dürfen nur Admins der Welt.' using errcode = '42501';
  end if;
  select id, name, owner_id, is_npc, claimable, deleted_at into c from public.characters where id = r.character_id and world_id = r.world_id;
  if not found or c.deleted_at is not null or not c.claimable then
    return null;
  end if;
  if p_give and c.is_npc then
    perform public._transfer_character(c.id, r.user_id, auth.uid());
  else
    -- Hauptcharaktere gibt nur ihre Besitzer:in her: die Anfrage wird für sie vorgemerkt
    insert into public.character_claims (world_id, character_id, user_id, kind, message, created_by)
    values (r.world_id, c.id, r.user_id, 'request', left(coalesce(r.message, ''), 500), r.user_id)
    on conflict do nothing;
  end if;
  return jsonb_build_object('character_id', c.id, 'character_name', c.name, 'user_id', r.user_id, 'world_id', r.world_id, 'given', p_give and c.is_npc);
end;
$$;

-- ---------------------------------------------------------------------------
-- Charaktere prüfen (migration_character_review.sql)
-- ---------------------------------------------------------------------------
-- Charaktere prüfen: Auf Wunsch der Welt landen neue Charaktere normaler Mitglieder zuerst „zur Prüfung“. Admins genehmigen oder lehnen
-- ab (mit Hinweis) und können zu jedem Feld eine Änderung vorschlagen, die die Besitzer:in übernimmt oder ablehnt.

alter table public.worlds add column if not exists review_characters boolean not null default false;

alter table public.characters add column if not exists review_status text not null default 'approved';
alter table public.characters add column if not exists review_note text;
alter table public.characters add column if not exists reviewed_by uuid references public.profiles (id) on delete set null;
alter table public.characters add column if not exists reviewed_at timestamptz;
do $$ begin
  alter table public.characters add constraint characters_review_status_check check (review_status in ('pending', 'approved', 'rejected'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.characters add constraint characters_review_note_len check (review_note is null or char_length(review_note) <= 500);
exception when duplicate_object then null; end $$;
create index if not exists characters_review_idx on public.characters (world_id) where review_status <> 'approved';

-- Neue Charaktere normaler Mitglieder starten „zur Prüfung“, wenn die Welt das verlangt (Admins und NPCs nicht)
create or replace function public.characters_review_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_npc or auth.uid() is null or public.is_world_admin(new.world_id) then
    new.review_status := 'approved';
  elsif exists (select 1 from public.worlds w where w.id = new.world_id and w.review_characters) then
    new.review_status := 'pending';
  else
    new.review_status := 'approved';
  end if;
  new.review_note := null;
  new.reviewed_by := null;
  new.reviewed_at := null;
  return new;
end $$;
revoke all on function public.characters_review_insert() from public, anon;
grant execute on function public.characters_review_insert() to authenticated;
drop trigger if exists characters_review_insert_trg on public.characters;
create trigger characters_review_insert_trg before insert on public.characters
  for each row execute function public.characters_review_insert();

-- Den Stand ändern nur Admins; die Besitzer:in darf einen abgelehnten Charakter erneut einreichen (→ „zur Prüfung“)
create or replace function public.characters_review_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.review_status is not distinct from old.review_status
     and new.review_note is not distinct from old.review_note
     and new.reviewed_by is not distinct from old.reviewed_by
     and new.reviewed_at is not distinct from old.reviewed_at then
    return new;
  end if;
  if public.is_world_admin(old.world_id) then
    if new.review_status is distinct from old.review_status then
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
    end if;
    return new;
  end if;
  if old.owner_id = auth.uid() and old.review_status = 'rejected' and new.review_status = 'pending'
     and new.review_note is not distinct from old.review_note
     and new.reviewed_by is not distinct from old.reviewed_by
     and new.reviewed_at is not distinct from old.reviewed_at then
    return new;
  end if;
  raise exception 'Den Prüfstand eines Charakters ändern nur Admins der Welt.';
end $$;
revoke all on function public.characters_review_guard() from public, anon;
grant execute on function public.characters_review_guard() to authenticated;
drop trigger if exists characters_review_guard_trg on public.characters;
create trigger characters_review_guard_trg before update on public.characters
  for each row execute function public.characters_review_guard();

-- Admin entscheidet über einen Charakter (Besitzer:innen anderer Charaktere können sie sonst nicht ändern)
create or replace function public.review_character(p_character uuid, p_status text, p_note text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  if p_status not in ('approved', 'rejected', 'pending') then
    raise exception 'Unbekannter Stand.';
  end if;
  select id, name, world_id, owner_id, is_npc into c from public.characters where id = p_character and deleted_at is null;
  if not found then
    raise exception 'Charakter nicht gefunden.';
  end if;
  if not public.is_world_admin(c.world_id) then
    raise exception 'Das dürfen nur Admins der Welt.';
  end if;
  update public.characters
     set review_status = p_status,
         review_note = nullif(left(trim(coalesce(p_note, '')), 500), '')
   where id = p_character;
  return jsonb_build_object('character_id', c.id, 'character_name', c.name, 'world_id', c.world_id, 'owner_id', c.owner_id);
end $$;
revoke all on function public.review_character(uuid, text, text) from public, anon;
grant execute on function public.review_character(uuid, text, text) to authenticated;

-- Änderungsvorschläge: Admins schlagen zu einem Feld einen neuen Wert vor, die Besitzer:in übernimmt oder lehnt ab
create table if not exists public.character_change_proposals (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  proposed_by uuid references public.profiles (id) on delete set null,
  field_key text not null check (char_length(field_key) between 1 and 120),
  field_label text not null check (char_length(field_label) between 1 and 160),
  old_value text not null default '' check (char_length(old_value) <= 30000),
  new_value text not null default '' check (char_length(new_value) <= 30000),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'withdrawn')),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists character_change_proposals_char_idx on public.character_change_proposals (character_id, status);
create index if not exists character_change_proposals_world_idx on public.character_change_proposals (world_id, status);

alter table public.character_change_proposals enable row level security;
drop policy if exists character_change_proposals_select on public.character_change_proposals;
create policy character_change_proposals_select on public.character_change_proposals
  for select to authenticated using (
    public.is_world_admin(world_id)
    or exists (select 1 from public.characters c where c.id = character_change_proposals.character_id and c.owner_id = (select auth.uid()))
  );
-- Schreiben nur über die Funktionen unten

create or replace function public.propose_character_change(p_character uuid, p_key text, p_label text, p_old text, p_new text, p_note text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare c record; new_id uuid;
begin
  select id, name, world_id, owner_id into c from public.characters where id = p_character and deleted_at is null;
  if not found then
    raise exception 'Charakter nicht gefunden.';
  end if;
  if not public.is_world_admin(c.world_id) then
    raise exception 'Änderungen vorschlagen dürfen nur Admins der Welt.';
  end if;
  update public.character_change_proposals set status = 'withdrawn', decided_at = now()
   where character_id = p_character and field_key = p_key and status = 'open';
  insert into public.character_change_proposals (world_id, character_id, proposed_by, field_key, field_label, old_value, new_value, note)
  values (c.world_id, c.id, auth.uid(), p_key, left(p_label, 160), left(coalesce(p_old, ''), 30000), left(coalesce(p_new, ''), 30000), left(trim(coalesce(p_note, '')), 500))
  returning id into new_id;
  return jsonb_build_object('id', new_id, 'character_id', c.id, 'character_name', c.name, 'world_id', c.world_id, 'owner_id', c.owner_id);
end $$;
revoke all on function public.propose_character_change(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.propose_character_change(uuid, text, text, text, text, text) to authenticated;

-- Besitzer:in entscheidet (nimmt an oder lehnt ab), Admins ziehen zurück
create or replace function public.decide_character_change(p_proposal uuid, p_status text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare p record; c record;
begin
  if p_status not in ('accepted', 'declined', 'withdrawn') then
    raise exception 'Unbekannter Stand.';
  end if;
  select * into p from public.character_change_proposals where id = p_proposal;
  if not found or p.status <> 'open' then
    raise exception 'Dieser Vorschlag ist nicht mehr offen.';
  end if;
  select id, name, owner_id, world_id into c from public.characters where id = p.character_id;
  if p_status = 'withdrawn' then
    if not public.is_world_admin(p.world_id) then
      raise exception 'Zurückziehen dürfen nur Admins der Welt.';
    end if;
  elsif c.owner_id is distinct from auth.uid() then
    raise exception 'Darüber entscheidet die Besitzer:in des Charakters.';
  end if;
  update public.character_change_proposals set status = p_status, decided_at = now() where id = p_proposal;
  return jsonb_build_object('id', p.id, 'field_label', p.field_label, 'proposed_by', p.proposed_by, 'character_id', c.id, 'character_name', c.name, 'world_id', p.world_id, 'owner_id', c.owner_id);
end $$;
revoke all on function public.decide_character_change(uuid, text) from public, anon;
grant execute on function public.decide_character_change(uuid, text) to authenticated;


-- ---------------------------------------------------------------------------
-- Aufenthalt und Verfügbarkeit (migration_character_availability.sql)
-- ---------------------------------------------------------------------------
-- Aufenthalt und Verfügbarkeit eines Charakters: frei oder beschäftigt (z. B. in einer Szene) und wo er sich gerade befindet.
-- Die Besitzer:in setzt beides selbst (bestehende Update-Policies der Charaktere); alle in der Welt sehen es.
alter table public.characters add column if not exists availability text;
alter table public.characters add column if not exists location text;
do $$ begin
  alter table public.characters add constraint characters_availability_check check (availability is null or availability in ('free', 'busy'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.characters add constraint characters_location_len check (location is null or char_length(location) <= 60);
exception when duplicate_object then null; end $$;


-- ---------------------------------------------------------------------------
-- Registrierung nur mit Einladungscode (migration_signup_codes.sql)
-- ---------------------------------------------------------------------------
-- Registrierung nur mit Einladungscode: Die Betreiberin (App-Admin) erzeugt Codes, ohne gültigen Code legt die Datenbank kein neues Konto an.
-- Die Sperre sitzt im Trigger auf auth.users (greift nur für Anmeldungen über den Auth-Dienst), also auch bei direkten Aufrufen mit dem öffentlichen Schlüssel.
create table if not exists public.signup_codes (
  code text primary key check (code ~ '^[A-Z0-9]{8,32}$'),
  label text not null default '' check (char_length(label) <= 60),
  max_uses integer not null default 1 check (max_uses between 1 and 1000),
  uses integer not null default 0 check (uses >= 0),
  active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.signup_codes enable row level security;
revoke all on table public.signup_codes from anon, authenticated;
grant select on table public.signup_codes to authenticated;
do $$ begin
  create policy signup_codes_select_admin on public.signup_codes for select to authenticated using (public.is_app_admin());
exception when duplicate_object then null; end $$;

create or replace function public.normalize_signup_code(p_code text) returns text
language sql immutable as $$ select upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); $$;

-- Gültig und noch nicht aufgebraucht? (verbraucht nichts; auch vor der Anmeldung nutzbar, für eine klare Fehlermeldung)
create or replace function public.signup_code_valid(p_code text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.signup_codes c where c.code = public.normalize_signup_code(p_code) and c.active and c.uses < c.max_uses);
$$;
revoke all on function public.signup_code_valid(text) from public;
grant execute on function public.signup_code_valid(text) to anon, authenticated;

create or replace function public.create_signup_code(p_label text, p_max_uses integer) returns text
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if not public.is_app_admin() then
    raise exception 'Das darf nur die Betreiberin.';
  end if;
  v := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.signup_codes (code, label, max_uses, created_by)
  values (v, left(trim(coalesce(p_label, '')), 60), greatest(1, least(coalesce(p_max_uses, 1), 1000)), auth.uid());
  return v;
end $$;
revoke all on function public.create_signup_code(text, integer) from public, anon;
grant execute on function public.create_signup_code(text, integer) to authenticated;

create or replace function public.set_signup_code_active(p_code text, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_app_admin() then
    raise exception 'Das darf nur die Betreiberin.';
  end if;
  update public.signup_codes set active = p_active where code = p_code;
end $$;
revoke all on function public.set_signup_code_active(text, boolean) from public, anon;
grant execute on function public.set_signup_code_active(text, boolean) to authenticated;

-- Sperre: Neue Konten, die der Auth-Dienst anlegt, brauchen einen gültigen Code (wird dabei verbraucht und nicht im Profil-Datensatz gespeichert).
-- Konten, die per SQL angelegt werden (z. B. das Wortwinkel-Konto), sind nicht betroffen.
create or replace function public.enforce_signup_code() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if session_user <> 'supabase_auth_admin' then
    return new;
  end if;
  v := public.normalize_signup_code(new.raw_user_meta_data ->> 'signup_code');
  update public.signup_codes set uses = uses + 1 where code = v and active and uses < max_uses;
  if not found then
    raise exception 'Einladungscode ungültig oder aufgebraucht';
  end if;
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'signup_code';
  return new;
end $$;
revoke all on function public.enforce_signup_code() from public, anon, authenticated;

-- Der Trigger wird zuletzt eingeschaltet (erst wenn die Anmeldeseite den Code abfragt):
-- create trigger enforce_signup_code_trg before insert on auth.users for each row execute function public.enforce_signup_code();


notify pgrst, 'reload schema';

-- ===== migration_character_vacant.sql =====
-- „Frei“ ist kein NPC: Ein Charakter kann ohne Spieler:in angelegt werden (vacant), um ihn später anzubieten.
-- Er bleibt ein normaler Charakter (is_npc = false), gehört bis zur Übergabe der Person, die ihn angelegt hat, und
-- zählt nicht zu deren spielbaren Charakteren.
alter table public.characters add column if not exists vacant boolean not null default false;
create index if not exists characters_vacant_idx on public.characters (world_id) where vacant;

-- Admins dürfen NPCs und freie Charaktere bearbeiten und pflegen
alter policy "characters_update_world_owner_npc" on public.characters
  using ((is_npc or vacant) and public.is_world_admin(world_id)) with check ((is_npc or vacant) and public.is_world_admin(world_id));
alter policy "characters_delete_world_owner_npc" on public.characters
  using ((is_npc or vacant) and public.is_world_admin(world_id));
alter policy "character_sheets_insert_world_owner_npc" on public.character_sheets
  with check (exists (select 1 from public.characters c where c.id = character_sheets.character_id and (c.is_npc or c.vacant) and public.is_world_admin(c.world_id)));
alter policy "character_sheets_update_world_owner_npc" on public.character_sheets
  using (exists (select 1 from public.characters c where c.id = character_sheets.character_id and (c.is_npc or c.vacant) and public.is_world_admin(c.world_id)))
  with check (exists (select 1 from public.characters c where c.id = character_sheets.character_id and (c.is_npc or c.vacant) and public.is_world_admin(c.world_id)));
alter policy "character_sheets_delete_world_owner_npc" on public.character_sheets
  using (exists (select 1 from public.characters c where c.id = character_sheets.character_id and (c.is_npc or c.vacant) and public.is_world_admin(c.world_id)));
alter policy "character_sheet_secrets_select_world_owner_npc" on public.character_sheet_secrets
  using (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and (c.is_npc or c.vacant) and public.is_world_admin(c.world_id)));
alter policy "character_sheet_secrets_insert_world_owner_npc" on public.character_sheet_secrets
  with check (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and (c.is_npc or c.vacant) and public.is_world_admin(c.world_id)));
alter policy "character_sheet_secrets_update_world_owner_npc" on public.character_sheet_secrets
  using (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and (c.is_npc or c.vacant) and public.is_world_admin(c.world_id)))
  with check (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and (c.is_npc or c.vacant) and public.is_world_admin(c.world_id)));
alter policy "character_sheet_secrets_delete_world_owner_npc" on public.character_sheet_secrets
  using (exists (select 1 from public.characters c where c.id = character_sheet_secrets.character_id and (c.is_npc or c.vacant) and public.is_world_admin(c.world_id)));
alter policy "character_sheet_log_insert_world_owner_npc" on public.character_sheet_log
  with check (actor_id = auth.uid() and exists (select 1 from public.characters c where c.id = character_sheet_log.character_id and (c.is_npc or c.vacant) and public.is_world_admin(c.world_id)));

-- Übergabe: kein freier Charakter mehr
create or replace function public._transfer_character(p_char uuid, p_to uuid, p_by uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
begin
  select id, world_id, owner_id, deleted_at into c from public.characters where id = p_char for update;
  if not found or c.deleted_at is not null then
    raise exception 'Diesen Charakter gibt es nicht mehr.';
  end if;
  if not exists (select 1 from public.world_members wm where wm.world_id = c.world_id and wm.user_id = p_to) then
    raise exception 'Die Person ist kein Mitglied dieser Welt.';
  end if;
  perform set_config('app.character_transfer', '1', true);
  update public.characters set owner_id = p_to, is_npc = false, claimable = false, vacant = false where id = p_char;
  perform set_config('app.character_transfer', '', true);
  update public.character_claims
     set status = 'declined', decided_by = p_by, decided_at = now()
   where character_id = p_char and status = 'pending';
  insert into public.character_transfers (world_id, character_id, from_user, to_user, by_user)
  values (c.world_id, p_char, c.owner_id, p_to, p_by);
end;
$$;
revoke all on function public._transfer_character(uuid, uuid, uuid) from public, anon, authenticated;

-- Anfrage: Rückgabe zeigt, ob Admins oder die Besitzer:in entscheiden (NPC oder frei = Admins)
create or replace function public.request_character(p_character uuid, p_message text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select id, world_id, name, owner_id, is_npc, vacant, claimable, deleted_at into c from public.characters where id = p_character;
  if not found or c.deleted_at is not null or not c.claimable then
    raise exception 'Diese Rolle ist nicht zu vergeben.';
  end if;
  if c.owner_id = auth.uid() and not c.vacant then
    raise exception 'Das ist schon dein Charakter.';
  end if;
  if not public.is_world_member(c.world_id) then
    raise exception 'Du musst Mitglied der Welt sein.';
  end if;
  if (select count(*) from public.character_claims x where x.world_id = c.world_id and x.user_id = auth.uid() and x.kind = 'request' and x.status = 'pending') >= 3 then
    raise exception 'Du hast schon drei offene Anfragen. Warte auf eine Antwort oder ziehe eine zurück.';
  end if;
  insert into public.character_claims (world_id, character_id, user_id, kind, message, created_by)
  values (c.world_id, c.id, auth.uid(), 'request', left(coalesce(p_message, ''), 500), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'world_id', c.world_id, 'character_name', c.name, 'owner_id', c.owner_id, 'is_npc', c.is_npc or c.vacant);
exception when unique_violation then
  raise exception 'Du hast diese Rolle schon angefragt.';
end;
$$;

create or replace function public.offer_character(p_character uuid, p_user uuid, p_message text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select id, world_id, name, owner_id, is_npc, vacant, deleted_at into c from public.characters where id = p_character;
  if not found or c.deleted_at is not null then
    raise exception 'Diesen Charakter gibt es nicht.';
  end if;
  if not (c.owner_id = auth.uid() or ((c.is_npc or c.vacant) and public.is_world_admin(c.world_id))) then
    raise exception 'Das dürfen nur die Besitzer:in des Charakters und bei NPCs und freien Charakteren die Admins der Welt.' using errcode = '42501';
  end if;
  if p_user = c.owner_id and not c.vacant then
    raise exception 'Der Charakter gehört dieser Person schon.';
  end if;
  if not exists (select 1 from public.world_members wm where wm.world_id = c.world_id and wm.user_id = p_user) then
    raise exception 'Die Person ist kein Mitglied dieser Welt.';
  end if;
  if exists (select 1 from public.character_claims x where x.character_id = c.id and x.kind = 'offer' and x.status = 'pending') then
    raise exception 'Diese Rolle ist schon jemandem angeboten. Ziehe das Angebot zurück, um sie jemand anderem anzubieten.';
  end if;
  insert into public.character_claims (world_id, character_id, user_id, kind, message, created_by)
  values (c.world_id, c.id, p_user, 'offer', left(coalesce(p_message, ''), 500), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'world_id', c.world_id, 'character_name', c.name, 'user_id', p_user);
exception when unique_violation then
  raise exception 'Dieser Person ist die Rolle schon angeboten.';
end;
$$;

create or replace function public.decide_character_claim(p_claim uuid, p_approve boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  k record;
  c record;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select * into k from public.character_claims where id = p_claim for update;
  if not found or k.status <> 'pending' then
    raise exception 'Diese Anfrage ist schon erledigt.';
  end if;
  select id, name, owner_id, is_npc, vacant, claimable, deleted_at into c from public.characters where id = k.character_id;
  if k.kind = 'request' then
    if not (public.is_world_admin(k.world_id) and (c.is_npc or c.vacant)) and c.owner_id is distinct from auth.uid() then
      raise exception 'Das dürfen nur die Besitzer:in des Charakters und bei NPCs und freien Charakteren die Admins der Welt.' using errcode = '42501';
    end if;
  else
    if k.user_id <> auth.uid() then
      raise exception 'Dieses Angebot gilt einer anderen Person.' using errcode = '42501';
    end if;
  end if;
  if p_approve then
    if not found or c.deleted_at is not null then
      raise exception 'Diese Rolle gibt es nicht mehr.';
    end if;
    if k.kind = 'request' and not (c.is_npc or c.vacant or c.claimable) then
      raise exception 'Diese Rolle ist nicht mehr frei.';
    end if;
    if k.kind = 'offer' and not (c.is_npc or c.vacant) and c.owner_id is distinct from k.created_by then
      raise exception 'Dieses Angebot ist nicht mehr gültig.';
    end if;
  end if;
  update public.character_claims
     set status = case when p_approve then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now()
   where id = k.id;
  if p_approve then
    perform public._transfer_character(k.character_id, k.user_id, auth.uid());
  end if;
  return jsonb_build_object(
    'kind', k.kind, 'approved', p_approve, 'world_id', k.world_id, 'character_id', k.character_id,
    'character_name', c.name, 'user_id', k.user_id, 'created_by', k.created_by
  );
end;
$$;

-- Zurückgeben: wird ein freier Charakter der Welt-Besitzerin (kein NPC)
create or replace function public.release_character(p_character uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  w record;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.'; end if;
  select id, world_id, name, owner_id, deleted_at into c from public.characters where id = p_character for update;
  if not found or c.deleted_at is not null then raise exception 'Diesen Charakter gibt es nicht.'; end if;
  if c.owner_id <> auth.uid() then raise exception 'Das ist nicht dein Charakter.' using errcode = '42501'; end if;
  select created_by into w from public.worlds where id = c.world_id;
  if w.created_by = auth.uid() then
    raise exception 'Als Besitzer:in der Welt gibst du den Charakter über „Zur Vergabe freigeben“ frei.';
  end if;
  perform set_config('app.character_transfer', '1', true);
  update public.characters set owner_id = w.created_by, is_npc = false, vacant = true, claimable = true where id = p_character;
  perform set_config('app.character_transfer', '', true);
  insert into public.character_transfers (world_id, character_id, from_user, to_user, by_user)
  values (c.world_id, p_character, auth.uid(), w.created_by, auth.uid());
  return jsonb_build_object('world_id', c.world_id, 'character_name', c.name);
end;
$$;

-- Übersicht: freie Charaktere zählen nicht als Spieler-Charaktere der Mitglieder
create or replace function public.world_overview(p_world uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v jsonb;
begin
  if not (public.is_world_admin(p_world) or public.is_app_admin()) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;

  with
  w as (select * from public.worlds where id = p_world),
  chars as (
    select c.id, c.owner_id, c.name, c.avatar_url, c.choices, coalesce(c.is_npc, false) as is_npc, coalesce(c.vacant, false) as vacant
    from public.characters c where c.world_id = p_world and c.deleted_at is null
  ),
  writes as (
    select c.owner_id, c.id as character_id, x.created_at, 'post' as kind
      from chars c join public.posts x on x.character_id = c.id
    union all
    select c.owner_id, c.id, e.created_at, 'entry'
      from chars c join public.story_entries e on e.character_id = c.id
    union all
    select c.owner_id, c.id, m.created_at, 'message'
      from chars c join public.messages m on m.character_id = c.id
  ),
  mem as (
    select wm.user_id, wm.joined_at,
           case when wm.user_id = (select created_by from w) then 'owner' else wm.role end as role,
           p.username, p.nickname
    from public.world_members wm join public.profiles p on p.id = wm.user_id
    where wm.world_id = p_world
  )
  select jsonb_build_object(
    'members', jsonb_build_object(
      'total', (select count(*) from mem),
      'admins', (select count(*) from mem where role in ('owner', 'admin')),
      'new_7d', (select count(*) from mem where joined_at > now() - interval '7 days'),
      'new_30d', (select count(*) from mem where joined_at > now() - interval '30 days'),
      'pending_requests', (select count(*) from public.world_join_requests r where r.world_id = p_world and r.status = 'pending'),
      'list', (
        select coalesce(jsonb_agg(row_to_json(t) order by t.joined_at), '[]'::jsonb) from (
          select m.user_id, m.username, m.nickname, m.role, m.joined_at,
                 (select count(*) from chars c where c.owner_id = m.user_id and not c.is_npc and not c.vacant) as characters,
                 (select count(*) from chars c where c.owner_id = m.user_id and c.is_npc) as npcs,
                 (select c.id from chars c where c.owner_id = m.user_id and not c.is_npc and not c.vacant order by c.name limit 1) as character_id,
                 (select c.avatar_url from chars c where c.owner_id = m.user_id and not c.is_npc and not c.vacant order by c.name limit 1) as avatar_url,
                 (select max(x.created_at) from writes x where x.owner_id = m.user_id) as last_written_at
          from mem m
        ) t
      )
    ),
    'characters', jsonb_build_object(
      'total', (select count(*) from chars where not is_npc and not vacant),
      'vacant', (select count(*) from chars where vacant),
      'npcs', (select count(*) from chars where is_npc),
      'lists', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', l.id, 'label', l.label, 'is_species', l.is_species, 'mode', l.mode,
          'options', (
            select coalesce(jsonb_agg(jsonb_build_object(
              'label', o.label, 'max_count', o.max_count,
              'used', (select count(*) from chars c where c.choices ->> l.id::text = o.label)
            ) order by o.sort_order, o.label), '[]'::jsonb)
            from public.world_choice_options o where o.list_id = l.id
          )
        ) order by l.is_species desc, l.sort_order, l.label), '[]'::jsonb)
        from public.world_choice_lists l where l.world_id = p_world
      )
    ),
    'activity', jsonb_build_object(
      'posts_7d', (select count(*) from writes where kind = 'post' and created_at > now() - interval '7 days'),
      'scene_entries_7d', (select count(*) from writes where kind = 'entry' and created_at > now() - interval '7 days'),
      'messages_7d', (select count(*) from writes where kind = 'message' and created_at > now() - interval '7 days'),
      'scenes_active', (select count(*) from public.story_posts s where s.world_id = p_world and not s.archived),
      'scenes_archived', (select count(*) from public.story_posts s where s.world_id = p_world and s.archived),
      'top_writers', (
        select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from (
          select c.name, count(*) as n
          from writes x join chars c on c.id = x.character_id
          where x.created_at > now() - interval '7 days' and not c.is_npc
          group by c.id, c.name order by count(*) desc, c.name limit 5
        ) t
      )
    ),
    'content', jsonb_build_object(
      'wiki_pages', (select count(*) from public.wiki_pages p where p.world_id = p_world),
      'arcs', (select count(*) from public.story_arcs a where a.world_id = p_world),
      'relationships', (select count(*) from public.character_relationships r where r.world_id = p_world),
      'secret_entries', (
        select coalesce(sum(
          coalesce(jsonb_array_length(case when jsonb_typeof(s.data -> 'personalFields') = 'array' then s.data -> 'personalFields' end), 0)
          + coalesce(jsonb_array_length(case when jsonb_typeof(s.data -> 'family') = 'array' then s.data -> 'family' end), 0)
          + coalesce(jsonb_array_length(case when jsonb_typeof(s.data -> 'notesBlocks') = 'array' then s.data -> 'notesBlocks' end), 0)
        ), 0)
        from public.character_sheet_secrets s join chars c on c.id = s.character_id
      ) + (select count(*) from public.character_relationships r where r.world_id = p_world and r.is_secret)
    )
  ) into v;

  return v;
end;
$$;

revoke all on function public.world_overview(uuid) from public, anon;
grant execute on function public.world_overview(uuid) to authenticated;

-- Besetzung (Rollenliste einer Welt)
-- Besetzung: Liste der Rollen einer Welt (zum Beispiel Figuren einer Serie), mit Anfragen, Reservierung und Verknüpfung zu Charakteren.

alter table public.worlds add column if not exists cast_enabled boolean not null default false;

create table if not exists public.world_roles (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  age_text text check (age_text is null or char_length(age_text) <= 60),
  species_text text check (species_text is null or char_length(species_text) <= 120),
  source text check (source is null or char_length(source) <= 60),
  description text check (description is null or char_length(description) <= 2000),
  deceased boolean not null default false,
  -- open = kann besetzt werden, npc = wird nicht besetzt
  state text not null default 'open' check (state in ('open', 'npc')),
  -- Reservierung (mit Frist) oder Zusage (ohne Frist): für ein Mitglied oder einen frei eingetragenen Namen
  holder_user uuid references public.profiles (id) on delete set null,
  holder_label text check (holder_label is null or char_length(holder_label) <= 80),
  holder_kind text check (holder_kind in ('reserved', 'approved')),
  holder_until timestamptz,
  character_id uuid references public.characters (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists world_roles_world_idx on public.world_roles (world_id);
create index if not exists world_roles_character_idx on public.world_roles (character_id) where character_id is not null;

create table if not exists public.world_role_requests (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.world_roles (id) on delete cascade,
  world_id uuid not null references public.worlds (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  message text check (message is null or char_length(message) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists world_role_requests_one_pending on public.world_role_requests (role_id, user_id) where status = 'pending';
create index if not exists world_role_requests_world_idx on public.world_role_requests (world_id, status);

alter table public.world_roles enable row level security;
alter table public.world_role_requests enable row level security;

-- Mitglieder lesen die Besetzung; schreiben dürfen Besitzer:in und Admins der Welt
drop policy if exists world_roles_select on public.world_roles;
create policy world_roles_select on public.world_roles
  for select to authenticated using (public.is_world_member(world_id) or public.is_app_admin());

drop policy if exists world_roles_admin_write on public.world_roles;
create policy world_roles_admin_write on public.world_roles
  for all to authenticated
  using (public.is_world_admin(world_id))
  with check (public.is_world_admin(world_id));

-- Anfragen sieht, wer sie gestellt hat, und die Admins; geändert wird nur über die Funktionen unten
drop policy if exists world_role_requests_select on public.world_role_requests;
create policy world_role_requests_select on public.world_role_requests
  for select to authenticated using (user_id = (select auth.uid()) or public.is_world_admin(world_id));

-- Ist die Rolle gerade vergeben, reserviert oder gesperrt?
create or replace function public._role_is_available(r public.world_roles)
returns boolean
language sql
stable
as $$
  select r.state = 'open'
     and (r.character_id is null or exists (select 1 from public.characters c where c.id = r.character_id and (c.deleted_at is not null or c.vacant)))
     and (r.holder_kind is null or (r.holder_kind = 'reserved' and r.holder_until is not null and r.holder_until <= now()));
$$;

-- Mitglied fragt eine Rolle an
create or replace function public.request_role(p_role uuid, p_message text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.world_roles;
  w public.worlds;
begin
  select * into r from public.world_roles where id = p_role;
  if not found then raise exception 'Diese Rolle gibt es nicht mehr.'; end if;
  select * into w from public.worlds where id = r.world_id;
  if not coalesce(w.cast_enabled, false) then raise exception 'Die Besetzung ist in dieser Welt nicht eingeschaltet.'; end if;
  if auth.uid() is null or not public.is_world_member(r.world_id) then raise exception 'Nur Mitglieder der Welt können Rollen anfragen.'; end if;
  if not public._role_is_available(r) then raise exception 'Diese Rolle ist gerade nicht frei.'; end if;
  insert into public.world_role_requests (role_id, world_id, user_id, message)
  values (r.id, r.world_id, auth.uid(), nullif(left(trim(coalesce(p_message, '')), 500), ''));
  return jsonb_build_object('world_id', r.world_id, 'role_name', r.name);
exception when unique_violation then
  raise exception 'Du hast diese Rolle schon angefragt.';
end;
$$;

create or replace function public.withdraw_role_request(p_request uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.world_role_requests set status = 'withdrawn', decided_at = now()
  where id = p_request and user_id = auth.uid() and status = 'pending';
$$;

-- Admin: Anfrage zusagen oder ablehnen. Zusage = die Person darf den Charakter zur Rolle anlegen.
create or replace function public.decide_role_request(p_request uuid, p_approve boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  q public.world_role_requests;
  r public.world_roles;
begin
  select * into q from public.world_role_requests where id = p_request for update;
  if not found or q.status <> 'pending' then raise exception 'Diese Anfrage ist schon entschieden.'; end if;
  if auth.uid() is null or not public.is_world_admin(q.world_id) then raise exception 'Das dürfen nur Admins der Welt.'; end if;
  select * into r from public.world_roles where id = q.role_id for update;
  if p_approve then
    if not public._role_is_available(r) and not (r.holder_kind = 'reserved' and r.holder_user = q.user_id) then
      raise exception 'Die Rolle ist inzwischen nicht mehr frei.';
    end if;
    update public.world_roles
       set holder_user = q.user_id, holder_label = null, holder_kind = 'approved', holder_until = null,
           character_id = case when character_id is not null and exists (select 1 from public.characters c where c.id = character_id and (c.deleted_at is not null or c.vacant)) then null else character_id end
     where id = r.id;
    update public.world_role_requests set status = 'approved', decided_by = auth.uid(), decided_at = now() where id = q.id;
    update public.world_role_requests set status = 'declined', decided_by = auth.uid(), decided_at = now()
     where role_id = r.id and status = 'pending' and id <> q.id;
  else
    update public.world_role_requests set status = 'declined', decided_by = auth.uid(), decided_at = now() where id = q.id;
  end if;
  return jsonb_build_object('world_id', q.world_id, 'role_id', r.id, 'role_name', r.name, 'user_id', q.user_id, 'approved', p_approve);
end;
$$;

-- Admin: reservieren (für ein Mitglied oder einen frei eingetragenen Namen, mit Frist) oder Reservierung/Zusage aufheben
create or replace function public.set_role_holder(p_role uuid, p_user uuid, p_label text, p_until timestamptz)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.world_roles;
begin
  select * into r from public.world_roles where id = p_role for update;
  if not found then raise exception 'Diese Rolle gibt es nicht mehr.'; end if;
  if auth.uid() is null or not public.is_world_admin(r.world_id) then raise exception 'Das dürfen nur Admins der Welt.'; end if;
  if p_user is null and coalesce(trim(p_label), '') = '' then
    update public.world_roles set holder_user = null, holder_label = null, holder_kind = null, holder_until = null where id = r.id;
  else
    if p_user is not null and not exists (select 1 from public.world_members wm where wm.world_id = r.world_id and wm.user_id = p_user) then
      raise exception 'Die Person ist kein Mitglied dieser Welt.';
    end if;
    update public.world_roles
       set holder_user = p_user, holder_label = case when p_user is null then left(trim(p_label), 80) else null end,
           holder_kind = 'reserved', holder_until = p_until
     where id = r.id;
  end if;
end;
$$;

-- Charakter mit Rolle verbinden: Admins beliebig, die zugesagte Person nur mit ihrem eigenen Charakter
create or replace function public.link_role_character(p_role uuid, p_character uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.world_roles;
  c public.characters;
  admin boolean;
begin
  select * into r from public.world_roles where id = p_role for update;
  if not found then raise exception 'Diese Rolle gibt es nicht mehr.'; end if;
  admin := auth.uid() is not null and public.is_world_admin(r.world_id);
  if p_character is null then
    if not admin then raise exception 'Das dürfen nur Admins der Welt.'; end if;
    update public.world_roles set character_id = null where id = r.id;
    return;
  end if;
  select * into c from public.characters where id = p_character;
  if not found or c.world_id <> r.world_id or c.deleted_at is not null then raise exception 'Diesen Charakter gibt es in der Welt nicht.'; end if;
  if not admin then
    if not (r.holder_kind = 'approved' and r.holder_user = auth.uid() and c.owner_id = auth.uid()) then
      raise exception 'Du hast für diese Rolle keine Zusage.';
    end if;
  end if;
  update public.world_roles
     set character_id = c.id, holder_user = null, holder_label = null, holder_kind = null, holder_until = null
   where id = r.id;
end;
$$;

-- Wird ein Charakter gelöscht, ist seine Rolle wieder frei
create or replace function public._role_release_on_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    update public.world_roles set character_id = null where character_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists characters_role_release_trg on public.characters;
create trigger characters_role_release_trg after update of deleted_at on public.characters
  for each row execute function public._role_release_on_delete();

revoke all on function public.request_role(uuid, text) from public, anon;
revoke all on function public.withdraw_role_request(uuid) from public, anon;
revoke all on function public.decide_role_request(uuid, boolean) from public, anon;
revoke all on function public.set_role_holder(uuid, uuid, text, timestamptz) from public, anon;
revoke all on function public.link_role_character(uuid, uuid) from public, anon;
grant execute on function public.request_role(uuid, text) to authenticated;
grant execute on function public.withdraw_role_request(uuid) to authenticated;
grant execute on function public.decide_role_request(uuid, boolean) to authenticated;
grant execute on function public.set_role_holder(uuid, uuid, text, timestamptz) to authenticated;
grant execute on function public.link_role_character(uuid, uuid) to authenticated;

-- Vorschau für Besucher:innen: Rollen mit Stand, ohne Spieler:innen-Namen (nur wenn die Welt „Erkunden“ erlaubt und die Besetzung an ist)
create or replace function public.world_preview_cast(p_world uuid)
returns table(id uuid, name text, age_text text, species_text text, source text, description text, deceased boolean, status text)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.name, r.age_text, r.species_text, r.source, r.description, r.deceased,
         case when r.state = 'npc' then 'npc'
              when public._role_is_available(r) and r.holder_kind is null then 'free'
              when public._role_is_available(r) then 'free'
              when r.character_id is not null then 'taken'
              else 'reserved' end
  from public.world_roles r join public.worlds w on w.id = r.world_id
  where r.world_id = p_world and w.preview <> 'none' and w.cast_enabled
  order by r.name
  limit 1000;
$$;
revoke all on function public.world_preview_cast(uuid) from public, anon;
grant execute on function public.world_preview_cast(uuid) to authenticated;

-- Meldungen (Tickets): Mitglieder melden Fehler, Wünsche und Fragen, die Betreiberin (App-Admin) bearbeitet sie.
-- Jede:r sieht nur die eigenen Meldungen; Anlegen und Statuswechsel laufen nur über Funktionen.
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('bug', 'wish', 'question')),
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 4000),
  status text not null default 'open' check (status in ('open', 'working', 'done', 'declined')),
  page_path text check (page_path is null or char_length(page_path) <= 300),
  device text check (device is null or char_length(device) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists tickets_creator_idx on public.tickets (created_by, created_at desc);
create index if not exists tickets_status_idx on public.tickets (status, created_at desc);
alter table public.tickets enable row level security;
revoke all on table public.tickets from anon, authenticated;
grant select on table public.tickets to authenticated;
do $$ begin
  create policy tickets_select on public.tickets for select to authenticated using (created_by = auth.uid() or public.is_app_admin());
exception when duplicate_object then null; end $$;

-- Melden (höchstens 10 pro Stunde je Konto)
create or replace function public.create_ticket(p_kind text, p_title text, p_body text, p_page text, p_device text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null then
    raise exception 'Nicht angemeldet.';
  end if;
  if p_kind not in ('bug', 'wish', 'question') then
    raise exception 'Unbekannte Art.';
  end if;
  if char_length(trim(coalesce(p_title, ''))) = 0 then
    raise exception 'Der Titel fehlt.';
  end if;
  if (select count(*) from public.tickets where created_by = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Zu viele Meldungen. Versuch es später noch einmal.';
  end if;
  insert into public.tickets (created_by, kind, title, body, page_path, device)
  values (auth.uid(), p_kind, left(trim(p_title), 120), left(trim(coalesce(p_body, '')), 4000), nullif(left(trim(coalesce(p_page, '')), 300), ''), nullif(left(trim(coalesce(p_device, '')), 400), ''))
  returning id into v;
  return v;
end $$;
revoke all on function public.create_ticket(text, text, text, text, text) from public, anon;
grant execute on function public.create_ticket(text, text, text, text, text) to authenticated;

-- Status setzen (nur App-Admin); gibt Melder:in und Titel für die Benachrichtigung zurück
create or replace function public.set_ticket_status(p_id uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.tickets;
begin
  if not public.is_app_admin() then
    raise exception 'Das darf nur die Betreiberin.';
  end if;
  if p_status not in ('open', 'working', 'done', 'declined') then
    raise exception 'Unbekannter Status.';
  end if;
  update public.tickets
     set status = p_status, updated_at = now(), closed_at = case when p_status in ('done', 'declined') then now() else null end
   where id = p_id
   returning * into t;
  if not found then
    raise exception 'Diese Meldung gibt es nicht.';
  end if;
  return jsonb_build_object('created_by', t.created_by, 'title', t.title, 'status', t.status);
end $$;
revoke all on function public.set_ticket_status(uuid, text) from public, anon;
grant execute on function public.set_ticket_status(uuid, text) to authenticated;

-- Wer bekommt die Meldung „neue Meldung“? Nur, wenn die aufrufende Person gerade selbst eine angelegt hat (kein Ausforschen der Admins).
create or replace function public.ticket_admin_recipients() returns setof uuid
language sql stable security definer set search_path = public as $$
  select m.user_id
  from public.account_marks m
  where m.kind = 'admin'
    and m.user_id <> auth.uid()
    and exists (select 1 from public.tickets t where t.created_by = auth.uid() and t.created_at > now() - interval '10 minutes');
$$;
revoke all on function public.ticket_admin_recipients() from public, anon;
grant execute on function public.ticket_admin_recipients() to authenticated;


-- Meldungen, Teil 2: Ticketnummern, Screenshots (privater Speicher), Kommentare mit internen Notizen, Ungelesen-Stand und Live-Aktualisierung.
alter table public.tickets add column if not exists number bigint generated always as identity;
create unique index if not exists tickets_number_idx on public.tickets (number);
alter table public.tickets add column if not exists last_actor uuid references public.profiles (id) on delete set null;
alter table public.tickets add column if not exists images text[] not null default '{}';
alter table public.tickets drop constraint if exists tickets_images_max;
alter table public.tickets add constraint tickets_images_max check (cardinality(images) <= 4);

create table if not exists public.ticket_comments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 2000),
  images text[] not null default '{}' check (cardinality(images) <= 4),
  internal boolean not null default false,
  created_at timestamptz not null default now(),
  check (char_length(body) > 0 or cardinality(images) > 0)
);
create index if not exists ticket_comments_ticket_idx on public.ticket_comments (ticket_id, created_at);
alter table public.ticket_comments enable row level security;
revoke all on table public.ticket_comments from anon, authenticated;
grant select on table public.ticket_comments to authenticated;
do $$ begin
  create policy ticket_comments_select on public.ticket_comments for select to authenticated using (
    public.is_app_admin() or (not internal and exists (select 1 from public.tickets t where t.id = ticket_id and t.created_by = auth.uid()))
  );
exception when duplicate_object then null; end $$;

create table if not exists public.ticket_reads (
  ticket_id uuid not null references public.tickets (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (ticket_id, user_id)
);
alter table public.ticket_reads enable row level security;
revoke all on table public.ticket_reads from anon, authenticated;
grant select on table public.ticket_reads to authenticated;
do $$ begin
  create policy ticket_reads_select on public.ticket_reads for select to authenticated using (user_id = auth.uid());
exception when duplicate_object then null; end $$;

-- Bilder gehören in den eigenen Ordner des Speichers (<user-id>/…), höchstens 4
create or replace function public._ticket_images_ok(p_images text[]) returns boolean
language sql immutable as $$
  select cardinality(coalesce(p_images, '{}')) <= 4
     and not exists (
       select 1 from unnest(coalesce(p_images, '{}')) i
       where i not like auth.uid()::text || '/%' or i ~ '\.\.' or char_length(i) > 200
     );
$$;

-- Die erste Fassung von create_ticket (ohne Bilder) ist stillgelegt; der MCP erlaubt kein DROP, daher umbenannt und ohne Rechte
do $$ begin
  if exists (select 1 from pg_proc where proname = 'create_ticket' and pg_get_function_identity_arguments(oid) = 'p_kind text, p_title text, p_body text, p_page text, p_device text') then
    revoke all on function public.create_ticket(text, text, text, text, text) from public, anon, authenticated;
    alter function public.create_ticket(text, text, text, text, text) rename to create_ticket_v1_unused;
  end if;
end $$;

-- Melden mit Bildern (höchstens 10 pro Stunde je Konto)
create or replace function public.create_ticket(p_kind text, p_title text, p_body text, p_page text, p_device text, p_images text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null then
    raise exception 'Nicht angemeldet.';
  end if;
  if p_kind not in ('bug', 'wish', 'question') then
    raise exception 'Unbekannte Art.';
  end if;
  if char_length(trim(coalesce(p_title, ''))) = 0 then
    raise exception 'Der Titel fehlt.';
  end if;
  if not public._ticket_images_ok(p_images) then
    raise exception 'Die Bilder sind ungültig.';
  end if;
  if (select count(*) from public.tickets where created_by = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Zu viele Meldungen. Versuch es später noch einmal.';
  end if;
  insert into public.tickets (created_by, kind, title, body, page_path, device, images, last_actor)
  values (auth.uid(), p_kind, left(trim(p_title), 120), left(trim(coalesce(p_body, '')), 4000), nullif(left(trim(coalesce(p_page, '')), 300), ''), nullif(left(trim(coalesce(p_device, '')), 400), ''), coalesce(p_images, '{}'), auth.uid())
  returning id into v;
  return v;
end $$;
revoke all on function public.create_ticket(text, text, text, text, text, text[]) from public, anon;
grant execute on function public.create_ticket(text, text, text, text, text, text[]) to authenticated;

-- Status setzen (nur App-Admin); gibt Melder:in, Titel und Nummer für die Benachrichtigung zurück
create or replace function public.set_ticket_status(p_id uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.tickets;
begin
  if not public.is_app_admin() then
    raise exception 'Das darf nur die Betreiberin.';
  end if;
  if p_status not in ('open', 'working', 'done', 'declined') then
    raise exception 'Unbekannter Status.';
  end if;
  update public.tickets
     set status = p_status, updated_at = now(), last_actor = auth.uid(), closed_at = case when p_status in ('done', 'declined') then now() else null end
   where id = p_id
   returning * into t;
  if not found then
    raise exception 'Diese Meldung gibt es nicht.';
  end if;
  return jsonb_build_object('created_by', t.created_by, 'title', t.title, 'number', t.number, 'status', t.status);
end $$;

-- Kommentar: Melder:in an der eigenen Meldung (öffnet Erledigtes wieder), App-Admin an jeder (optional intern; intern ändert den Stand der Meldung nicht)
create or replace function public.add_ticket_comment(p_ticket uuid, p_body text, p_images text[], p_internal boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.tickets; admin boolean := public.is_app_admin(); intern boolean;
begin
  select * into t from public.tickets where id = p_ticket;
  if not found or (not admin and t.created_by <> auth.uid()) then
    raise exception 'Diese Meldung gibt es nicht.';
  end if;
  if char_length(trim(coalesce(p_body, ''))) = 0 and cardinality(coalesce(p_images, '{}')) = 0 then
    raise exception 'Der Kommentar ist leer.';
  end if;
  if not public._ticket_images_ok(p_images) then
    raise exception 'Die Bilder sind ungültig.';
  end if;
  if (select count(*) from public.ticket_comments where author_id = auth.uid() and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Zu viele Kommentare. Versuch es später noch einmal.';
  end if;
  intern := admin and coalesce(p_internal, false);
  insert into public.ticket_comments (ticket_id, author_id, body, images, internal)
  values (p_ticket, auth.uid(), left(trim(coalesce(p_body, '')), 2000), coalesce(p_images, '{}'), intern);
  if not intern then
    update public.tickets
       set updated_at = now(), last_actor = auth.uid(),
           status = case when not admin and status in ('done', 'declined') then 'open' else status end,
           closed_at = case when not admin and status in ('done', 'declined') then null else closed_at end
     where id = p_ticket;
  end if;
  return jsonb_build_object('created_by', t.created_by, 'title', t.title, 'number', t.number, 'by_admin', admin, 'internal', intern);
end $$;
revoke all on function public.add_ticket_comment(uuid, text, text[], boolean) from public, anon;
grant execute on function public.add_ticket_comment(uuid, text, text[], boolean) to authenticated;

create or replace function public.mark_ticket_read(p_ticket uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.ticket_reads (ticket_id, user_id, read_at)
  select t.id, auth.uid(), now() from public.tickets t
   where t.id = p_ticket and auth.uid() is not null and (t.created_by = auth.uid() or public.is_app_admin())
  on conflict (ticket_id, user_id) do update set read_at = now();
$$;
revoke all on function public.mark_ticket_read(uuid) from public, anon;
grant execute on function public.mark_ticket_read(uuid) to authenticated;

-- Zahl ungelesener Meldungen: zuletzt hat jemand anderes etwas getan und ich habe es noch nicht geöffnet
create or replace function public.ticket_unread_count() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer
    from public.tickets t
    left join public.ticket_reads r on r.ticket_id = t.id and r.user_id = auth.uid()
   where auth.uid() is not null
     and (t.created_by = auth.uid() or public.is_app_admin())
     and t.last_actor is distinct from auth.uid()
     and (r.read_at is null or r.read_at < t.updated_at);
$$;
revoke all on function public.ticket_unread_count() from public, anon;
grant execute on function public.ticket_unread_count() to authenticated;

-- Empfänger „neue Meldung / neue Antwort“: nur, wenn die aufrufende Person gerade selbst eine Meldung oder einen Kommentar geschrieben hat
create or replace function public.ticket_admin_recipients() returns setof uuid
language sql stable security definer set search_path = public as $$
  select m.user_id
  from public.account_marks m
  where m.kind = 'admin'
    and m.user_id <> auth.uid()
    and (
      exists (select 1 from public.tickets t where t.created_by = auth.uid() and t.created_at > now() - interval '10 minutes')
      or exists (select 1 from public.ticket_comments c where c.author_id = auth.uid() and c.created_at > now() - interval '10 minutes')
    );
$$;

-- Live-Aktualisierung (Statuswechsel, neue Antworten); die Zeilenrechte gelten auch hier
alter publication supabase_realtime add table public.tickets;
alter publication supabase_realtime add table public.ticket_comments;

-- Speicher für Screenshots: privat, jede:r schreibt nur in den eigenen Ordner, lesen dürfen Besitzer:in und App-Admins (signierte Links)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ticket-files', 'ticket-files', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;
drop policy if exists "ticket_files_read" on storage.objects;
create policy "ticket_files_read" on storage.objects
  for select to authenticated using (bucket_id = 'ticket-files' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_app_admin()));
drop policy if exists "ticket_files_insert" on storage.objects;
create policy "ticket_files_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'ticket-files' and (storage.foldername(name))[1] = auth.uid()::text);


-- Tickets: „dringend“ (nur die Betreiberin setzt es) und eine optionale Kategorie (Melder:in beim Melden, Betreiberin danach).
alter table public.tickets add column if not exists urgent boolean not null default false;
alter table public.tickets add column if not exists category text;
do $$ begin
  alter table public.tickets add constraint tickets_category_check
    check (category is null or category in ('scene', 'wiki', 'chat', 'cast', 'character', 'feed', 'settings', 'other'));
exception when duplicate_object then null; end $$;

-- Die Fassung mit Bildern, aber ohne Kategorie, ist stillgelegt (kein DROP über den MCP: umbenannt, ohne Rechte)
do $$ begin
  if exists (select 1 from pg_proc where proname = 'create_ticket' and pg_get_function_identity_arguments(oid) = 'p_kind text, p_title text, p_body text, p_page text, p_device text, p_images text[]') then
    revoke all on function public.create_ticket(text, text, text, text, text, text[]) from public, anon, authenticated;
    alter function public.create_ticket(text, text, text, text, text, text[]) rename to create_ticket_v2_unused;
  end if;
end $$;

create or replace function public.create_ticket(p_kind text, p_title text, p_body text, p_page text, p_device text, p_images text[], p_category text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null then
    raise exception 'Nicht angemeldet.';
  end if;
  if p_kind not in ('bug', 'wish', 'question') then
    raise exception 'Unbekannte Art.';
  end if;
  if char_length(trim(coalesce(p_title, ''))) = 0 then
    raise exception 'Der Titel fehlt.';
  end if;
  if p_category is not null and p_category not in ('scene', 'wiki', 'chat', 'cast', 'character', 'feed', 'settings', 'other') then
    raise exception 'Unbekannte Kategorie.';
  end if;
  if not public._ticket_images_ok(p_images) then
    raise exception 'Die Bilder sind ungültig.';
  end if;
  if (select count(*) from public.tickets where created_by = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Zu viele Meldungen. Versuch es später noch einmal.';
  end if;
  insert into public.tickets (created_by, kind, title, body, page_path, device, images, last_actor, category)
  values (auth.uid(), p_kind, left(trim(p_title), 120), left(trim(coalesce(p_body, '')), 4000), nullif(left(trim(coalesce(p_page, '')), 300), ''), nullif(left(trim(coalesce(p_device, '')), 400), ''), coalesce(p_images, '{}'), auth.uid(), p_category)
  returning id into v;
  return v;
end $$;
revoke all on function public.create_ticket(text, text, text, text, text, text[], text) from public, anon;
grant execute on function public.create_ticket(text, text, text, text, text, text[], text) to authenticated;

-- Einordnen (nur App-Admin): dringend und Kategorie; ändert weder „zuletzt aktiv“ noch Ungelesen-Stände
create or replace function public.set_ticket_triage(p_id uuid, p_urgent boolean, p_category text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_app_admin() then
    raise exception 'Das darf nur die Betreiberin.';
  end if;
  if p_category is not null and p_category not in ('scene', 'wiki', 'chat', 'cast', 'character', 'feed', 'settings', 'other') then
    raise exception 'Unbekannte Kategorie.';
  end if;
  update public.tickets set urgent = coalesce(p_urgent, false), category = p_category where id = p_id;
  if not found then
    raise exception 'Diese Meldung gibt es nicht.';
  end if;
end $$;
revoke all on function public.set_ticket_triage(uuid, boolean, text) from public, anon;
grant execute on function public.set_ticket_triage(uuid, boolean, text) to authenticated;

-- Verlauf: Statuswechsel und Zusammenführen stehen als Zeilen im Verlauf (system = 'status' oder 'merge'; body trägt den Namen des Stands bzw. die Nummer)
alter table public.ticket_comments add column if not exists system text;
do $$ begin
  alter table public.ticket_comments add constraint ticket_comments_system_check check (system is null or system in ('status', 'merge'));
exception when duplicate_object then null; end $$;
alter table public.tickets add column if not exists merged_into uuid references public.tickets (id) on delete set null;

create or replace function public.set_ticket_status(p_id uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.tickets;
begin
  if not public.is_app_admin() then
    raise exception 'Das darf nur die Betreiberin.';
  end if;
  if p_status not in ('open', 'working', 'done', 'declined') then
    raise exception 'Unbekannter Status.';
  end if;
  update public.tickets
     set status = p_status, updated_at = now(), last_actor = auth.uid(), closed_at = case when p_status in ('done', 'declined') then now() else null end
   where id = p_id
   returning * into t;
  if not found then
    raise exception 'Diese Meldung gibt es nicht.';
  end if;
  insert into public.ticket_comments (ticket_id, author_id, body, system)
  values (p_id, auth.uid(), case p_status when 'open' then 'Offen' when 'working' then 'In Arbeit' when 'done' then 'Erledigt' else 'Abgelehnt' end, 'status');
  return jsonb_build_object('created_by', t.created_by, 'title', t.title, 'number', t.number, 'status', t.status);
end $$;

-- Doppelte Meldung einer anderen zuordnen (nur App-Admin): wird abgelehnt und verweist auf die Hauptmeldung
create or replace function public.merge_ticket(p_id uuid, p_into_number bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.tickets; target public.tickets;
begin
  if not public.is_app_admin() then
    raise exception 'Das darf nur die Betreiberin.';
  end if;
  select * into target from public.tickets where number = p_into_number;
  if not found then
    raise exception 'Ein Ticket mit dieser Nummer gibt es nicht.';
  end if;
  if target.id = p_id then
    raise exception 'Ein Ticket lässt sich nicht mit sich selbst zusammenführen.';
  end if;
  if target.merged_into is not null then
    raise exception 'Dieses Ticket ist selbst schon zusammengeführt. Nimm das Hauptticket.';
  end if;
  update public.tickets
     set status = 'declined', closed_at = now(), updated_at = now(), last_actor = auth.uid(), merged_into = target.id
   where id = p_id
   returning * into t;
  if not found then
    raise exception 'Diese Meldung gibt es nicht.';
  end if;
  insert into public.ticket_comments (ticket_id, author_id, body, system)
  values (p_id, auth.uid(), '#' || target.number, 'merge');
  return jsonb_build_object('created_by', t.created_by, 'title', t.title, 'number', t.number, 'into_number', target.number);
end $$;
revoke all on function public.merge_ticket(uuid, bigint) from public, anon;
grant execute on function public.merge_ticket(uuid, bigint) to authenticated;


-- Chats archivieren (je Person, wie „stumm“) und Redaktions-Chats löschen.
alter table public.chat_participants add column if not exists archived boolean not null default false;
alter table public.account_chat_participants add column if not exists archived boolean not null default false;

-- Eine neue Nachricht holt den Chat bei den anderen aus dem Archiv
create or replace function public._chat_unarchive_on_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.chat_participants set archived = false
   where chat_id = new.chat_id and archived and character_id <> new.character_id;
  return new;
end $$;

create or replace function public._account_chat_unarchive_on_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.account_chat_participants set archived = false
   where chat_id = new.chat_id and archived and user_id <> new.sender_id;
  return new;
end $$;

do $$ begin
  create trigger messages_unarchive_trg after insert on public.messages for each row execute function public._chat_unarchive_on_message();
exception when duplicate_object then null; end $$;
do $$ begin
  create trigger account_messages_unarchive_trg after insert on public.account_messages for each row execute function public._account_chat_unarchive_on_message();
exception when duplicate_object then null; end $$;

-- Redaktions-Chats löschen: 1:1-Chats jede Teilnehmer:in, Gruppen die Ersteller:in (Welt- und Szenen-Chats nie)
do $$ begin
  create policy account_chats_delete on public.account_chats for delete to authenticated using (
    public.is_account_chat_member(id) and kind in ('direct', 'group') and (kind = 'direct' or created_by = auth.uid())
  );
exception when duplicate_object then null; end $$;

revoke all on function public._chat_unarchive_on_message() from public, anon, authenticated;
revoke all on function public._account_chat_unarchive_on_message() from public, anon, authenticated;

-- Wesen je Welt abschaltbar: Das Feld „Wesen“ (Liste mit is_species) entfällt dann beim Anlegen und Bearbeiten, im Profil und in den Filtern.
-- Schon gewählte Werte bleiben erhalten und kommen beim Wiedereinschalten zurück. Gilt nur für die Wesen-Liste.
alter table public.world_choice_lists add column if not exists disabled boolean not null default false;

-- Schicksalswürfel je Welt ausschaltbar: kein Würfel, keine eigenen Schicksale, keine Felder dafür im Charakterformular (Standard: an).
alter table public.worlds add column if not exists fate_enabled boolean not null default true;

-- „Haus / Familie“ bei Charakteren je Welt ausschaltbar (Standard: an): kein Feld im Formular, keine Haus-Filter in Stammbaum und Beziehungsnetz.
alter table public.worlds add column if not exists house_enabled boolean not null default true;

-- „Zitat“ und „Status-Zeile“ bei Charakteren je Welt ausschaltbar (Standard: an): kein Feld im Formular, nicht im Profil.
alter table public.worlds add column if not exists quote_enabled boolean not null default true, add column if not exists status_enabled boolean not null default true;

-- Durchsicht 20. Oktober 2026 (Supabase-Berater): feste Suchpfade, keine Aufruf-Rechte für Trigger-Funktionen, schnellere Richtlinien, Indizes für Fremdschlüssel.
alter function public.characters_set_created_by() set search_path = public;
alter function public._role_is_available(public.world_roles) set search_path = public;
alter function public._ticket_images_ok(text[]) set search_path = public;
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='normalize_signup_code' loop
    execute format('alter function %s set search_path = public', f);
  end loop;
end $$;
-- Trigger-Funktionen müssen nicht über die Schnittstelle aufrufbar sein
revoke all on function public._role_release_on_delete() from public, anon, authenticated;
revoke all on function public.announce_world_join() from public, anon, authenticated;
revoke all on function public.characters_review_guard() from public, anon, authenticated;
revoke all on function public.characters_review_insert() from public, anon, authenticated;
revoke all on function public.characters_set_created_by() from public, anon, authenticated;

-- auth.uid() einmal je Abfrage statt je Zeile (alter policy statt drop)
alter policy custom_emojis_insert_own_scoped on public.custom_emojis with check ((created_by = (select auth.uid())) and ((not world_only) or is_world_member(world_id)));
alter policy redaktion_posts_delete_own on public.redaktion_posts using ((author_id = (select auth.uid())) or (is_app_admin() and has_account_mark(author_id, 'official'::text)));
alter policy redaktion_posts_insert_own on public.redaktion_posts with check ((author_id = (select auth.uid())) or (is_app_admin() and has_account_mark(author_id, 'official'::text)));
alter policy redaktion_posts_update_own on public.redaktion_posts using ((author_id = (select auth.uid())) or (is_app_admin() and has_account_mark(author_id, 'official'::text)));
alter policy friendships_delete_own on public.friendships using ((((select auth.uid()) = requester_id) or ((select auth.uid()) = addressee_id)) and (not has_account_mark(requester_id, 'official'::text)) and (not has_account_mark(addressee_id, 'official'::text)));
alter policy account_chats_delete on public.account_chats using (is_account_chat_member(id) and (kind = any (array['direct'::text, 'group'::text])) and ((kind = 'direct'::text) or (created_by = (select auth.uid()))));
alter policy character_sheet_log_insert_world_owner_npc on public.character_sheet_log with check ((actor_id = (select auth.uid())) and exists (select 1 from characters c where c.id = character_sheet_log.character_id and (c.is_npc or c.vacant) and is_world_admin(c.world_id)));
alter policy ticket_comments_select on public.ticket_comments using (is_app_admin() or ((not internal) and exists (select 1 from tickets t where t.id = ticket_comments.ticket_id and t.created_by = (select auth.uid()))));
alter policy ticket_reads_select on public.ticket_reads using (user_id = (select auth.uid()));
alter policy tickets_select on public.tickets using ((created_by = (select auth.uid())) or is_app_admin());

-- Indizes für Fremdschlüssel (schnelleres Löschen von Konten und Welten, schnellere Abfragen)
create index if not exists character_change_proposals_proposed_by_idx on public.character_change_proposals (proposed_by);
create index if not exists character_claims_created_by_idx on public.character_claims (created_by);
create index if not exists character_claims_decided_by_idx on public.character_claims (decided_by);
create index if not exists character_transfers_by_user_idx on public.character_transfers (by_user);
create index if not exists character_transfers_from_user_idx on public.character_transfers (from_user);
create index if not exists character_transfers_to_user_idx on public.character_transfers (to_user);
create index if not exists character_transfers_world_idx on public.character_transfers (world_id);
create index if not exists characters_reviewed_by_idx on public.characters (reviewed_by) where reviewed_by is not null;
create index if not exists notifications_world_idx on public.notifications (world_id) where world_id is not null;
create index if not exists scene_notes_updated_by_idx on public.scene_notes (updated_by);
create index if not exists signup_codes_created_by_idx on public.signup_codes (created_by);
create index if not exists ticket_comments_author_idx on public.ticket_comments (author_id);
create index if not exists ticket_reads_user_idx on public.ticket_reads (user_id);
create index if not exists tickets_last_actor_idx on public.tickets (last_actor);
create index if not exists tickets_merged_into_idx on public.tickets (merged_into) where merged_into is not null;
create index if not exists welcome_announcements_world_idx on public.welcome_announcements (world_id);
create index if not exists welcome_greetings_from_user_idx on public.welcome_greetings (from_user);
create index if not exists world_admin_notify_prefs_user_idx on public.world_admin_notify_prefs (user_id);
create index if not exists world_invites_created_by_idx on public.world_invites (created_by);
create index if not exists world_join_requests_character_idx on public.world_join_requests (character_id);
create index if not exists world_join_requests_decided_by_idx on public.world_join_requests (decided_by);
create index if not exists world_role_requests_decided_by_idx on public.world_role_requests (decided_by);
create index if not exists world_role_requests_user_idx on public.world_role_requests (user_id);
create index if not exists world_roles_created_by_idx on public.world_roles (created_by);
create index if not exists world_roles_holder_user_idx on public.world_roles (holder_user) where holder_user is not null;



-- Persönliches: Faceclaims und Notizbuch. Alles gehört der schreibenden Person und ist für niemanden sonst lesbar.

-- Faceclaim je Charakter (und je Person): bewusst nicht in characters, denn diese Tabelle ist für die ganze Welt lesbar.
create table if not exists public.character_private (
  character_id uuid not null references public.characters (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  faceclaim text check (faceclaim is null or char_length(faceclaim) <= 120),
  faceclaim_link text check (faceclaim_link is null or char_length(faceclaim_link) <= 500),
  faceclaim_images text[] not null default '{}' check (cardinality(faceclaim_images) <= 8),
  updated_at timestamptz not null default now(),
  primary key (character_id, owner_id)
);
create index if not exists character_private_owner_idx on public.character_private (owner_id);

alter table public.character_private enable row level security;
drop policy if exists character_private_own on public.character_private;
create policy character_private_own on public.character_private
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and exists (select 1 from public.characters c where c.id = character_id));
revoke all on public.character_private from anon;
grant select, insert, update, delete on public.character_private to authenticated;

-- Notizbuch
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  world_id uuid references public.worlds (id) on delete set null,
  title text not null default '' check (char_length(title) <= 200),
  body text not null default '' check (char_length(body) <= 100000),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notes_user_idx on public.notes (user_id, updated_at desc);
create index if not exists notes_world_idx on public.notes (world_id) where world_id is not null;

-- Verknüpfungen einer Notiz: genau ein Ziel je Zeile (mit Fremdschlüssel, damit gelöschte Ziele die Verknüpfung mitnehmen)
create table if not exists public.note_links (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.notes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  character_id uuid references public.characters (id) on delete cascade,
  wiki_page_id uuid references public.wiki_pages (id) on delete cascade,
  story_post_id uuid references public.story_posts (id) on delete cascade,
  clip_id uuid references public.scene_clips (id) on delete cascade,
  linked_note_id uuid references public.notes (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint note_links_one_target check (num_nonnulls(character_id, wiki_page_id, story_post_id, clip_id, linked_note_id) = 1),
  constraint note_links_not_self check (linked_note_id is distinct from note_id)
);
create unique index if not exists note_links_character_uidx on public.note_links (note_id, character_id) where character_id is not null;
create unique index if not exists note_links_wiki_uidx on public.note_links (note_id, wiki_page_id) where wiki_page_id is not null;
create unique index if not exists note_links_story_uidx on public.note_links (note_id, story_post_id) where story_post_id is not null;
create unique index if not exists note_links_clip_uidx on public.note_links (note_id, clip_id) where clip_id is not null;
create unique index if not exists note_links_note_uidx on public.note_links (note_id, linked_note_id) where linked_note_id is not null;
create index if not exists note_links_user_idx on public.note_links (user_id);
create index if not exists note_links_character_idx on public.note_links (character_id) where character_id is not null;
create index if not exists note_links_wiki_idx on public.note_links (wiki_page_id) where wiki_page_id is not null;
create index if not exists note_links_story_idx on public.note_links (story_post_id) where story_post_id is not null;
create index if not exists note_links_clip_idx on public.note_links (clip_id) where clip_id is not null;
create index if not exists note_links_linked_note_idx on public.note_links (linked_note_id) where linked_note_id is not null;

alter table public.notes enable row level security;
alter table public.note_links enable row level security;

drop policy if exists notes_own on public.notes;
create policy notes_own on public.notes
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists note_links_own on public.note_links;
create policy note_links_own on public.note_links
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.notes n where n.id = note_id and n.user_id = (select auth.uid()))
  );

revoke all on public.notes, public.note_links from anon;
grant select, insert, update, delete on public.notes, public.note_links to authenticated;


-- Tags an Notizen (klein geschrieben, ohne #, höchstens 12 je Notiz)
alter table public.notes add column if not exists tags text[] not null default '{}' check (cardinality(tags) <= 12);
create index if not exists notes_tags_idx on public.notes using gin (tags);

-- Ordner im Notizbuch (eine Ebene, nur für die eigene Person)
create table if not exists public.note_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists note_folders_name_uidx on public.note_folders (user_id, lower(name));
alter table public.note_folders enable row level security;
drop policy if exists note_folders_own on public.note_folders;
create policy note_folders_own on public.note_folders
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
revoke all on public.note_folders from anon;
grant select, insert, update, delete on public.note_folders to authenticated;

-- Wird ein Ordner gelöscht, bleiben die Notizen erhalten (ohne Ordner)
alter table public.notes add column if not exists folder_id uuid references public.note_folders (id) on delete set null;
create index if not exists notes_folder_idx on public.notes (folder_id) where folder_id is not null;

-- Ordner im Notizbuch verschachteln (Tiefe höchstens 3, geprüft in der App); Unterordner werden mit dem Ordner gelöscht, die Notizen bleiben (ohne Ordner)
alter table public.note_folders add column if not exists parent_id uuid references public.note_folders (id) on delete cascade;
create index if not exists note_folders_parent_idx on public.note_folders (parent_id) where parent_id is not null;
create unique index if not exists note_folders_name_parent_uidx on public.note_folders (user_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
drop index if exists public.note_folders_name_uidx;

-- Notizen als Vorlage: erscheinen nicht in der normalen Liste, sondern unter „Vorlagen“
alter table public.notes add column if not exists is_template boolean not null default false;
create index if not exists notes_template_idx on public.notes (user_id) where is_template;


-- Ja/Nein-Wurf und geheime Würfe (migration_roll_yesno.sql)
-- Ja/Nein-Wurf und geheime Würfe in Szenen.
-- roll_kind = 'yesno': Wurf ohne Zahlen, Ergebnis Ja (roll_success = true) oder Nein (false).
-- roll_secret: der Wurf ist nur für die Person sichtbar, der die würfelnde Figur gehört (Lesezugriff über die Zeilenregel, nicht nur in der Oberfläche).
alter table public.story_entries add column if not exists roll_kind text;
alter table public.story_entries add column if not exists roll_secret boolean not null default false;
alter table public.story_entries add constraint story_entries_roll_kind_check check (roll_kind is null or roll_kind = 'yesno');
alter table public.story_entries add constraint story_entries_secret_needs_roll check (not roll_secret or roll_label is not null);

alter policy story_entries_select_member on public.story_entries using (
  exists (
    select 1 from public.story_posts sp
    where sp.id = story_entries.story_post_id
      and public.is_world_member(sp.world_id)
      and ((not sp.is_private) or public.can_view_private_story_post(sp.id, sp.character_id))
  )
  and (
    not roll_secret
    or exists (select 1 from public.characters c where c.id = story_entries.character_id and c.owner_id = (select auth.uid()))
  )
);

-- Vorschau für Besucher:innen (läuft mit erhöhten Rechten): geheime Würfe nie zeigen oder mitzählen
create or replace function public.world_preview_scene(p_story uuid)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'id', s.id, 'world_id', s.world_id, 'title', s.title, 'content', s.content, 'location', s.location, 'created_at', s.created_at,
    'author', c.name,
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'content', e.content, 'created_at', e.created_at, 'author', ec.name, 'avatar_url', ec.avatar_url, 'kind', e.kind, 'roll_label', e.roll_label) order by e.created_at)
      from (select * from public.story_entries x where x.story_post_id = s.id and not x.roll_secret order by x.created_at limit 200) e
      left join public.characters ec on ec.id = e.character_id
    ), '[]'::jsonb)
  )
  from public.story_posts s join public.worlds w on w.id = s.world_id left join public.characters c on c.id = s.character_id
  where s.id = p_story and w.preview = 'full' and not s.is_private;
$function$;

create or replace function public.world_preview_scenes(p_world uuid)
returns table(id uuid, title text, content text, author_name text, author_avatar_url text, created_at timestamp with time zone, entry_count bigint, location text)
language sql
stable security definer
set search_path to 'public'
as $function$
  select s.id, s.title, s.content, c.name, c.avatar_url, s.created_at,
         (select count(*) from public.story_entries e where e.story_post_id = s.id and e.kind is distinct from 'chapter' and not e.roll_secret),
         s.location
  from public.story_posts s join public.worlds w on w.id = s.world_id left join public.characters c on c.id = s.character_id
  where s.world_id = p_world and w.preview = 'full' and not s.is_private and not s.archived
  order by s.created_at desc
  limit 100;
$function$;


-- Einladungen in eine Welt annehmen oder ablehnen (migration_world_member_invites.sql)
-- Einladungen in eine Welt: die eingeladene Person nimmt an oder lehnt ab (vorher wurde sie ohne Rückfrage Mitglied).
-- Anlegen, Antworten und Zurückziehen laufen nur über die Funktionen unten; die Tabelle selbst hat nur eine Leseregel.
create table if not exists public.world_member_invites (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds(id) on delete cascade,
  invited_user_id uuid not null references public.profiles(id) on delete cascade,
  invited_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists world_member_invites_pending_uidx on public.world_member_invites (world_id, invited_user_id) where status = 'pending';
create index if not exists world_member_invites_user_idx on public.world_member_invites (invited_user_id, status);
create index if not exists world_member_invites_by_idx on public.world_member_invites (invited_by);
alter table public.world_member_invites enable row level security;

create policy "world_member_invites_select" on public.world_member_invites
  for select to authenticated using (
    invited_user_id = (select auth.uid())
    or invited_by = (select auth.uid())
    or public.is_world_admin(world_id)
  );

create or replace function public.invite_to_world(p_world uuid, p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
begin
  if v_me is null then raise exception 'Nicht angemeldet.'; end if;
  if not public.is_world_admin(p_world) then raise exception 'Nur Admins können einladen.'; end if;
  if p_user = v_me then raise exception 'Du bist schon in dieser Welt.'; end if;
  if not public.is_friend_of(p_user) then raise exception 'Du kannst nur Freund:innen einladen.'; end if;
  if exists (select 1 from public.world_members where world_id = p_world and user_id = p_user) then
    raise exception 'Diese Person ist schon in der Welt.';
  end if;
  insert into public.world_member_invites (world_id, invited_user_id, invited_by)
    values (p_world, p_user, v_me) returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'Diese Person ist schon eingeladen.';
end;
$$;

create or replace function public.respond_world_invite(p_invite uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  i record;
begin
  select * into i from public.world_member_invites where id = p_invite for update;
  if not found or i.invited_user_id is distinct from v_me then raise exception 'Einladung nicht gefunden.'; end if;
  if i.status <> 'pending' then raise exception 'Diese Einladung ist nicht mehr offen.'; end if;
  if p_accept then
    insert into public.world_members (world_id, user_id, role) values (i.world_id, v_me, 'member') on conflict do nothing;
  end if;
  update public.world_member_invites
    set status = case when p_accept then 'accepted' else 'declined' end, decided_at = now()
    where id = p_invite;
  return jsonb_build_object('world_id', i.world_id, 'invited_by', i.invited_by, 'accepted', p_accept);
end;
$$;

create or replace function public.withdraw_world_invite(p_invite uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  i record;
begin
  select * into i from public.world_member_invites where id = p_invite for update;
  if not found then raise exception 'Einladung nicht gefunden.'; end if;
  if not (i.invited_by = v_me or public.is_world_admin(i.world_id)) then raise exception 'Keine Berechtigung'; end if;
  if i.status <> 'pending' then raise exception 'Diese Einladung ist nicht mehr offen.'; end if;
  update public.world_member_invites set status = 'withdrawn', decided_at = now() where id = p_invite;
end;
$$;

-- Offene Einladungen an mich samt Welt und Absender:in (die Welt ist für Nicht-Mitglieder sonst nicht lesbar)
create or replace function public.my_world_invites()
returns table(id uuid, world_id uuid, world_name text, cover_image_url text, description text, invited_by_name text, invited_by_avatar_url text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select i.id, w.id, w.name, w.cover_image_url, w.description,
         coalesce(nullif(p.nickname, ''), p.username), p.avatar_url, i.created_at
  from public.world_member_invites i
  join public.worlds w on w.id = i.world_id
  join public.profiles p on p.id = i.invited_by
  where i.invited_user_id = auth.uid() and i.status = 'pending'
  order by i.created_at desc;
$$;

revoke all on function public.invite_to_world(uuid, uuid) from public, anon;
revoke all on function public.respond_world_invite(uuid, boolean) from public, anon;
revoke all on function public.withdraw_world_invite(uuid) from public, anon;
revoke all on function public.my_world_invites() from public, anon;
grant execute on function public.invite_to_world(uuid, uuid) to authenticated;
grant execute on function public.respond_world_invite(uuid, boolean) to authenticated;
grant execute on function public.withdraw_world_invite(uuid) to authenticated;
grant execute on function public.my_world_invites() to authenticated;
-- Papierkorb (30 Tage, wird beim Öffnen des Notizbuchs geleert) und Archiv für Notizen
alter table public.notes add column if not exists deleted_at timestamptz;
alter table public.notes add column if not exists archived boolean not null default false;
create index if not exists notes_deleted_idx on public.notes (user_id, deleted_at) where deleted_at is not null;


-- Chat-Nachrichten nur von Figuren, die im Chat sind (migration_messages_sender_participant.sql)
-- Chat-Nachrichten: die schreibende Figur muss selbst Teilnehmerin des Chats sein (bisher reichte es, dass sie mir gehört und ich im Chat bin).
-- Sonst erscheinen Nachrichten von Figuren, die in der Teilnehmerliste fehlen, bei den anderen ohne Namen und Bild.
-- Bestand geprüft: keine bestehende Nachricht verstößt dagegen.
alter policy messages_insert_participant on public.messages with check (
  public.is_chat_participant(chat_id)
  and exists (
    select 1 from public.characters c
    where c.id = messages.character_id and c.owner_id = (select auth.uid())
  )
  and exists (
    select 1 from public.chat_participants cp
    where cp.chat_id = messages.chat_id and cp.character_id = messages.character_id
  )
);


-- Index für den Chat-Verlauf (migration_messages_chat_created_idx.sql)
-- Chat-Verlauf: die neuesten Nachrichten eines Chats (order by created_at desc limit …) kommen direkt aus dem Index statt sortiert zu werden.
create index if not exists messages_chat_created_idx on public.messages (chat_id, created_at desc);

-- Reaktionen auf Chat-Nachrichten live im kleinen Chat-Fenster (Echtzeit respektiert die RLS).
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'reactions') then
    alter publication supabase_realtime add table public.reactions;
  end if;
end $$;

-- Szenen ordnen: Ordner je Welt (bis 3 Ebenen, Tiefe prüft die App) und manuelle Reihenfolge der Szenen
create table if not exists public.story_folders (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  parent_id uuid references public.story_folders (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  position integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists story_folders_world_idx on public.story_folders (world_id);
create index if not exists story_folders_parent_idx on public.story_folders (parent_id) where parent_id is not null;
create index if not exists story_folders_created_by_idx on public.story_folders (created_by) where created_by is not null;
create unique index if not exists story_folders_name_uidx on public.story_folders (world_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

alter table public.story_folders enable row level security;
drop policy if exists story_folders_select on public.story_folders;
create policy story_folders_select on public.story_folders for select to authenticated using (public.is_world_member(world_id));
drop policy if exists story_folders_insert on public.story_folders;
create policy story_folders_insert on public.story_folders for insert to authenticated
  with check (public.is_world_member(world_id) and created_by = (select auth.uid()));
drop policy if exists story_folders_update on public.story_folders;
create policy story_folders_update on public.story_folders for update to authenticated
  using (created_by = (select auth.uid()) or public.is_world_admin(world_id))
  with check (created_by = (select auth.uid()) or public.is_world_admin(world_id));
drop policy if exists story_folders_delete on public.story_folders;
create policy story_folders_delete on public.story_folders for delete to authenticated
  using (created_by = (select auth.uid()) or public.is_world_admin(world_id));
revoke all on public.story_folders from anon;
grant select, insert, update, delete on public.story_folders to authenticated;

-- Szene: Ordner und manuelle Reihenfolge innerhalb des Ordners (ohne Wert gilt die Anlegezeit, neueste zuerst)
alter table public.story_posts add column if not exists folder_id uuid references public.story_folders (id) on delete set null;
alter table public.story_posts add column if not exists sort_order integer;
create index if not exists story_posts_folder_idx on public.story_posts (folder_id) where folder_id is not null;

-- Jede Figur bekommt einen Wiki-Eintrag (Seitenart „Person“), verknüpft über wiki_pages.character_id.
-- Gibt es in der Welt schon eine Person-Seite mit dem Namen der Figur, wird sie verknüpft (kein Doppel).
-- Neue Seiten kommen in den Ordner „Charaktere“ der Welt. Die ChaBo-Angaben zeigt die App live auf der Seite.
alter table public.wiki_pages add column if not exists character_id uuid references public.characters (id) on delete set null;
create unique index if not exists wiki_pages_character_uidx on public.wiki_pages (character_id) where character_id is not null;

create or replace function public.ensure_character_wiki_page(p_character uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.characters%rowtype;
  page_id uuid;
  folder uuid;
  bio_html text;
begin
  select * into c from public.characters where id = p_character and deleted_at is null;
  if not found then return null; end if;

  select id into page_id from public.wiki_pages where character_id = c.id;
  if page_id is not null then return page_id; end if;

  -- vorhandene Seite mit dem Namen der Figur verknüpfen
  select id into page_id from public.wiki_pages
   where world_id = c.world_id and character_id is null and lower(title) = lower(c.name)
     and coalesce(page_type, 'person') = 'person'
   order by created_at limit 1;
  if page_id is not null then
    update public.wiki_pages set character_id = c.id where id = page_id;
    return page_id;
  end if;

  select id into folder from public.wiki_folders
   where world_id = c.world_id and parent_id is null and lower(name) = 'charaktere' order by created_at limit 1;
  if folder is null then
    insert into public.wiki_folders (world_id, name, created_by)
    values (c.world_id, 'Charaktere', (select created_by from public.worlds where id = c.world_id))
    returning id into folder;
  end if;

  bio_html := '';
  if coalesce(btrim(c.bio), '') <> '' then
    bio_html := '<p>' || replace(replace(replace(replace(btrim(c.bio), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), E'\n', '<br>') || '</p>';
  end if;

  insert into public.wiki_pages (world_id, category, title, content, page_type, folder_id, cover_image_url, created_by, character_id)
  values (c.world_id, 'npc', c.name, bio_html, 'person', folder, c.avatar_url, c.owner_id, c.id)
  returning id into page_id;
  return page_id;
end;
$$;
revoke all on function public.ensure_character_wiki_page(uuid) from public, anon, authenticated;

create or replace function public.character_wiki_page_trg()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.ensure_character_wiki_page(new.id);
  else
    -- Name und Bild der Seite folgen der Figur, solange die Seite sie nicht eigenwillig geändert hat
    if new.name is distinct from old.name then
      update public.wiki_pages set title = new.name where character_id = new.id and title = old.name;
    end if;
    if new.avatar_url is distinct from old.avatar_url then
      update public.wiki_pages set cover_image_url = new.avatar_url
       where character_id = new.id and (cover_image_url is null or cover_image_url = old.avatar_url);
    end if;
    -- wiederhergestellte Figur: Seite sicherstellen
    if old.deleted_at is not null and new.deleted_at is null then
      perform public.ensure_character_wiki_page(new.id);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.character_wiki_page_trg() from public, anon, authenticated;

create or replace trigger character_wiki_page_ins after insert on public.characters
  for each row execute function public.character_wiki_page_trg();
create or replace trigger character_wiki_page_upd after update of name, avatar_url, deleted_at on public.characters
  for each row execute function public.character_wiki_page_trg();

-- Bestehende Figuren (einmalig ausgeführt, gefahrlos wiederholbar)
select count(public.ensure_character_wiki_page(id)) from public.characters where deleted_at is null;

-- Dateianhänge in Notizen: privater Speicher, jede:r liest, schreibt und löscht nur im eigenen Ordner (Pfad beginnt mit der eigenen Konto-ID); Zugriff über signierte Links
insert into storage.buckets (id, name, public, file_size_limit)
values ('note-files', 'note-files', false, 20971520)
on conflict (id) do nothing;
drop policy if exists "note_files_read" on storage.objects;
create policy "note_files_read" on storage.objects
  for select to authenticated using (bucket_id = 'note-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "note_files_insert" on storage.objects;
create policy "note_files_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'note-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "note_files_delete" on storage.objects;
create policy "note_files_delete" on storage.objects
  for delete to authenticated using (bucket_id = 'note-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Geheime Felder auf der Wiki-Seite einer Figur: eigene Tabelle, die nur die Besitzer:in der Figur (bei NPCs auch Welt-Admins) lesen und ändern darf.
-- Die öffentliche Seite (wiki_pages) enthält nie etwas Geheimes.
create or replace function public.owns_wiki_character_page(p_page uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.wiki_pages p
    join public.characters c on c.id = p.character_id
    where p.id = p_page
      and (c.owner_id = auth.uid() or (c.is_npc and public.is_world_admin(c.world_id)))
  );
$$;
revoke all on function public.owns_wiki_character_page(uuid) from public, anon;
grant execute on function public.owns_wiki_character_page(uuid) to authenticated;

create table if not exists public.wiki_page_secrets (
  page_id uuid primary key references public.wiki_pages (id) on delete cascade,
  fields jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) <= 20),
  updated_at timestamptz not null default now()
);
alter table public.wiki_page_secrets enable row level security;
create policy wiki_page_secrets_select on public.wiki_page_secrets for select to authenticated using (public.owns_wiki_character_page(page_id));
create policy wiki_page_secrets_insert on public.wiki_page_secrets for insert to authenticated with check (public.owns_wiki_character_page(page_id));
create policy wiki_page_secrets_update on public.wiki_page_secrets for update to authenticated using (public.owns_wiki_character_page(page_id)) with check (public.owns_wiki_character_page(page_id));
create policy wiki_page_secrets_delete on public.wiki_page_secrets for delete to authenticated using (public.owns_wiki_character_page(page_id));
revoke all on public.wiki_page_secrets from anon;
grant select, insert, update, delete on public.wiki_page_secrets to authenticated;

-- Wiki-Einträge für Figuren sind je Welt ein Schalter (worlds.character_wiki_enabled, Standard aus; vorerst an für Pinewood und Universe).
-- Automatisch angelegte Seiten tragen character_auto = true und sind bei ausgeschalteter Option für niemanden sichtbar (RLS und Vorschau),
-- bleiben aber erhalten. Früher vorhandene, nur verknüpfte Seiten (character_auto = false) bleiben immer sichtbar.
alter table public.worlds add column if not exists character_wiki_enabled boolean not null default false;
alter table public.wiki_pages add column if not exists character_auto boolean not null default false;
update public.wiki_pages set character_auto = true where character_id is not null and created_at > now() - interval '2 days';
update public.worlds set character_wiki_enabled = true where id in ('e8f02cf3-8d8c-4bf6-b87a-78b2a624611c', '50e4cb9d-7e4d-4cbe-9cde-8a17717d7521');

create or replace function public.ensure_character_wiki_page(p_character uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.characters%rowtype;
  page_id uuid;
  folder uuid;
  bio_html text;
begin
  select * into c from public.characters where id = p_character and deleted_at is null;
  if not found then return null; end if;
  if not coalesce((select character_wiki_enabled from public.worlds where id = c.world_id), false) then return null; end if;

  select id into page_id from public.wiki_pages where character_id = c.id;
  if page_id is not null then return page_id; end if;

  select id into page_id from public.wiki_pages
   where world_id = c.world_id and character_id is null and lower(title) = lower(c.name)
     and coalesce(page_type, 'person') = 'person'
   order by created_at limit 1;
  if page_id is not null then
    update public.wiki_pages set character_id = c.id where id = page_id;
    return page_id;
  end if;

  select id into folder from public.wiki_folders
   where world_id = c.world_id and parent_id is null and lower(name) = 'charaktere' order by created_at limit 1;
  if folder is null then
    insert into public.wiki_folders (world_id, name, created_by)
    values (c.world_id, 'Charaktere', (select created_by from public.worlds where id = c.world_id))
    returning id into folder;
  end if;

  bio_html := '';
  if coalesce(btrim(c.bio), '') <> '' then
    bio_html := '<p>' || replace(replace(replace(replace(btrim(c.bio), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), E'\n', '<br>') || '</p>';
  end if;

  insert into public.wiki_pages (world_id, category, title, content, page_type, folder_id, cover_image_url, created_by, character_id, character_auto)
  values (c.world_id, 'npc', c.name, bio_html, 'person', folder, c.avatar_url, c.owner_id, c.id, true)
  returning id into page_id;
  return page_id;
end;
$$;
revoke all on function public.ensure_character_wiki_page(uuid) from public, anon, authenticated;

-- Admins: fehlende Seiten für alle Figuren der Welt anlegen (nach dem Einschalten der Option)
create or replace function public.sync_character_wiki(p_world uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer := 0;
  r record;
begin
  if not public.is_world_admin(p_world) then
    raise exception 'Nur Welt-Admins dürfen das.';
  end if;
  for r in select id from public.characters where world_id = p_world and deleted_at is null loop
    if public.ensure_character_wiki_page(r.id) is not null then n := n + 1; end if;
  end loop;
  return n;
end;
$$;
revoke all on function public.sync_character_wiki(uuid) from public, anon;
grant execute on function public.sync_character_wiki(uuid) to authenticated;

create or replace function public.world_preview_wiki(p_world uuid)
returns table (id uuid, title text, page_type text, lead text, cover_image_url text, icon_url text)
language sql stable security definer set search_path = public
as $$
  select p.id, p.title, p.page_type, p.lead, p.cover_image_url, p.icon_url
  from public.wiki_pages p join public.worlds w on w.id = p.world_id
  where p.world_id = p_world and w.preview <> 'none' and not p.is_draft
    and (not p.character_auto or w.character_wiki_enabled)
  order by p.title
  limit 300;
$$;

create or replace function public.world_preview_wiki_page(p_page uuid)
returns table (id uuid, world_id uuid, title text, page_type text, lead text, content text, cover_image_url text, icon_url text)
language sql stable security definer set search_path = public
as $$
  select p.id, p.world_id, p.title, p.page_type, p.lead, p.content, p.cover_image_url, p.icon_url
  from public.wiki_pages p join public.worlds w on w.id = p.world_id
  where p.id = p_page and w.preview <> 'none' and not p.is_draft
    and (not p.character_auto or w.character_wiki_enabled);
$$;

alter policy wiki_pages_select_member on public.wiki_pages
  using (is_world_member(world_id) and ((not is_draft) or created_by = (select auth.uid()))
         and ((not character_auto) or exists (select 1 from public.worlds w where w.id = wiki_pages.world_id and w.character_wiki_enabled)));
alter policy wiki_pages_select_visible on public.wiki_pages
  using (is_world_member(world_id) and ((not is_draft) or created_by = (select auth.uid()))
         and ((not character_auto) or exists (select 1 from public.worlds w where w.id = wiki_pages.world_id and w.character_wiki_enabled)));

-- Geheime Felder der Wiki-Seite einer Figur, je Feld eine Zeile, mit Freigabe an einzelne Figuren („Vertraute“).
-- Lesen: Besitzer:in der Figur (owns_wiki_character_page) und die Besitzer:innen der Figuren in shared_with.
-- Schreiben: nur die Besitzer:in. Löst die Tabelle wiki_page_secrets ab (bleibt unbenutzt liegen).
create table if not exists public.wiki_page_secret_items (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.wiki_pages (id) on delete cascade,
  position integer not null default 0,
  icon text not null default '' check (char_length(icon) <= 40),
  title text not null check (char_length(title) between 1 and 40),
  text text not null check (char_length(text) between 1 and 300),
  shared_with uuid[] not null default '{}' check (cardinality(shared_with) <= 20),
  updated_at timestamptz not null default now()
);
create index if not exists wiki_page_secret_items_page_idx on public.wiki_page_secret_items (page_id, position);
alter table public.wiki_page_secret_items enable row level security;
create policy wiki_page_secret_items_select on public.wiki_page_secret_items for select to authenticated using (
  public.owns_wiki_character_page(page_id)
  or exists (select 1 from public.characters c where c.id = any (shared_with) and c.owner_id = (select auth.uid()))
);
create policy wiki_page_secret_items_insert on public.wiki_page_secret_items for insert to authenticated with check (public.owns_wiki_character_page(page_id));
create policy wiki_page_secret_items_update on public.wiki_page_secret_items for update to authenticated using (public.owns_wiki_character_page(page_id)) with check (public.owns_wiki_character_page(page_id));
create policy wiki_page_secret_items_delete on public.wiki_page_secret_items for delete to authenticated using (public.owns_wiki_character_page(page_id));
revoke all on public.wiki_page_secret_items from anon;
grant select, insert, update, delete on public.wiki_page_secret_items to authenticated;

-- Vorlage der Felder für Wiki-Einträge von Figuren (je Welt) und Setzen der Felder beim Anlegen einer Figur.
alter table public.worlds add column if not exists character_wiki_template jsonb not null default '[]'::jsonb
  check (jsonb_typeof(character_wiki_template) = 'array' and jsonb_array_length(character_wiki_template) <= 12);

create or replace function public.init_character_wiki(p_character uuid, p_fields jsonb, p_secrets jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_page uuid;
  r jsonb;
  pos integer := 0;
begin
  if not exists (select 1 from public.characters c where c.id = p_character and c.owner_id = auth.uid()) then
    raise exception 'Das ist nicht deine Figur.';
  end if;
  v_page := public.ensure_character_wiki_page(p_character);
  if v_page is null then return null; end if;
  if jsonb_typeof(p_fields) = 'array' and jsonb_array_length(p_fields) <= 20 then
    update public.wiki_pages w set fields = p_fields
     where w.id = v_page and w.character_auto and w.fields = '[]'::jsonb;
  end if;
  if jsonb_typeof(p_secrets) = 'array' and not exists (select 1 from public.wiki_page_secret_items i where i.page_id = v_page) then
    for r in select * from jsonb_array_elements(p_secrets) loop
      exit when pos >= 12;
      insert into public.wiki_page_secret_items (page_id, position, icon, title, text, shared_with)
      values (v_page, pos, left(coalesce(r->>'icon', ''), 40), left(r->>'title', 40), left(r->>'text', 300),
              coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(r->'shared_with', '[]'::jsonb)) x where x ~* '^[0-9a-f-]{36}$'), '{}'));
      pos := pos + 1;
    end loop;
  end if;
  return v_page;
end;
$$;
revoke all on function public.init_character_wiki(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.init_character_wiki(uuid, jsonb, jsonb) to authenticated;

-- Aus einer Gruppe austreten: jede:r darf die eigene Teilnahme (Figur gehört mir) in Gruppen entfernen. In 1:1-Chats nicht.
-- Die App schreibt davor die Systemzeile und verhindert, dass die Letzte austritt.
create policy chat_participants_delete_own on public.chat_participants
  for delete to authenticated using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = (select auth.uid()))
    and exists (select 1 from public.chats ch where ch.id = chat_id and ch.is_group)
  );

-- Verlauf der Wiki-Seiten: vor jeder inhaltlichen Bearbeitung wird der alte Stand gesichert (Tabelle wiki_page_versions, nur lesbar),
-- wiki_pages.updated_by merkt sich, wer zuletzt geändert hat. Änderungen derselben Person innerhalb von 10 Minuten zählen als eine Bearbeitung.
alter table public.wiki_pages add column if not exists updated_by uuid references public.profiles (id) on delete set null;

create table if not exists public.wiki_page_versions (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.wiki_pages (id) on delete cascade,
  saved_by uuid references public.profiles (id) on delete set null,
  saved_at timestamptz not null,
  replaced_at timestamptz not null default now(),
  title text not null,
  lead text,
  content text not null,
  fields jsonb not null default '[]'::jsonb,
  aliases text[] not null default '{}',
  tags text[] not null default '{}',
  cover_image_url text,
  icon_url text,
  gallery text[] not null default '{}',
  page_type text
);
create index if not exists wiki_page_versions_page_idx on public.wiki_page_versions (page_id, replaced_at desc);
create index if not exists wiki_page_versions_saved_by_idx on public.wiki_page_versions (saved_by) where saved_by is not null;
alter table public.wiki_page_versions enable row level security;
create policy wiki_page_versions_select on public.wiki_page_versions for select to authenticated using (
  exists (select 1 from public.wiki_pages p where p.id = page_id)
);
revoke all on public.wiki_page_versions from anon;
grant select on public.wiki_page_versions to authenticated;

create or replace function public.wiki_page_version_trg()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (old.title, old.lead, old.content, old.fields, old.aliases, old.tags, old.cover_image_url, old.icon_url, old.gallery, old.page_type)
     is not distinct from
     (new.title, new.lead, new.content, new.fields, new.aliases, new.tags, new.cover_image_url, new.icon_url, new.gallery, new.page_type) then
    return new;
  end if;
  new.updated_by := coalesce(auth.uid(), old.updated_by);
  if not (old.updated_by is not distinct from auth.uid()
          and exists (select 1 from public.wiki_page_versions v where v.page_id = old.id and v.replaced_at > now() - interval '10 minutes')) then
    insert into public.wiki_page_versions (page_id, saved_by, saved_at, title, lead, content, fields, aliases, tags, cover_image_url, icon_url, gallery, page_type)
    values (old.id, coalesce(old.updated_by, old.created_by), old.updated_at, old.title, old.lead, old.content, old.fields, old.aliases, old.tags, old.cover_image_url, old.icon_url, old.gallery, old.page_type);
  end if;
  return new;
end;
$$;
revoke all on function public.wiki_page_version_trg() from public, anon, authenticated;

create or replace trigger wiki_page_version_before_update before update on public.wiki_pages
  for each row execute function public.wiki_page_version_trg();

-- Gruppenchat: wer die Gruppe erstellt hat, darf Mitglieder entfernen (zusätzlich zu chat_participants_delete_own: jede:r darf die eigene Teilnahme beenden).
create policy chat_participants_delete_creator on public.chat_participants
  for delete to authenticated using (
    exists (select 1 from public.chats ch where ch.id = chat_id and ch.is_group and ch.created_by = (select auth.uid()))
  );

-- Gruppen-Admins (wie bei WhatsApp): die Ersteller:in ist Admin (solange sie Mitglied ist), sie und andere Admins ernennen weitere Admins.
-- Admins fügen Mitglieder hinzu und entfernen sie und ändern Name und Bild der Gruppe. Die Ersteller:in lässt sich von anderen Admins nicht entfernen
-- und nicht zum Nicht-Admin machen. Tritt der letzte Admin aus, wird ein verbleibendes Mitglied Admin.
alter table public.chat_participants add column if not exists is_admin boolean not null default false;

create or replace function public.is_chat_admin(p_chat uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.chats ch
    where ch.id = p_chat and ch.created_by = auth.uid()
      and (not exists (select 1 from public.chat_participants x where x.chat_id = p_chat)
           or exists (select 1 from public.chat_participants x join public.characters c on c.id = x.character_id where x.chat_id = p_chat and c.owner_id = auth.uid()))
  ) or exists (
    select 1 from public.chat_participants cp join public.characters c on c.id = cp.character_id
    where cp.chat_id = p_chat and cp.is_admin and c.owner_id = auth.uid()
  );
$$;
revoke all on function public.is_chat_admin(uuid) from public, anon;
grant execute on function public.is_chat_admin(uuid) to authenticated;

-- Mitglieder ändern an der eigenen Zeile nur noch muted und archived; Admin wird man nur über set_chat_admin
revoke update on public.chat_participants from authenticated, anon;
grant update (muted, archived) on public.chat_participants to authenticated;

alter policy chat_participants_insert on public.chat_participants
  with check (
    public.is_chat_admin(chat_id)
    or (public.is_chat_participant(chat_id) and not exists (select 1 from public.chats ch where ch.id = chat_participants.chat_id and ch.is_group))
  );

alter policy chat_participants_delete_creator on public.chat_participants
  using (
    exists (select 1 from public.chats ch where ch.id = chat_participants.chat_id and ch.is_group)
    and public.is_chat_admin(chat_id)
    and (
      exists (select 1 from public.chats ch where ch.id = chat_participants.chat_id and ch.created_by = (select auth.uid()))
      or not exists (select 1 from public.chats ch join public.characters c on c.id = chat_participants.character_id where ch.id = chat_participants.chat_id and c.owner_id = ch.created_by)
    )
  );

alter policy chats_update_participant on public.chats
  using (
    created_by = (select auth.uid())
    or (is_group and public.is_chat_admin(id))
    or ((not is_group) and public.is_chat_participant(id))
  );

create or replace function public.set_chat_admin(p_chat uuid, p_character uuid, p_admin boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_creator uuid;
  v_owner uuid;
  v_name text;
  v_sender uuid;
begin
  if not exists (select 1 from public.chats ch where ch.id = p_chat and ch.is_group) then
    raise exception 'Nur in Gruppen gibt es Admins.';
  end if;
  if not public.is_chat_admin(p_chat) then
    raise exception 'Nur Admins dürfen das.';
  end if;
  select ch.created_by into v_creator from public.chats ch where ch.id = p_chat;
  select c.owner_id, c.name into v_owner, v_name
    from public.chat_participants cp join public.characters c on c.id = cp.character_id
   where cp.chat_id = p_chat and cp.character_id = p_character;
  if v_owner is null then raise exception 'Diese Figur ist nicht in der Gruppe.'; end if;
  if v_owner = v_creator and not p_admin then raise exception 'Wer die Gruppe erstellt hat, bleibt Admin.'; end if;

  update public.chat_participants set is_admin = p_admin where chat_id = p_chat and character_id = p_character;

  select cp.character_id into v_sender
    from public.chat_participants cp join public.characters c on c.id = cp.character_id
   where cp.chat_id = p_chat and c.owner_id = auth.uid() and cp.character_id <> p_character limit 1;
  if v_sender is not null then
    insert into public.messages (chat_id, character_id, content)
    values (p_chat, v_sender, E'⁣⁣' || v_name || case when p_admin then ' ist jetzt Admin' else ' ist kein Admin mehr' end);
  end if;
end;
$$;
revoke all on function public.set_chat_admin(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_chat_admin(uuid, uuid, boolean) to authenticated;

create or replace function public.chat_participants_admin_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.chats ch where ch.id = old.chat_id and ch.is_group)
     and exists (select 1 from public.chat_participants x where x.chat_id = old.chat_id)
     and not exists (
       select 1 from public.chat_participants cp
         join public.characters c on c.id = cp.character_id
         join public.chats ch on ch.id = cp.chat_id
        where cp.chat_id = old.chat_id and (cp.is_admin or c.owner_id = ch.created_by)
     ) then
    update public.chat_participants set is_admin = true
     where chat_id = old.chat_id
       and character_id = (select y.character_id from public.chat_participants y where y.chat_id = old.chat_id order by y.character_id limit 1);
  end if;
  return null;
end;
$$;
revoke all on function public.chat_participants_admin_guard() from public, anon, authenticated;

create or replace trigger chat_participants_admin_guard_trg after delete on public.chat_participants
  for each row execute function public.chat_participants_admin_guard();

-- Chat starten auch vom offiziellen Wortwinkel-Konto: is_friend_of zählt dort absichtlich keine Freundschaften,
-- die Liste „Neuer Chat mit“ bietet die Freund:innen aber an (Folge: 404). Hier wird die Freundschaft direkt geprüft.
create or replace function public.start_account_chat(p_other uuid)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_me uuid := auth.uid();
  v_chat uuid;
  v_allowed boolean;
begin
  if v_me is null then
    raise exception 'Nicht angemeldet.';
  end if;
  if p_other is null or p_other = v_me then
    raise exception 'Ungültige Person.';
  end if;
  v_allowed := exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = v_me and f.addressee_id = p_other) or (f.requester_id = p_other and f.addressee_id = v_me))
  ) or exists (
    select 1 from public.world_join_requests r
    where r.status = 'pending'
      and (
        (r.user_id = v_me and (
          exists (select 1 from public.worlds w where w.id = r.world_id and w.created_by = p_other)
          or exists (select 1 from public.world_members m where m.world_id = r.world_id and m.user_id = p_other and m.role = 'admin')
        ))
        or (r.user_id = p_other and public.is_world_admin(r.world_id))
      )
  );
  if not v_allowed then
    raise exception 'Nur mit Freund:innen möglich.';
  end if;

  select c.id into v_chat
  from public.account_chats c
  where c.kind = 'direct'
    and exists (select 1 from public.account_chat_participants a where a.chat_id = c.id and a.user_id = v_me)
    and exists (select 1 from public.account_chat_participants b where b.chat_id = c.id and b.user_id = p_other)
    and (select count(*) from public.account_chat_participants x where x.chat_id = c.id) = 2
  limit 1;

  if v_chat is null then
    insert into public.account_chats (created_by) values (v_me) returning id into v_chat;
    insert into public.account_chat_participants (chat_id, user_id) values (v_chat, v_me), (v_chat, p_other);
  end if;

  return v_chat;
end;
$function$;

notify pgrst, 'reload schema';

-- Wiki-Inhaltsverzeichnis und Wiki-Design (siehe migration_wiki_toc_style.sql und migration_wiki_toc_defaults.sql)
alter table public.wiki_pages add column if not exists toc jsonb;
alter table public.worlds add column if not exists wiki_style jsonb;
alter table public.wiki_types add column if not exists toc jsonb;
alter table public.worlds add column if not exists wiki_toc_default jsonb;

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

-- Spieluhr je Welt. Gespeichert ist, welche Spielzeit zu welchem echten Zeitpunkt galt, dazu Tempo und ob sie läuft.
-- Sehen dürfen sie alle Mitglieder. Stellen dürfen sie Besitzer:in und Admins, mit „open_to_all“ alle Mitglieder.
create table if not exists public.world_clocks (
  world_id uuid primary key references public.worlds (id) on delete cascade,
  open_to_all boolean not null default false,
  speed text not null default 'normal' check (speed in ('langsam', 'normal', 'schnell')),
  running boolean not null default true,
  year integer check (year between -1000000 and 1000000),
  month smallint check (month between 1 and 99),
  day smallint check (day between 1 and 999),
  minute double precision check (minute >= 0 and minute < 1440),
  anchor_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint world_clocks_date check ((year is null) = (month is null) and (year is null) = (day is null)),
  constraint world_clocks_anchor check ((minute is null) = (anchor_at is null))
);
alter table public.world_clocks enable row level security;
revoke all on public.world_clocks from anon;
revoke delete, truncate on public.world_clocks from authenticated;
grant select, insert, update on public.world_clocks to authenticated;

drop policy if exists "world_clocks_select_member" on public.world_clocks;
create policy "world_clocks_select_member" on public.world_clocks for select to authenticated
  using (public.is_world_member(world_id) or public.is_world_admin(world_id));

drop policy if exists "world_clocks_insert_admin" on public.world_clocks;
create policy "world_clocks_insert_admin" on public.world_clocks for insert to authenticated
  with check (public.is_world_admin(world_id));

drop policy if exists "world_clocks_update" on public.world_clocks;
create policy "world_clocks_update" on public.world_clocks for update to authenticated
  using (public.is_world_admin(world_id) or (open_to_all and public.is_world_member(world_id)))
  with check (public.is_world_admin(world_id) or (open_to_all and public.is_world_member(world_id)));

-- Wer die Uhr stellen darf, entscheiden nur Besitzer:in und Admins; die Zeile bleibt bei ihrer Welt.
create or replace function public.guard_world_clock()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.world_id <> old.world_id then
    raise exception 'Die Welt einer Uhr lässt sich nicht ändern' using errcode = '42501';
  end if;
  if auth.uid() is not null and new.open_to_all <> old.open_to_all and not public.is_world_admin(old.world_id) then
    raise exception 'Das dürfen nur Besitzer:in und Admins' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists world_clocks_guard on public.world_clocks;
create trigger world_clocks_guard before update on public.world_clocks for each row execute function public.guard_world_clock();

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

-- „Bewertung der Szene“ in der Redaktion posten (wie der Rückblick einer Session): Szenentitel und Sterne-Durchschnitt,
-- ohne die Bewertungstexte. Von Hand, im Namen der Person, die auf den Knopf drückt; nur Mitspielende, nur bei
-- abgeschlossenen, nicht geheimen Szenen, einmal je Szene. Baut auf migration_scene_ratings.sql, migration_scene_sessions.sql
-- (scene_session_html_escape) und migration_scene_masks.sql (is_scene_participant) auf.

-- Welcher Redaktions-Beitrag gehört zu welcher Szene (gelöschter Beitrag: Zeile fällt weg, man kann neu posten)
create table if not exists public.scene_rating_posts (
  story_post_id uuid primary key references public.story_posts (id) on delete cascade,
  redaktion_post_id uuid not null references public.redaktion_posts (id) on delete cascade
);
create index if not exists scene_rating_posts_post_idx on public.scene_rating_posts (redaktion_post_id);

alter table public.scene_rating_posts enable row level security;

-- Lesen: wer die Szene sehen darf. Schreiben nur über post_scene_rating (keine Schreibregeln).
drop policy if exists "scene_rating_posts_select" on public.scene_rating_posts;
create policy "scene_rating_posts_select" on public.scene_rating_posts
  for select to authenticated
  using (exists (select 1 from public.story_posts sp where sp.id = story_post_id));

-- Text des Beitrags; komplett hier gebaut und maskiert. null, wenn es die Szene nicht (mehr) gibt.
create or replace function public.scene_rating_post_html(p_story_post_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_title text;
  v_n int;
  v_avg numeric;
  v_round int;
  v_html text;
begin
  select title into v_title from public.story_posts where id = p_story_post_id;
  if not found then return null; end if;
  select count(*), avg(stars) into v_n, v_avg from public.scene_ratings where story_post_id = p_story_post_id;

  v_html := '<p><strong>Szene abgeschlossen: „' || public.scene_session_html_escape(v_title) || '“</strong></p>';
  if v_n > 0 then
    v_round := round(v_avg)::int;
    return v_html || '<p>Bewertung: ' || repeat('★', v_round) || repeat('☆', 5 - v_round)
      || ' Ø ' || replace(round(v_avg, 1)::text, '.', ',') || ' von 5 (' || v_n::text || case when v_n = 1 then ' Bewertung' else ' Bewertungen' end || ')</p>';
  end if;
  return v_html || '<p>Noch keine Bewertung.</p>';
end;
$$;

revoke execute on function public.scene_rating_post_html(uuid) from public, anon, authenticated;

-- Neue, geänderte oder entfernte Bewertung: Durchschnitt im Beitrag nachziehen (ohne ihn als „bearbeitet“ zu markieren)
create or replace function public.scene_ratings_refresh_post()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_scene uuid := coalesce(new.story_post_id, old.story_post_id);
  v_post uuid;
  v_html text;
begin
  select redaktion_post_id into v_post from public.scene_rating_posts where story_post_id = v_scene;
  if v_post is null then return null; end if;
  v_html := public.scene_rating_post_html(v_scene);
  if v_html is not null then
    update public.redaktion_posts set content = v_html where id = v_post;
  end if;
  return null;
end;
$$;

revoke execute on function public.scene_ratings_refresh_post() from public, anon, authenticated;

drop trigger if exists scene_ratings_refresh_post on public.scene_ratings;
create trigger scene_ratings_refresh_post
  after insert or update or delete on public.scene_ratings
  for each row execute function public.scene_ratings_refresh_post();

create or replace function public.post_scene_rating(p_story_post_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_scene public.story_posts%rowtype;
  v_post uuid;
begin
  -- Zeile sperren, damit zwei gleichzeitige Klicks nicht zwei Beiträge anlegen
  select * into v_scene from public.story_posts where id = p_story_post_id for update;
  if v_scene.id is null then raise exception 'Szene nicht gefunden'; end if;
  if not public.is_scene_participant(v_scene.id) then raise exception 'Keine Berechtigung'; end if;
  if v_scene.is_private then raise exception 'Geheime Szenen lassen sich nicht in der Redaktion posten'; end if;
  if not v_scene.locked then raise exception 'Die Szene ist noch nicht abgeschlossen'; end if;
  if not exists (select 1 from public.scene_ratings where story_post_id = v_scene.id) then
    raise exception 'Die Szene hat noch keine Bewertung';
  end if;
  if exists (select 1 from public.scene_rating_posts where story_post_id = v_scene.id) then
    raise exception 'Die Bewertung wurde schon in der Redaktion gepostet';
  end if;

  insert into public.redaktion_posts (author_id, content, story_post_id)
  values (auth.uid(), public.scene_rating_post_html(v_scene.id), v_scene.id)
  returning id into v_post;
  insert into public.scene_rating_posts (story_post_id, redaktion_post_id) values (v_scene.id, v_post);
  return v_post;
end;
$$;

revoke execute on function public.post_scene_rating(uuid) from public, anon;
grant execute on function public.post_scene_rating(uuid) to authenticated;

notify pgrst, 'reload schema';

-- Stränge in Szenen (siehe migration_scene_branches.sql)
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

-- Name des Hauptstrangs je Szene (migration_scene_main_branch_name.sql)
alter table public.story_posts add column if not exists main_branch_name text check (main_branch_name is null or length(btrim(main_branch_name)) between 1 and 40);

-- Abzweigpunkt und Strang-Zusammenfassungen (migration_kapitel_straenge.sql)
alter table public.scene_branches add column if not exists from_entry_id uuid references public.story_entries (id) on delete set null;
alter table public.story_entries add column if not exists chapter_branch_summaries jsonb check (chapter_branch_summaries is null or (jsonb_typeof(chapter_branch_summaries) = 'object' and octet_length(chapter_branch_summaries::text) <= 8000));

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

-- Besuchstage je Konto (privates Dashboard der Betreiberin): an welchen Tagen jemand da war und ungefähr wie lange.
-- Eine Zeile pro Konto und Tag (Berliner Zeit); pings zählt höchstens alle 4 Minuten hoch, also rund pings × 5 Minuten.
-- Keine Policies: aus der App heraus kann niemand lesen oder direkt schreiben. Älter als 12 Monate wird entfernt.
create table if not exists public.activity_days (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  pings integer not null default 1,
  last_ping_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.activity_days enable row level security;
revoke all on public.activity_days from anon, authenticated;

-- Wird von der App schon aufgerufen (components/last-seen-ping.tsx).
create or replace function public.touch_last_seen()
returns void language sql security definer set search_path = public
as $$
  update public.profiles set last_seen_at = now() where id = auth.uid();
  insert into public.activity_days (user_id, day)
    select p.id, (now() at time zone 'Europe/Berlin')::date from public.profiles p where p.id = auth.uid()
    on conflict (user_id, day) do update set pings = activity_days.pings + 1, last_ping_at = now()
    where activity_days.last_ping_at < now() - interval '4 minutes';
  delete from public.activity_days where user_id = auth.uid() and day < current_date - 365;
$$;
revoke all on function public.touch_last_seen() from public, anon;
grant execute on function public.touch_last_seen() to authenticated;

-- Zweites Testkonto markieren, damit es nirgends als echte Person zählt.
insert into public.account_marks (user_id, kind)
select p.id, 'test' from public.profiles p where lower(p.username) = 'logotest2'
on conflict do nothing;

notify pgrst, 'reload schema';

-- Dashboard für App-Admins: alle Zahlen als ein JSON (nur Aggregate, Kontonamen und Weltnamen, nie Inhalte).
-- Testkonten (kind = 'test'), das offizielle Konto, das Papierkorb-Konto und die Übungswelt zählen nicht mit.
-- Alle Zahlen kommen je Konto (id), die Seite filtert danach; "ich" = Konto mit der Markierung 'admin' (nur für die Voreinstellung). Geschriebenes kommt aus den Tabellen mit created_at, Besuche aus activity_days.
create or replace function public.admin_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  res jsonb;
begin
  if not public.is_app_admin() then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;

  with real as (
  select p.id, coalesce(nullif(p.nickname,''), p.username) as konto, p.created_at, p.last_seen_at,
         exists(select 1 from account_marks m where m.user_id=p.id and m.kind='admin') as ich
  from profiles p
  where not exists(select 1 from account_marks m where m.user_id=p.id and m.kind in ('test','official'))
    and lower(p.username)<>'geloescht'
),
  demo as (select id from worlds where coalesce(is_demo,false)),
  ev as (
    select c.owner_id as uid, e.created_at as t, 'szenen' as art from story_entries e join characters c on c.id=e.character_id join story_posts s on s.id=e.story_post_id where s.world_id not in (select id from demo)
    union all select c.owner_id, m.created_at, 'charchat' from messages m join characters c on c.id=m.character_id where c.world_id is null or c.world_id not in (select id from demo)
    union all select sender_id, created_at, 'redchat' from account_messages
    union all select c.owner_id, x.created_at, 'beitraege' from posts x join characters c on c.id=x.character_id where c.world_id is null or c.world_id not in (select id from demo)
    union all select c.owner_id, x.created_at, 'beitraege' from comments x join characters c on c.id=x.character_id where c.world_id is null or c.world_id not in (select id from demo)
    union all select author_id, created_at, 'beitraege' from redaktion_posts
    union all select author_id, created_at, 'beitraege' from redaktion_comments
    union all select coalesce(updated_by, created_by), updated_at, 'wiki' from wiki_pages where world_id not in (select id from demo)
    union all select v.saved_by, v.saved_at, 'wiki' from wiki_page_versions v join wiki_pages w on w.id=v.page_id where w.world_id not in (select id from demo)
  ),
  e as (
    select s.world_id, r.id as uid, e.created_at from story_entries e
    join story_posts s on s.id=e.story_post_id join characters c on c.id=e.character_id join real r on r.id=c.owner_id
  ),
  n as (
    select 'konto' as art, created_at as t, id as uid from real
    union all select 'charakter', c.created_at, r.id from characters c join real r on r.id=c.owner_id where c.deleted_at is null and not coalesce(c.is_npc,false) and (c.world_id is null or c.world_id not in (select id from demo))
    union all select 'welt', w.created_at, r.id from worlds w join real r on r.id=w.created_by where w.id not in (select id from demo)
  ),
  b as (
select 1 as pos, 'Konten' as was, r.id as uid, count(*)::int as n from real x join real r on r.id=x.id where true group by r.id
  union all select 2 as pos, 'Welten' as was, r.id as uid, count(*)::int as n from worlds w join real r on r.id=w.created_by where w.id not in (select id from demo) group by r.id
  union all select 3 as pos, 'Charaktere' as was, r.id as uid, count(*)::int as n from characters c join real r on r.id=c.owner_id where c.deleted_at is null and not coalesce(c.is_npc,false) and (c.world_id is null or c.world_id not in (select id from demo)) group by r.id
  union all select 4 as pos, 'NPCs' as was, r.id as uid, count(*)::int as n from characters c join real r on r.id=c.owner_id where c.deleted_at is null and coalesce(c.is_npc,false) and (c.world_id is null or c.world_id not in (select id from demo)) group by r.id
  union all select 5 as pos, 'Szenen' as was, r.id as uid, count(*)::int as n from story_posts s join characters c on c.id=s.character_id join real r on r.id=c.owner_id where s.world_id not in (select id from demo) group by r.id
  union all select 6 as pos, 'Szenen-Einträge' as was, r.id as uid, count(*)::int as n from story_entries e join story_posts s on s.id=e.story_post_id join characters c on c.id=e.character_id join real r on r.id=c.owner_id where s.world_id not in (select id from demo) group by r.id
  union all select 7 as pos, 'Nachrichten in Charakter-Chats' as was, r.id as uid, count(*)::int as n from messages m join characters c on c.id=m.character_id join real r on r.id=c.owner_id where (c.world_id is null or c.world_id not in (select id from demo)) group by r.id
  union all select 8 as pos, 'Nachrichten im Redaktions-Chat' as was, r.id as uid, count(*)::int as n from account_messages m join real r on r.id=m.sender_id where true group by r.id
  union all select 9 as pos, 'Beiträge' as was, r.id as uid, count(*)::int as n from posts p join characters c on c.id=p.character_id join real r on r.id=c.owner_id where (c.world_id is null or c.world_id not in (select id from demo)) group by r.id
  union all select 10 as pos, 'Kommentare' as was, r.id as uid, count(*)::int as n from comments k join characters c on c.id=k.character_id join real r on r.id=c.owner_id where (c.world_id is null or c.world_id not in (select id from demo)) group by r.id
  union all select 11 as pos, 'Redaktions-Beiträge' as was, r.id as uid, count(*)::int as n from redaktion_posts p join real r on r.id=p.author_id where true group by r.id
  union all select 12 as pos, 'Wiki-Seiten' as was, r.id as uid, count(*)::int as n from wiki_pages w join real r on r.id=w.created_by where w.world_id not in (select id from demo) group by r.id
  union all select 13 as pos, 'Notizen' as was, r.id as uid, count(*)::int as n from notes n join real r on r.id=n.user_id where n.deleted_at is null group by r.id
  union all select 14 as pos, 'Eigene Emojis' as was, r.id as uid, count(*)::int as n from custom_emojis e join real r on r.id=e.created_by where true group by r.id
  )
  select jsonb_build_object(
    'heute', (now() at time zone 'Europe/Berlin')::date,
    'aktivitaet', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.tag) from (
        select (e.t at time zone 'Europe/Berlin')::date as tag, r.id, r.ich,
          count(*) filter (where art='szenen')::int as szenen, count(*) filter (where art='charchat')::int as charchat,
          count(*) filter (where art='redchat')::int as redchat, count(*) filter (where art='beitraege')::int as beitraege,
          count(*) filter (where art='wiki')::int as wiki
        from ev e join real r on r.id=e.uid group by 1,2,3
      ) a), '[]'::jsonb),
    'besuche', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.tag) from (
        select ad.day as tag, r.id, r.ich, ad.pings*5 as minuten from activity_days ad join real r on r.id=ad.user_id
      ) a), '[]'::jsonb),
    'konten', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.seit, a.konto) from (
        select r.id, r.konto, r.ich, (r.created_at at time zone 'Europe/Berlin')::date as seit, (r.last_seen_at at time zone 'Europe/Berlin')::date as zuletzt,
          (select count(*)::int from characters c where c.owner_id=r.id and c.deleted_at is null and not coalesce(c.is_npc,false) and (c.world_id is null or c.world_id not in (select id from demo))) as charaktere,
          (select count(*)::int from world_members m where m.user_id=r.id and m.world_id not in (select id from demo)) as welten
        from real r
      ) a), '[]'::jsonb),
    'welten', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.welt, a.id) from (
        select w.id as welt_id, w.name as welt, pr.uid as id,
          exists(select 1 from world_members m where m.world_id=w.id and m.user_id=pr.uid) as mitglied,
          (select count(*)::int from characters c where c.world_id=w.id and c.owner_id=pr.uid and c.deleted_at is null and not coalesce(c.is_npc,false)) as charaktere,
          (select count(*)::int from story_posts s join characters c on c.id=s.character_id where s.world_id=w.id and c.owner_id=pr.uid) as szenen,
          (select count(*)::int from e where e.world_id=w.id and e.uid=pr.uid) as eintraege,
          (select count(*)::int from e where e.world_id=w.id and e.uid=pr.uid and e.created_at > now()-interval '30 days') as eintraege30,
          (select (max(e.created_at) at time zone 'Europe/Berlin')::date from e where e.world_id=w.id and e.uid=pr.uid) as zuletzt
        from worlds w
        join lateral (
          select distinct x.uid from (
            select user_id as uid from world_members where world_id=w.id
            union select owner_id from characters where world_id=w.id and deleted_at is null and not coalesce(is_npc,false)
            union select uid from e where world_id=w.id
          ) x where x.uid in (select id from real)
        ) pr on true
        where w.id not in (select id from demo) and w.created_by in (select id from real)
      ) a), '[]'::jsonb),
    'wachstum', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.tag) from (
        select art, (t at time zone 'Europe/Berlin')::date as tag, uid as id, count(*)::int as n from n group by 1,2,3
      ) a), '[]'::jsonb),
    'bestand', coalesce((
      select jsonb_agg(jsonb_build_object('was', b.was, 'id', b.uid, 'n', b.n) order by b.pos, b.uid) from b
    ), '[]'::jsonb)
  ) into res;

  return res;
end;
$$;

revoke all on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;

-- Migration: Zitate im Wiki (gemeinsame Sammlung je Welt)
-- * wiki_quote_collections: frei benannte Sammlungen je Welt (z. B. „Liebeserklärungen“, „Drohungen“); alle in der Welt sehen sie.
-- * wiki_quotes: ein gespeichertes Zitat aus einer Szene (markierte Textstellen oder ganze Nachrichten). Der Wortlaut wird als Kopie (items)
--   mitgespeichert und bleibt lesbar, auch wenn das Original später geändert oder gelöscht wird. Nicht aus geheimen Szenen (prüft der Server).
-- Lesen: alle Mitglieder der Welt. Anlegen: wer im Wiki Seiten anlegen darf (world_allows 'wiki_create'). Ändern/Löschen: wer es angelegt hat oder Admin der Welt.

create table if not exists public.wiki_quote_collections (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  position integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists wiki_quote_collections_name_uidx on public.wiki_quote_collections (world_id, lower(name));

create table if not exists public.wiki_quotes (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds (id) on delete cascade,
  collection_id uuid not null references public.wiki_quote_collections (id) on delete cascade,
  story_post_id uuid references public.story_posts (id) on delete set null,
  scene_title text not null default '',
  entry_ids uuid[] not null default '{}',
  items jsonb not null default '[]'::jsonb,
  note text check (note is null or char_length(note) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists wiki_quotes_world_idx on public.wiki_quotes (world_id, created_at desc);
create index if not exists wiki_quotes_collection_idx on public.wiki_quotes (collection_id);

alter table public.wiki_quote_collections enable row level security;
alter table public.wiki_quotes enable row level security;

drop policy if exists wiki_quote_collections_select on public.wiki_quote_collections;
create policy wiki_quote_collections_select on public.wiki_quote_collections
  for select to authenticated using (public.is_world_member(world_id));

drop policy if exists wiki_quote_collections_insert on public.wiki_quote_collections;
create policy wiki_quote_collections_insert on public.wiki_quote_collections
  for insert to authenticated with check (created_by = (select auth.uid()) and public.world_allows(world_id, 'wiki_create'));

drop policy if exists wiki_quote_collections_update on public.wiki_quote_collections;
create policy wiki_quote_collections_update on public.wiki_quote_collections
  for update to authenticated
  using (created_by = (select auth.uid()) or public.is_world_admin(world_id))
  with check (created_by = (select auth.uid()) or public.is_world_admin(world_id));

drop policy if exists wiki_quote_collections_delete on public.wiki_quote_collections;
create policy wiki_quote_collections_delete on public.wiki_quote_collections
  for delete to authenticated using (created_by = (select auth.uid()) or public.is_world_admin(world_id));

drop policy if exists wiki_quotes_select on public.wiki_quotes;
create policy wiki_quotes_select on public.wiki_quotes
  for select to authenticated using (public.is_world_member(world_id));

drop policy if exists wiki_quotes_insert on public.wiki_quotes;
create policy wiki_quotes_insert on public.wiki_quotes
  for insert to authenticated with check (
    created_by = (select auth.uid())
    and public.world_allows(world_id, 'wiki_create')
    and exists (select 1 from public.wiki_quote_collections c where c.id = collection_id and c.world_id = wiki_quotes.world_id)
  );

drop policy if exists wiki_quotes_update on public.wiki_quotes;
create policy wiki_quotes_update on public.wiki_quotes
  for update to authenticated
  using (created_by = (select auth.uid()) or public.is_world_admin(world_id))
  with check (
    (created_by = (select auth.uid()) or public.is_world_admin(world_id))
    and exists (select 1 from public.wiki_quote_collections c where c.id = collection_id and c.world_id = wiki_quotes.world_id)
  );

drop policy if exists wiki_quotes_delete on public.wiki_quotes;
create policy wiki_quotes_delete on public.wiki_quotes
  for delete to authenticated using (created_by = (select auth.uid()) or public.is_world_admin(world_id));

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- Zauber-Vorlagen einer Welt (Name, Zweig, Stufe je Zauber) für Naturen mit Magie, zum Beispiel die Hexe.
-- null = die mitgelieferte Standardliste (14 Zauber im Stil von Vampire Diaries).
alter table public.worlds add column if not exists spell_config jsonb;

notify pgrst, 'reload schema';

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

-- Kampf mit fester Abwehr: Nur wer angreift, würfelt, und der Treffer steht sofort fest. Die Zustände des Ziels darf der Angreifer
-- nicht selbst schreiben (RLS), deshalb trägt diese Funktion „Verletzt“ ein. Nur für den eigenen, eben gewürfelten Angriff.
-- Die Stufen (combat_attacks.stages) rechnet der Server, Regeln: src/lib/combat.ts.
-- Rückgabe: neue Stufe von „Verletzt“ beim Ziel, „kampfunfaehig“ oder null (nichts geändert)
create or replace function public.combat_strike(p_entry uuid)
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
begin
  select * into a from public.combat_attacks where entry_id = p_entry for update;
  if not found or a.status <> 'open' or a.created_at < now() - interval '2 minutes' then return null; end if;
  if not exists (select 1 from public.characters c
      join public.story_posts s on s.id = a.story_post_id
      join public.characters t on t.id = a.target_id and t.world_id = s.world_id
      join public.story_entries e on e.id = a.entry_id and e.character_id = a.attacker_id and e.story_post_id = a.story_post_id and e.combat_kind = 'attack'
      where c.id = a.attacker_id and c.world_id = s.world_id and public.is_world_member(s.world_id)
        and (c.owner_id = auth.uid() or (c.is_npc and public.is_world_admin(s.world_id)))) then
    raise exception 'Nur wer angreift, darf den Treffer eintragen.';
  end if;
  update public.combat_rests set status = 'broken', resolved_at = now() where character_id = a.target_id and status = 'open';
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
revoke all on function public.combat_strike(uuid) from public, anon;
grant execute on function public.combat_strike(uuid) to authenticated;

-- Nur innerhalb der Datenbank aufrufbar (siehe send_notification). Steht am Ende, weil die
-- pauschale Freigabe weiter oben sonst wieder greift.
revoke execute on function public.create_notification(uuid, text, text, text, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Verstorbene Charaktere (16. Dezember 2026, migration_character_death.sql)
-- died_at gesetzt = verstorben (nicht mehr spielbar); death_info: Todestag (Weltkalender), Szene, Umstände, nach Wiederbeleben „returned“
-- ---------------------------------------------------------------------------
alter table public.characters add column if not exists died_at timestamptz;
alter table public.characters add column if not exists death_info jsonb;
do $$ begin
  alter table public.characters add constraint characters_death_info_size check (death_info is null or (jsonb_typeof(death_info) = 'object' and pg_column_size(death_info) <= 4000));
exception when duplicate_object then null; end $$;

-- ============================================================
-- Ankündigung in einer Szene (16. Dezember 2026, migration_scene_announcement.sql)
-- ============================================================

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

