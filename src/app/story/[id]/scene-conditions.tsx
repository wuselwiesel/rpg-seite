import { createClient } from "@/lib/supabase/server";
import type { StoredCondition } from "@/lib/dice-conditions";
import { natureStateOf } from "@/lib/nature-stages";
import { restLeft } from "@/lib/combat";
import { parseAvailability } from "@/lib/availability";
import { ConditionStrip, type ConditionCharacter, type RuneChoice } from "./condition-strip";

// Zustände der Charaktere dieser Szene: lädt selbst, was dafür nötig ist
export async function SceneConditions({
  characterIds,
  ownIds,
  activeId,
  diceEnabled,
  storyPostId,
  combat = false,
  statusEnabled = true,
  sceneLocation = null,
}: {
  // Alle, die in der Szene vorkommen (geschrieben oder „Mit dabei“)
  characterIds: string[];
  // Eigene Charaktere (auch eigene NPCs): bei ihnen darf man ändern
  ownIds: string[];
  activeId: string | null;
  diceEnabled: boolean;
  storyPostId: string;
  combat?: boolean;
  // Status-Zeile aus dem Profil (in manchen Welten abgeschaltet)
  statusEnabled?: boolean;
  // Ort der Szene: lässt sich im Steckbrief mit einem Tipp als Aufenthalt übernehmen
  sceneLocation?: string | null;
}) {
  const ids = [...new Set([...ownIds, ...characterIds])];
  if (!ids.length) return null;
  const supabase = await createClient();
  const [{ data: rows, error }, { data: characters }, { data: sheets }] = await Promise.all([
    supabase.from("character_conditions").select("character_id, condition_id, level").in("character_id", ids).returns<(StoredCondition & { character_id: string })[]>(),
    supabase
      .from("characters")
      .select("id, name, avatar_url, banner_url, location, availability, status_text")
      .in("id", ids)
      .is("deleted_at", null)
      .order("name")
      .returns<{ id: string; name: string; avatar_url: string | null; location: string | null; availability: string | null; status_text: string | null; banner_url: string | null }[]>(),
    // Natur samt Status und Rang: bei Vollmond und Blutdurst wirken sie anders
    supabase
      .from("character_sheets")
      .select("character_id, race:data->>race, natureStatus:data->>natureStatus, natureRank:data->>natureRank, natureMaster:data->>natureMaster")
      .in("character_id", ids)
      .returns<{ character_id: string; race: string | null; natureStatus: string | null; natureRank: string | null; natureMaster: string | null }[]>(),
  ]);
  if (error) return null;
  // Kampf: laufende Erholungen und wie viele geschriebene Nachrichten noch fehlen
  const { data: rests } = await supabase.from("combat_rests").select("character_id, story_post_id, needed, created_at").in("character_id", ids).eq("status", "open").returns<{ character_id: string; story_post_id: string; needed: number; created_at: string }[]>();
  const restInfo = new Map<string, { left: number; here: boolean }>();
  for (const r of rests ?? []) {
    const here = r.story_post_id === storyPostId;
    const written = here
      ? ((
          await supabase
            .from("story_entries")
            .select("id", { count: "exact", head: true })
            .eq("story_post_id", storyPostId)
            .gt("created_at", r.created_at)
            .is("roll_label", null)
            .is("combat_kind", null)
            .or("kind.is.null,kind.neq.chapter")
        ).count ?? 0)
      : 0;
    restInfo.set(r.character_id, { left: restLeft(r.needed, written), here });
  }
  const list: ConditionCharacter[] = (characters ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    avatarUrl: c.avatar_url,
    own: ownIds.includes(c.id),
    conditions: (rows ?? []).filter((r) => r.character_id === c.id),
    nature: natureStateOf(sheets?.find((s) => s.character_id === c.id)),
    rest: restInfo.get(c.id) ?? null,
    inScene: characterIds.includes(c.id),
    location: c.location,
    availability: parseAvailability(c.availability),
    status: statusEnabled ? c.status_text?.trim() || null : null,
    banner: c.banner_url,

  }));
  // Rune: Gebundene in der Szene, deren Meister ein eigener Charakter ist
  const runes: RuneChoice[] = (sheets ?? [])
    .filter((s) => s.race === "blgeb" && s.natureMaster && ownIds.includes(s.natureMaster) && s.character_id !== s.natureMaster)
    .flatMap((s) => {
      const bound = list.find((c) => c.id === s.character_id);
      const master = list.find((c) => c.id === s.natureMaster);
      return bound && master ? [{ boundId: bound.id, boundName: bound.name, masterName: master.name, active: bound.conditions.some((x) => x.condition_id === "rune") }] : [];
    });
  return <ConditionStrip characters={list} activeId={activeId} diceEnabled={diceEnabled} storyPostId={storyPostId} runes={runes} combat={combat} sceneLocation={sceneLocation} />;
}
