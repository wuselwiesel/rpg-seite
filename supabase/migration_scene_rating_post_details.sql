-- Der Redaktions-Beitrag „Szene abgeschlossen“ wird so ausführlich wie die Ansicht in der Szene: Sterne-Durchschnitt,
-- Zahlen (Nachrichten, Wörter, Würfe, Zeitraum), wer wie oft zu Wort kam und jede Bewertung mit Namen und Text.
-- Verborgene Profile erscheinen nur unter ihrer Bezeichnung, geheime Würfe zählen nicht, geheime Szenen lassen sich
-- weiterhin gar nicht posten. Ersetzt nur die Textfunktion aus migration_scene_rating_post.sql (Rechte bleiben bestehen).

create or replace function public.scene_rating_post_html(p_story_post_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
with scene as (
  select * from public.story_posts where id = p_story_post_id
),
msg as (
  select s.id, s.character_id as speaker, 'entry'::text as kind, s.content, s.created_at, null::text as roll_label, false as secret
  from scene s
  union all
  select e.id, coalesce(e.character_id, e.mask_id), coalesce(e.kind, 'entry'), e.content, e.created_at, e.roll_label, coalesce(e.roll_secret, false)
  from public.story_entries e
  where e.story_post_id = p_story_post_id and coalesce(e.kind, 'entry') <> 'chapter'
),
totals as (
  select
    count(*) filter (where roll_label is null) as messages,
    coalesce(sum(coalesce(array_length(regexp_split_to_array(nullif(trim(regexp_replace(content, '<[^>]*>', ' ', 'g')), ''), '\s+'), 1), 0))
      filter (where roll_label is null), 0) as words,
    count(*) filter (where roll_label is not null and not secret) as rolls,
    to_char(min(created_at) at time zone 'Europe/Berlin', 'DD.MM.YYYY') as first_day,
    to_char(max(created_at) at time zone 'Europe/Berlin', 'DD.MM.YYYY') as last_day
  from msg
),
-- Wer kommt in welcher Nachricht zu Wort; gebündelte Nachrichten zählen für jede Stimme darin einmal
said as (
  select m.id, replace(replace(replace(replace(seg[1], '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&amp;', '&') as name
  from msg m
  cross join lateral regexp_matches(m.content, '<div[^>]*data-type="segment"[^>]*data-name="([^"]*)"', 'g') as seg
  where m.roll_label is null
  union
  select m.id, case when m.kind = 'narrator' then 'Erzähler:in' else coalesce(c.name, k.label, 'Erzähler:in') end
  from msg m
  left join public.characters c on c.id = m.speaker
  left join public.scene_masks k on k.id = m.speaker
  where m.roll_label is null and position('data-type="segment"' in m.content) = 0
),
voices as (
  select name, count(*) as n from said where name <> '' group by name
),
rated as (
  select count(*) as n, avg(stars) as avg from public.scene_ratings where story_post_id = p_story_post_id
),
reviews as (
  select string_agg(
    '<p><strong>' || public.scene_session_html_escape(coalesce(nullif(p.nickname, ''), p.username, 'Jemand')) || '</strong> '
    || repeat('★', r.stars) || repeat('☆', 5 - r.stars)
    -- scene_session_html_escape macht aus null einen leeren Text, deshalb die Prüfung davor
    || case when coalesce(r.liked, '') <> '' then '<br><em>Gefiel:</em> ' || replace(public.scene_session_html_escape(replace(r.liked, chr(13), '')), chr(10), '<br>') else '' end
    || case when coalesce(r.disliked, '') <> '' then '<br><em>Weniger:</em> ' || replace(public.scene_session_html_escape(replace(r.disliked, chr(13), '')), chr(10), '<br>') else '' end
    || '</p>',
    '' order by r.created_at) as html
  from public.scene_ratings r
  left join public.profiles p on p.id = r.user_id
  where r.story_post_id = p_story_post_id
)
select
  '<p><strong>Szene abgeschlossen: „' || public.scene_session_html_escape(s.title) || '“</strong></p>'
  || case when rated.n > 0 then
       '<p>Bewertung: ' || repeat('★', round(rated.avg)::int) || repeat('☆', 5 - round(rated.avg)::int)
       || ' Ø ' || replace(round(rated.avg, 1)::text, '.', ',') || ' von 5 (' || rated.n::text || case when rated.n = 1 then ' Bewertung' else ' Bewertungen' end || ')</p>'
     else '<p>Noch keine Bewertung.</p>' end
  || '<p>' || totals.messages::text || case when totals.messages = 1 then ' Nachricht' else ' Nachrichten' end
  || ' · ' || replace(to_char(totals.words, 'FM999,999,990'), ',', '.') || case when totals.words = 1 then ' Wort' else ' Wörter' end
  || case when totals.rolls > 0 then ' · ' || totals.rolls::text || case when totals.rolls = 1 then ' Wurf' else ' Würfe' end else '' end
  || '<br>' || case when totals.first_day = totals.last_day then 'am ' || totals.first_day else 'vom ' || totals.first_day || ' bis ' || totals.last_day end
  || '</p>'
  || coalesce((
       select '<p><strong>Wer wie oft zu Wort kam</strong></p><ul>'
         || string_agg('<li>' || public.scene_session_html_escape(v.name) || ': ' || v.n::text || '</li>', '' order by v.n desc, v.name)
         || '</ul>'
       from voices v
     ), '')
  || coalesce(reviews.html, '')
from scene s, totals, rated, reviews;
$$;
