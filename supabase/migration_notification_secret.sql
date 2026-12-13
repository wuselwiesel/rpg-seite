-- Migration: Benachrichtigungen nur noch über den Server (Teil 1 von 2, vor dem Ausliefern ausführen)
-- create_notification und notify_scene_mask nahmen von jedem Mitglied Absender, Text und Link an, und
-- get_notification_prefs zeigte fremde Ruhezeiten und Stummschaltungen. Die neuen Funktionen verlangen
-- das Server-Geheimnis (CRON_SECRET, in der Datenbank app_secrets 'cron').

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

create or replace function public.send_scene_mask_notification(
  p_secret text,
  p_mask uuid,
  p_type text,
  p_actor_name text,
  p_actor_avatar_url text,
  p_message text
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
  perform public.notify_scene_mask(p_mask, p_type, p_actor_name, p_actor_avatar_url, p_message);
end;
$$;

revoke all on function public.send_scene_mask_notification(text, uuid, text, text, text, text) from public, anon;
grant execute on function public.send_scene_mask_notification(text, uuid, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
