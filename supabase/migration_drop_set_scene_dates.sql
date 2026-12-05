-- set_scene_dates war seit set_scene_meta ungenutzt und prüfte bei geheimen Szenen nicht, wer sie sehen darf.
-- Datum, Ort und Zeit einer Szene setzt nur noch set_scene_meta.
drop function if exists public.set_scene_dates(uuid, integer, smallint, smallint, integer, smallint, smallint);
notify pgrst, 'reload schema';
