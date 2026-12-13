-- Migration: Benachrichtigungen nur noch über den Server (Teil 2 von 2)
-- Erst ausführen, wenn der neue Code ausgeliefert ist und Benachrichtigungen ankommen.
-- Erst dieser Schritt schließt die Lücke.

-- Bleiben bestehen, sind aber nur noch innerhalb der Datenbank erreichbar
revoke execute on function public.create_notification(uuid, text, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.notify_scene_mask(uuid, text, text, text, text) from public, anon, authenticated;

drop function if exists public.get_notification_prefs(uuid);

notify pgrst, 'reload schema';
