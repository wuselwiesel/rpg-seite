import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { getMyMaskIds } from "@/lib/scene-mask-server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// In wie vielen offenen Szenen die Person gerade dran ist, über alle Welten (auch mit verborgenen Profilen)
export async function getMyTurnCount(supabase: Supabase, userId: string): Promise<number> {
  const [{ data: characters }, { maskIds }] = await Promise.all([
    supabase.from("characters").select("id").eq("owner_id", userId),
    getMyMaskIds(supabase, userId),
  ]);
  const characterIds = (characters ?? []).map((c) => c.id as string);
  const filter = [
    characterIds.length ? `turn_character_id.in.(${characterIds.join(",")})` : "",
    maskIds.length ? `turn_mask_id.in.(${maskIds.join(",")})` : "",
  ]
    .filter(Boolean)
    .join(",");
  if (!filter) return 0;
  const { count } = await supabase
    .from("story_posts")
    .select("id", { count: "exact", head: true })
    .eq("archived", false)
    .eq("locked", false)
    .or(filter);
  return count ?? 0;
}
