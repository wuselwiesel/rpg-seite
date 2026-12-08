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
