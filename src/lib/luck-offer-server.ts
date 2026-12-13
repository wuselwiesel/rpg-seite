// Server-Teil der Glückspunkte: Stand je Szene und die offenen Angebote unter „Würfeln“ (lib/luck-offer.ts)
import type { createClient } from "@/lib/supabase/server";
import { getStatOptions, luckPointsFromGl } from "@/lib/charakterbogen-stats";
import type { LuckOffer } from "@/lib/luck-offer";
import { maskKey, type OwnMask } from "@/lib/scene-mask";
import { getWriterMask } from "@/lib/scene-mask-server";
import { normalizeSheet } from "@/lib/sheet-rules";

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function luckMaxOf(supabase: Supabase, characterId: string): Promise<number> {
  const { data: sheet } = await supabase.from("character_sheets").select("data").eq("character_id", characterId).maybeSingle<{ data: unknown }>();
  const glueck = sheet ? getStatOptions(normalizeSheet(sheet.data)).find((o) => o.category === "Attribut" && o.name === "Glück") : null;
  return glueck ? luckPointsFromGl(glueck.base ?? glueck.value) : 0;
}

// Letzter bekannter Glückspunkte-Stand dieses Charakters in dieser Szene (der jüngste Wurf mit
// gesetztem roll_luck_remaining) - ohne vorherigen Eintrag gilt der volle Wert aus dem Charakterbogen.
export async function getLuckRemaining(supabase: Supabase, storyPostId: string, characterId: string, luckMax: number, knownMask?: OwnMask | null): Promise<number> {
  const mask = knownMask === undefined ? await getWriterMask(supabase, storyPostId, characterId) : knownMask;
  const { data } = await supabase
    .from("story_entries")
    .select("roll_luck_remaining")
    .eq("story_post_id", storyPostId)
    .eq(mask ? "mask_id" : "character_id", mask ? mask.id : characterId)
    .not("roll_luck_remaining", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  // Ältere Einträge können aus früherer Berechnung mehr Punkte enthalten als jetzt erlaubt.
  return Math.min(data?.roll_luck_remaining ?? luckMax, luckMax);
}

export async function sceneLuck(supabase: Supabase, storyPostId: string, characterId: string): Promise<number> {
  const max = await luckMaxOf(supabase, characterId);
  return max > 0 ? getLuckRemaining(supabase, storyPostId, characterId, max) : 0;
}

type Roll = { id: string; character_id: string | null; mask_id: string | null; created_at: string; roll_label: string; roll_stat_name: string | null; roll_value: number | null; roll_die: number; roll_success: boolean | null; roll_condition: string | null; roll_target_character_id: string | null; roll_target_mask_id: string | null };
type Hit = { entry_id: string; attacker_id: string; target_id: string; margin: number; story_entries: { roll_die: number | null } | null };

// Je eigenem Charakter, wofür er in dieser Szene noch einen Glückspunkt einsetzen kann.
// characterIds müssen eigene Charaktere sein (die Seite übergibt nur solche).
export async function loadLuckOffers(supabase: Supabase, storyPostId: string, characterIds: string[], masks: OwnMask[]): Promise<Record<string, LuckOffer>> {
  if (characterIds.length === 0) return {};
  const writers = [`character_id.in.(${characterIds.join(",")})`, ...(masks.length ? [`mask_id.in.(${masks.map((m) => m.id).join(",")})`] : [])].join(",");
  const [{ data: rolls }, { data: hits }] = await Promise.all([
    supabase
      .from("story_entries")
      .select("id, character_id, mask_id, created_at, roll_label, roll_stat_name, roll_value, roll_die, roll_success, roll_condition, roll_target_character_id, roll_target_mask_id")
      .eq("story_post_id", storyPostId)
      .not("roll_die", "is", null)
      .is("roll_kind", null)
      .or(writers)
      .or("combat_kind.is.null,combat_kind.eq.attack")
      .order("created_at", { ascending: false })
      .limit(100)
      .returns<Roll[]>(),
    supabase
      .from("combat_attacks")
      .select("entry_id, attacker_id, target_id, margin, story_entries(roll_die)")
      .eq("story_post_id", storyPostId)
      .in("target_id", characterIds)
      .eq("status", "hit")
      .order("created_at", { ascending: false })
      .limit(100)
      .returns<Hit[]>(),
  ]);

  const offers = await Promise.all(
    characterIds.map(async (id): Promise<[string, LuckOffer] | null> => {
      const mask = masks.find((m) => m.characterId === id) ?? null;
      const mine = (row: Roll) => (mask ? row.mask_id === mask.id : row.character_id === id);
      const newest = hits?.find((h) => h.target_id === id);
      // Nur der jüngste Treffer, nur W100-Angriffe und noch nicht neu gewürfelt
      const hit = newest && newest.margin < 20 && newest.story_entries?.roll_die === 100 ? newest : null;
      const last = rolls?.find(mine);
      let roll = last && last.roll_success === false ? last : null;
      if (roll) {
        // Wer danach schon geschrieben hat, hat den Ausgang ausgespielt
        const { count } = await supabase
          .from("story_entries")
          .select("id", { count: "exact", head: true })
          .eq("story_post_id", storyPostId)
          .eq(mask ? "mask_id" : "character_id", mask ? mask.id : id)
          .is("roll_label", null)
          .is("combat_kind", null)
          .or("kind.is.null,kind.neq.chapter")
          .gt("created_at", roll.created_at);
        if (count) roll = null;
      }
      if (!hit && !roll) return null;

      const luckMax = await luckMaxOf(supabase, id);
      const luck = luckMax > 0 ? await getLuckRemaining(supabase, storyPostId, id, luckMax, mask) : 0;
      if (luck <= 0) return null;
      const attacker = hit ? (await supabase.from("characters").select("name").eq("id", hit.attacker_id).maybeSingle<{ name: string }>()).data : null;
      return [
        id,
        {
          luck,
          luckMax,
          hit: hit ? { entryId: hit.entry_id, attackerName: attacker?.name ?? "Jemand" } : null,
          roll: roll
            ? {
                entryId: roll.id,
                label: roll.roll_label,
                statName: roll.roll_stat_name,
                value: roll.roll_value,
                die: roll.roll_die,
                targetCharacterId: roll.roll_target_mask_id ? maskKey(roll.roll_target_mask_id) : roll.roll_target_character_id,
                special: roll.roll_condition?.includes("Pflock oder Feuer") ? "pflock" : roll.roll_condition?.includes("Jagdgesicht") ? "jagdgesicht" : null,
              }
            : null,
        },
      ];
    }),
  );
  return Object.fromEntries(offers.filter((o) => o !== null));
}
