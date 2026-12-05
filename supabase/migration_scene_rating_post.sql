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
