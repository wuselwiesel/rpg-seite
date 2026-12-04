import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { OwnMask, SceneMask } from "./scene-mask";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Die eigenen Schreibprofile dieser Szene (die Datenbank liefert nur die eigenen Zuordnungen)
export async function getOwnMasks(supabase: Supabase, storyPostId: string): Promise<OwnMask[]> {
  const { data } = await supabase
    .from("scene_mask_owners")
    .select("character_id, scene_masks!scene_mask_owners_mask_id_fkey(id, label, color)")
    .eq("story_post_id", storyPostId)
    .returns<{ character_id: string; scene_masks: SceneMask | null }[]>();
  return (data ?? []).flatMap((r) => (r.scene_masks ? [{ ...r.scene_masks, characterId: r.character_id }] : []));
}

export async function getWriterMask(supabase: Supabase, storyPostId: string, characterId: string): Promise<OwnMask | null> {
  return (await getOwnMasks(supabase, storyPostId)).find((m) => m.characterId === characterId) ?? null;
}

// Alle eigenen Profile über alle Szenen: Kennungen und Szenen (für „Du bist dran“ und „Mitgespielt“)
export async function getMyMaskIds(supabase: Supabase, userId: string): Promise<{ maskIds: string[]; storyIds: string[] }> {
  const { data } = await supabase.from("scene_mask_owners").select("mask_id, story_post_id").eq("owner_id", userId);
  return { maskIds: (data ?? []).map((r) => r.mask_id as string), storyIds: (data ?? []).map((r) => r.story_post_id as string) };
}
