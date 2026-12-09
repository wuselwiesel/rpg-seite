import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_SPELL_TEMPLATES, parseSpellConfig, type SpellTemplate } from "@/lib/magic";

// Zauber-Vorlagen einer Welt (Standardliste, solange die Besitzer:in sie nicht angepasst hat).
// Fehlt die Spalte noch (Datenbank nicht umgestellt), gilt ebenfalls die Standardliste.
export const getWorldSpells = cache(async (worldId: string): Promise<SpellTemplate[]> => {
  const supabase = await createClient();
  const { data } = await supabase.from("worlds").select("spell_config").eq("id", worldId).maybeSingle<{ spell_config: unknown }>();
  return data?.spell_config != null ? parseSpellConfig(data.spell_config) : DEFAULT_SPELL_TEMPLATES;
});
