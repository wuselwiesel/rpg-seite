import type { SupabaseClient } from "@supabase/supabase-js";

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
