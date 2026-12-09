"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { MAX_SPELL_NAME, branchOf, type BranchId, type SpellLevel } from "@/lib/magic";
import { ensureSpellPages, worldSpellTemplates } from "@/lib/spell-wiki-server";

// Eigene Wiki-Seite zu einem Zauber im Charakterbogen anlegen, falls es noch keine gibt (nur für die Besitzer:in des Charakters)
export async function ensureSpellPage(characterId: string, rawName: string, branch: string, level: number): Promise<boolean> {
  const name = String(rawName ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_SPELL_NAME);
  if (name.length < 2 || !branchOf(branch) || !Number.isInteger(level) || level < 1 || level > 4) return false;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data: character } = await supabase.from("characters").select("world_id, owner_id").eq("id", characterId).maybeSingle<{ world_id: string; owner_id: string }>();
  if (!character || character.owner_id !== user.id) return false;
  const made = await ensureSpellPages(supabase, user.id, character.world_id, [{ name, branch: branch as BranchId, level: level as SpellLevel }]);
  if (made > 0) revalidatePath("/wiki", "layout");
  return made > 0;
}

// Alle Zauber-Vorlagen der Welt als Wiki-Seiten anlegen, soweit sie fehlen (wird beim Öffnen der Magie einer Hexe und beim Speichern der Welt aufgerufen)
export async function ensureWorldSpellPages(characterId: string): Promise<boolean> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data: character } = await supabase.from("characters").select("world_id, owner_id").eq("id", characterId).maybeSingle<{ world_id: string; owner_id: string }>();
  if (!character || character.owner_id !== user.id) return false;
  const made = await ensureSpellPages(supabase, user.id, character.world_id, await worldSpellTemplates(supabase, character.world_id));
  if (made > 0) revalidatePath("/wiki", "layout");
  return made > 0;
}
