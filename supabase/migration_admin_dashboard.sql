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

notify pgrst, 'reload schema';
