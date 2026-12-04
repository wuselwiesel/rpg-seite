// Verborgene Charaktere in Szenen: Beiträge laufen unter einem anonymen Schreibprofil (Bezeichnung + Farbe).
// In der Datenbank steht dann kein Charakter an der Zeile (supabase/migration_scene_masks.sql). Für die Oberfläche
// bekommt ein solcher Beitrag einen Platzhalter-Charakter, dessen Kennung mit „mask:“ beginnt.
import type { Character, StoryEntry } from "./types";

export type SceneMask = { id: string; label: string; color: string };
// Eigenes Profil: zu welchem Charakter es gehört (sieht nur die Besitzer:in)
export type OwnMask = SceneMask & { characterId: string };

export const MASK_COLORS = ["#a855f7", "#ef4444", "#f97316", "#d4a017", "#22c55e", "#14b8a6", "#3b82f6", "#ec4899", "#8b8b8b"] as const;

export const MASK_PREFIX = "mask:";
// Beiträge samt Charakter bzw. Schreibprofil laden
export const ENTRIES_SELECT =
  "*, characters!story_entries_character_id_fkey(*), roll_target_character:roll_target_character_id(name), " +
  "mask:scene_masks!story_entries_mask_id_fkey(id, label, color), roll_target_mask:scene_masks!story_entries_roll_target_mask_id_fkey(label)";

export const maskKey = (maskId: string) => `${MASK_PREFIX}${maskId}`;
export const isMaskKey = (id: string | null | undefined): boolean => !!id && id.startsWith(MASK_PREFIX);
export const maskIdFromKey = (key: string) => key.slice(MASK_PREFIX.length);
// Nur echte Charakter-Kennungen (für Datenbankabfragen und Listen)
export const realCharacterIds = (ids: (string | null | undefined)[]): string[] => ids.filter((id): id is string => !!id && !isMaskKey(id));

// Lesbarer Name, wenn eine Zeile nur das Profil mitbringt (Suche, E-Book, Ausschnitte)
export const authorName = (row: { characters?: { name: string } | null; mask?: { label: string } | null }, fallback = "Unbekannt"): string =>
  row.characters?.name ?? row.mask?.label ?? fallback;

export function maskCharacter(mask: SceneMask, ownerId = ""): Character {
  return { id: maskKey(mask.id), name: mask.label, avatar_url: null, owner_id: ownerId } as Character;
}

export function withMask<T extends StoryEntry>(entry: T, ownMaskIds: ReadonlySet<string> = new Set(), userId = ""): T {
  const target = entry.roll_target_mask ? { roll_target_character: { name: entry.roll_target_mask.label } } : null;
  if (!entry.mask) return target ? { ...entry, ...target } : entry;
  return { ...entry, ...target, character_id: maskKey(entry.mask.id), characters: maskCharacter(entry.mask, ownMaskIds.has(entry.mask.id) ? userId : "") };
}

// Probe eines verborgenen Charakters: Zustände rechnen mit, dürfen aber nirgends zu sehen sein (sie würden verraten,
// wer es ist). Ihr Anteil steckt deshalb im gezeigten Grundwert; als Bonus erscheint nur der selbst eingetragene.
export function maskedRollValues(effectiveValue: number, ownBonus: number): { value: number; bonus: number } {
  const value = effectiveValue - ownBonus;
  // Sehr großer eigener Bonus bei starkem Malus: lieber nur das Ergebnis zeigen als einen Grundwert unter 1
  return value < 1 ? { value: effectiveValue, bonus: 0 } : { value, bonus: ownBonus };
}
