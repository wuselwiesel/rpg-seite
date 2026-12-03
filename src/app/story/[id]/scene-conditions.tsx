import { createClient } from "@/lib/supabase/server";
import type { StoredCondition } from "@/lib/dice-conditions";
import { ConditionStrip, type ConditionCharacter } from "./condition-strip";

// Zustände der Charaktere dieser Szene: lädt selbst, was dafür nötig ist
export async function SceneConditions({
  storyPostId,
  characterIds,
  ownIds,
  activeId,
  diceEnabled,
}: {
  storyPostId: string;
  // Alle, die in der Szene vorkommen (geschrieben oder „Mit dabei“)
  characterIds: string[];
  // Eigene Charaktere (auch eigene NPCs): bei ihnen darf man ändern
  ownIds: string[];
  activeId: string | null;
  diceEnabled: boolean;
}) {
  const ids = [...new Set([...ownIds, ...characterIds])];
  if (!ids.length) return null;
  const supabase = await createClient();
  const [{ data: rows, error }, { data: characters }] = await Promise.all([
    supabase.from("character_conditions").select("character_id, condition_id, level").in("character_id", ids).returns<(StoredCondition & { character_id: string })[]>(),
    supabase.from("characters").select("id, name, avatar_url").in("id", ids).is("deleted_at", null).order("name").returns<{ id: string; name: string; avatar_url: string | null }[]>(),
  ]);
  if (error) return null;
  const list: ConditionCharacter[] = (characters ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    avatarUrl: c.avatar_url,
    own: ownIds.includes(c.id),
    conditions: (rows ?? []).filter((r) => r.character_id === c.id),
  }));
  return <ConditionStrip storyPostId={storyPostId} characters={list} activeId={activeId} diceEnabled={diceEnabled} />;
}
