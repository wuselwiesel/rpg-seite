"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { BRANCH_COLORS, BRANCH_NAME_MAX, type SceneBranch } from "@/lib/scene-branch";

// Neuen Strang in einer Szene anlegen; wer die Szene sehen und darin schreiben darf, regelt die Datenbank (RLS).
export async function createSceneBranch(storyPostId: string, name: string, color: string, fromEntryId: string | null = null): Promise<{ error: string } | { branch: SceneBranch }> {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) return { error: "Bitte einen Namen angeben." };
  if (clean.length > BRANCH_NAME_MAX) return { error: `Der Name darf höchstens ${BRANCH_NAME_MAX} Zeichen haben.` };
  if (!(BRANCH_COLORS as readonly string[]).includes(color)) return { error: "Ungültige Farbe." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };

  // Abzweigpunkt: nur ein Beitrag dieser Szene
  let from: string | null = null;
  if (fromEntryId) {
    if (!/^[0-9a-f-]{36}$/i.test(fromEntryId)) return { error: "Beitrag nicht gefunden." };
    const { data: entry } = await supabase.from("story_entries").select("id").eq("id", fromEntryId).eq("story_post_id", storyPostId).maybeSingle();
    from = entry?.id ?? null;
  }

  const { data, error } = await supabase
    .from("scene_branches")
    .insert({ story_post_id: storyPostId, name: clean, color, from_entry_id: from })
    .select("id, name, color, from_entry_id")
    .single<SceneBranch>();
  if (error) return { error: error.code === "23505" ? "Diesen Strang gibt es schon." : "Strang konnte nicht angelegt werden." };

  revalidatePath(`/story/${storyPostId}`);
  return { branch: data };
}

// Umbenennen und Löschen darf nur die Besitzer:in der Szene (RLS); eine Änderung, die nichts trifft, wird als Fehler gemeldet.
export async function renameSceneBranch(storyPostId: string, branchId: string, name: string): Promise<{ error: string } | { branch: SceneBranch }> {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) return { error: "Bitte einen Namen angeben." };
  if (clean.length > BRANCH_NAME_MAX) return { error: `Der Name darf höchstens ${BRANCH_NAME_MAX} Zeichen haben.` };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };

  const { data, error } = await supabase
    .from("scene_branches")
    .update({ name: clean })
    .eq("id", branchId)
    .eq("story_post_id", storyPostId)
    .select("id, name, color")
    .maybeSingle<SceneBranch>();
  if (error) return { error: error.code === "23505" ? "Diesen Strang gibt es schon." : "Strang konnte nicht umbenannt werden." };
  if (!data) return { error: "Nur die Besitzer:in der Szene darf Stränge umbenennen." };

  revalidatePath(`/story/${storyPostId}`);
  return { branch: data };
}

export async function deleteSceneBranch(storyPostId: string, branchId: string): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";

  const { data, error } = await supabase.from("scene_branches").delete().eq("id", branchId).eq("story_post_id", storyPostId).select("id");
  if (error) return "Strang konnte nicht gelöscht werden.";
  if (!data || data.length === 0) return "Nur die Besitzer:in der Szene darf Stränge löschen.";

  revalidatePath(`/story/${storyPostId}`);
  return null;
}

// Hauptstrang umbenennen (leer = wieder der Standardname); darf, wer die Szene ändern darf (RLS), eine Änderung ohne Treffer wird gemeldet.
export async function renameMainBranch(storyPostId: string, name: string): Promise<{ error: string } | { name: string | null }> {
  const clean = name.trim().replace(/\s+/g, " ");
  if (clean.length > BRANCH_NAME_MAX) return { error: `Der Name darf höchstens ${BRANCH_NAME_MAX} Zeichen haben.` };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };

  const { data, error } = await supabase.from("story_posts").update({ main_branch_name: clean || null }).eq("id", storyPostId).select("id");
  if (error) return { error: "Name konnte nicht geändert werden." };
  if (!data || data.length === 0) return { error: "Nur die Besitzer:in der Szene darf den Hauptstrang umbenennen." };

  revalidatePath(`/story/${storyPostId}`);
  return { name: clean || null };
}
