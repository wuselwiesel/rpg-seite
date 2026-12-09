-- Dashboard für App-Admins: alle Zahlen als ein JSON (nur Aggregate, Kontonamen und Weltnamen, nie Inhalte).
-- Testkonten (kind = 'test'), das offizielle Konto, das Papierkorb-Konto und die Übungswelt zählen nicht mit.
-- "ich" = Konto mit der Markierung 'admin'. Geschriebenes kommt aus den Tabellen mit created_at, Besuche aus activity_days.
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
    select s.world_id, r.ich, e.created_at from story_entries e
    join story_posts s on s.id=e.story_post_id join characters c on c.id=e.character_id join real r on r.id=c.owner_id
  ),
  n as (
    select 'konto' as art, created_at as t, ich from real
    union all select 'charakter', c.created_at, r.ich from characters c join real r on r.id=c.owner_id where c.deleted_at is null and not coalesce(c.is_npc,false) and (c.world_id is null or c.world_id not in (select id from demo))
    union all select 'welt', w.created_at, r.ich from worlds w join real r on r.id=w.created_by where w.id not in (select id from demo)
  ),
  b as (
select 1 as pos, 'Konten' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from real x join real r on r.id=x.id where true
  union all select 2 as pos, 'Welten' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from worlds w join real r on r.id=w.created_by where w.id not in (select id from demo)
  union all select 3 as pos, 'Charaktere' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from characters c join real r on r.id=c.owner_id where c.deleted_at is null and not coalesce(c.is_npc,false) and (c.world_id is null or c.world_id not in (select id from demo))
  union all select 4 as pos, 'NPCs' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from characters c join real r on r.id=c.owner_id where c.deleted_at is null and coalesce(c.is_npc,false) and (c.world_id is null or c.world_id not in (select id from demo))
  union all select 5 as pos, 'Szenen' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from story_posts s join characters c on c.id=s.character_id join real r on r.id=c.owner_id where s.world_id not in (select id from demo)
  union all select 6 as pos, 'Szenen-Einträge' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from story_entries e join story_posts s on s.id=e.story_post_id join characters c on c.id=e.character_id join real r on r.id=c.owner_id where s.world_id not in (select id from demo)
  union all select 7 as pos, 'Nachrichten in Charakter-Chats' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from messages m join characters c on c.id=m.character_id join real r on r.id=c.owner_id where (c.world_id is null or c.world_id not in (select id from demo))
  union all select 8 as pos, 'Nachrichten im Redaktions-Chat' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from account_messages m join real r on r.id=m.sender_id where true
  union all select 9 as pos, 'Beiträge' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from posts p join characters c on c.id=p.character_id join real r on r.id=c.owner_id where (c.world_id is null or c.world_id not in (select id from demo))
  union all select 10 as pos, 'Kommentare' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from comments k join characters c on c.id=k.character_id join real r on r.id=c.owner_id where (c.world_id is null or c.world_id not in (select id from demo))
  union all select 11 as pos, 'Redaktions-Beiträge' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from redaktion_posts p join real r on r.id=p.author_id where true
  union all select 12 as pos, 'Wiki-Seiten' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from wiki_pages w join real r on r.id=w.created_by where w.world_id not in (select id from demo)
  union all select 13 as pos, 'Notizen' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from notes n join real r on r.id=n.user_id where n.deleted_at is null
  union all select 14 as pos, 'Eigene Emojis' as was, count(*)::int as alle, count(*) filter (where not r.ich)::int as andere from custom_emojis e join real r on r.id=e.created_by where true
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
      select jsonb_agg(to_jsonb(a) order by a.welt) from (
        select w.name as welt,
          (select count(*)::int from world_members m join real r on r.id=m.user_id where m.world_id=w.id) as mitglieder,
          (select count(*)::int from world_members m join real r on r.id=m.user_id where m.world_id=w.id and not r.ich) as mitglieder_andere,
          (select count(*)::int from characters c join real r on r.id=c.owner_id where c.world_id=w.id and c.deleted_at is null and not coalesce(c.is_npc,false)) as charaktere,
          (select count(*)::int from characters c join real r on r.id=c.owner_id where c.world_id=w.id and c.deleted_at is null and not coalesce(c.is_npc,false) and not r.ich) as charaktere_andere,
          (select count(*)::int from story_posts s where s.world_id=w.id) as szenen,
          (select count(*)::int from e where e.world_id=w.id) as eintraege,
          (select count(*)::int from e where e.world_id=w.id and not e.ich) as eintraege_andere,
          (select count(*)::int from e where e.world_id=w.id and e.created_at > now()-interval '30 days') as eintraege30,
          (select count(*)::int from e where e.world_id=w.id and not e.ich and e.created_at > now()-interval '30 days') as eintraege30_andere,
          (select (max(e.created_at) at time zone 'Europe/Berlin')::date from e where e.world_id=w.id) as zuletzt,
          (select (max(e.created_at) at time zone 'Europe/Berlin')::date from e where e.world_id=w.id and not e.ich) as zuletzt_andere
        from worlds w where w.id not in (select id from demo) and w.created_by in (select id from real)
      ) a), '[]'::jsonb),
    'wachstum', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.tag) from (
        select art, (t at time zone 'Europe/Berlin')::date as tag, ich, count(*)::int as n from n group by 1,2,3
      ) a), '[]'::jsonb),
    'bestand', coalesce((
      select jsonb_agg(jsonb_build_object('was', b.was, 'alle', b.alle, 'andere', b.andere) order by b.pos) from b
    ), '[]'::jsonb)
  ) into res;

  return res;
end;
$$;

revoke all on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;

notify pgrst, 'reload schema';
