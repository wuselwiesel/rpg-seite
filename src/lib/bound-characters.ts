import type { SupabaseClient } from "@supabase/supabase-js";
import { natureStateOf } from "@/lib/nature-stages";

// Der Blutadel einer Welt: nur er kann Meister eines Gebundenen sein, sein Rang gibt die Macht des Meisters
export type BloodMaster = { id: string; name: string; rank: string };
export async function getBloodMasters(supabase: SupabaseClient, worldId: string): Promise<BloodMaster[]> {
  const { data } = await supabase
    .from("character_sheets")
    .select("data, characters!inner(id, name, world_id, deleted_at)")
    .eq("characters.world_id", worldId)
    .is("characters.deleted_at", null)
    .eq("data->>race", "bladel");
  type Row = { data: unknown; characters: { id: string; name: string } | { id: string; name: string }[] };
  return ((data ?? []) as unknown as Row[])
    .map((r) => {
      const c = Array.isArray(r.characters) ? r.characters[0] : r.characters;
      return c ? { id: c.id, name: c.name, rank: natureStateOf(r.data).rank } : null;
    })
    .filter((c): c is BloodMaster => !!c)
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}

// Gebundene Vampire, deren Bogen diesen Charakter als Meister nennt (Feld natureMaster, Natur „blgeb“)
export async function getBoundCharacters(supabase: SupabaseClient, masterId: string): Promise<{ id: string; name: string }[]> {
  const { data } = await supabase
    .from("character_sheets")
    .select("character_id, characters!inner(id, name)")
    .eq("data->>natureMaster", masterId)
    .eq("data->>race", "blgeb");
  return ((data ?? []) as unknown as { characters: { id: string; name: string } | { id: string; name: string }[] }[])
    .map((r) => (Array.isArray(r.characters) ? r.characters[0] : r.characters))
    .filter((c): c is { id: string; name: string } => !!c)
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}
