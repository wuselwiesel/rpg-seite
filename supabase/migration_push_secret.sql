-- Migration: Push-Abos nur noch für den Server (Teil 1 von 2, vor dem Ausliefern ausführen)
-- get_push_subscriptions und delete_stale_push_subscription prüften nicht, wer fragt: Jedes Mitglied
-- konnte damit fremde Abos samt Schlüsseln lesen und löschen. Die neuen Funktionen verlangen ein
-- Geheimnis, das nur der Server kennt: dasselbe wie bei der Anmeldung per Benutzername (Umgebungs-
-- variable CRON_SECRET, in der Datenbank app_secrets 'cron'). Nichts Neues einzutragen.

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

notify pgrst, 'reload schema';
