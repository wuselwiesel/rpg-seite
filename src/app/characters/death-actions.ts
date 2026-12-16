"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { parseDeathInfo, type DeathInfo } from "@/lib/character-death";

export type DeathInput = { date: string; storyId: string; note: string };

function refresh(characterId: string, worldId: string) {
  revalidatePath(`/characters/${characterId}`);
  revalidatePath(`/characters/${characterId}/chabo`);
  revalidatePath("/characters");
  revalidatePath("/story/charaktere");
  revalidatePath("/wiki/figuren");
  revalidatePath(`/worlds/${worldId}/charaktere`);
}

// Als verstorben kennzeichnen oder die Angaben dazu ändern. Darf, wer den Charakter bearbeiten darf (Policies der Charaktere).
export async function markCharacterDead(characterId: string, input: DeathInput): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { data: current } = await supabase.from("characters").select("world_id, died_at").eq("id", characterId).maybeSingle<{ world_id: string; died_at: string | null }>();
  if (!current) return "Charakter nicht gefunden.";

  // Titel der Szene aus der Datenbank, nur aus derselben Welt
  let storyTitle = "";
  if (input.storyId) {
    const { data: story } = await supabase.from("story_posts").select("title, world_id").eq("id", input.storyId).maybeSingle<{ title: string; world_id: string }>();
    if (story?.world_id === current.world_id) storyTitle = story.title;
  }
  const info: DeathInfo | null = parseDeathInfo({ date: input.date, note: input.note, storyId: storyTitle ? input.storyId : "", storyTitle });
  const { data, error } = await supabase
    .from("characters")
    .update({ died_at: current.died_at ?? new Date().toISOString(), death_info: info, availability: null, presence_online: false })
    .eq("id", characterId)
    .select("id");
  if (error) return error.message;
  if (!data?.length) return "Das darf nur, wer den Charakter bearbeiten darf.";
  refresh(characterId, current.world_id);
  return null;
}

// Wiederbeleben: wieder spielbar, der Tod bleibt als Vergangenheit in den Angaben stehen
export async function reviveCharacter(characterId: string, returned: string): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { data: current } = await supabase.from("characters").select("world_id, death_info").eq("id", characterId).maybeSingle<{ world_id: string; death_info: unknown }>();
  if (!current) return "Charakter nicht gefunden.";
  const info = parseDeathInfo({ ...(parseDeathInfo(current.death_info) ?? {}), revived: true, returned });
  const { data, error } = await supabase.from("characters").update({ died_at: null, death_info: info }).eq("id", characterId).select("id");
  if (error) return error.message;
  if (!data?.length) return "Das darf nur, wer den Charakter bearbeiten darf.";
  refresh(characterId, current.world_id);
  return null;
}
