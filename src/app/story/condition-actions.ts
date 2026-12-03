"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isCondition } from "@/lib/dice-conditions";

// Wer was darf, regelt die Datenbank (character_conditions): eigene Charaktere, bei NPCs auch die Admins der Welt.
const DENIED = "Den Zustand kannst du bei diesem Charakter nicht ändern.";

export async function setCharacterCondition(storyPostId: string, characterId: string, conditionId: string, level: string): Promise<string | null> {
  if (!isCondition(conditionId, level)) return "Unbekannter Zustand.";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { error } = await supabase.from("character_conditions").upsert({ character_id: characterId, condition_id: conditionId, level }, { onConflict: "character_id,condition_id" });
  if (error) return error.code === "42501" ? DENIED : "Zustand konnte nicht gespeichert werden.";
  revalidatePath(`/story/${storyPostId}`);
  return null;
}

export async function removeCharacterCondition(storyPostId: string, characterId: string, conditionId: string): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { error, count } = await supabase.from("character_conditions").delete({ count: "exact" }).eq("character_id", characterId).eq("condition_id", conditionId);
  if (error) return "Zustand konnte nicht entfernt werden.";
  if (!count) return DENIED;
  revalidatePath(`/story/${storyPostId}`);
  return null;
}
