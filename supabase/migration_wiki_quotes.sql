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
