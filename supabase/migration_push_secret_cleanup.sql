-- Migration: Push-Abos nur noch für den Server (Teil 2 von 2)
-- Erst ausführen, wenn der neue Code ausgeliefert ist und Push-Meldungen ankommen.
-- Erst dieser Schritt schließt die Lücke.

drop function if exists public.get_push_subscriptions(uuid);
drop function if exists public.delete_stale_push_subscription(text);

notify pgrst, 'reload schema';
