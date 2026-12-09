import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_SPELL_TEMPLATES, parseSpellConfig, type SpellTemplate } from "@/lib/magic";
import { DEFAULT_NATURES, parseNatureConfig } from "@/lib/natures";
import { SPELL_FOLDER_NAME, SPELL_TAG, spellPage } from "@/lib/spell-wiki";

const key = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();

// Ordner „Magie“: dort, wo schon Zauber-Seiten liegen; sonst ein Ordner dieses Namens auf oberster Ebene; sonst neu.
// Darf die Person keinen Ordner anlegen, kommt die Seite ohne Ordner ins Wiki (null).
async function spellFolderId(supabase: SupabaseClient, worldId: string, userId: string): Promise<string | null> {
  const { data: page } = await supabase.from("wiki_pages").select("folder_id").eq("world_id", worldId).contains("tags", [SPELL_TAG]).not("folder_id", "is", null).limit(1).maybeSingle<{ folder_id: string }>();
  if (page?.folder_id) return page.folder_id;
  const { data: folder } = await supabase.from("wiki_folders").select("id").eq("world_id", worldId).is("parent_id", null).ilike("name", SPELL_FOLDER_NAME).limit(1).maybeSingle<{ id: string }>();
  if (folder) return folder.id;
  const { data: created } = await supabase.from("wiki_folders").insert({ world_id: worldId, parent_id: null, name: SPELL_FOLDER_NAME, created_by: userId, icon: "✨", color: "plum" }).select("id").maybeSingle<{ id: string }>();
  return created?.id ?? null;
}

// Legt zu jedem Zauber, der noch keine Seite hat, eine an (Titel ohne Beachtung der Schreibweise). Fehler bei den Rechten werden
// verschluckt: Der Zauber im Bogen funktioniert auch ohne Wiki-Seite.
export async function ensureSpellPages(supabase: SupabaseClient, userId: string, worldId: string, spells: SpellTemplate[]): Promise<number> {
  const wanted = spells.filter((s) => key(s.name).length >= 2);
  if (wanted.length === 0) return 0;
  const { data: existing } = await supabase.from("wiki_pages").select("title").eq("world_id", worldId).contains("tags", [SPELL_TAG]);
  const have = new Set((existing ?? []).map((p: { title: string }) => key(p.title)));
  const missing: SpellTemplate[] = [];
  for (const s of wanted) {
    if (have.has(key(s.name))) continue;
    have.add(key(s.name));
    missing.push(s);
  }
  if (missing.length === 0) return 0;
  const folderId = await spellFolderId(supabase, worldId, userId);
  const rows = missing.map((s) => ({ ...spellPage(s), world_id: worldId, category: "sonstiges", folder_id: folderId, created_by: userId }));
  const { error } = await supabase.from("wiki_pages").insert(rows);
  return error ? 0 : rows.length;
}

// Die Zauber-Vorlagen einer Welt, wenn sie Naturen mit Magie hat; sonst keine
export async function worldSpellTemplates(supabase: SupabaseClient, worldId: string): Promise<SpellTemplate[]> {
  const { data } = await supabase.from("worlds").select("nature_config, spell_config").eq("id", worldId).maybeSingle<{ nature_config: unknown; spell_config: unknown }>();
  if (!data) return [];
  const natures = data.nature_config != null ? parseNatureConfig(data.nature_config) : DEFAULT_NATURES;
  if (!natures.some((n) => n.magic)) return [];
  return data.spell_config != null ? parseSpellConfig(data.spell_config) : DEFAULT_SPELL_TEMPLATES;
}
