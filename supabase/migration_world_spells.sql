-- Zauber-Vorlagen einer Welt (Name, Zweig, Stufe je Zauber) für Naturen mit Magie, zum Beispiel die Hexe.
-- null = die mitgelieferte Standardliste (14 Zauber im Stil von Vampire Diaries).
alter table public.worlds add column if not exists spell_config jsonb;

notify pgrst, 'reload schema';
