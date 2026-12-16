-- Verstorbene Charaktere: died_at gesetzt = verstorben (nicht mehr spielbar, eigene Liste).
-- death_info hält die Angaben dazu: Todestag im Weltkalender (Text), Szene, Umstände; bleibt nach dem Wiederbeleben als Vergangenheit stehen.
-- Setzen dürfen das alle, die den Charakter bearbeiten dürfen (bestehende Update-Policies der Charaktere).
alter table public.characters add column if not exists died_at timestamptz;
alter table public.characters add column if not exists death_info jsonb;
do $$ begin
  alter table public.characters add constraint characters_death_info_size check (death_info is null or (jsonb_typeof(death_info) = 'object' and pg_column_size(death_info) <= 4000));
exception when duplicate_object then null; end $$;

notify pgrst, 'reload schema';
