import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveWorld } from "@/lib/worlds";
import { getWorldAdminIds } from "@/lib/npc-data";
import type { WikiQuote, WikiQuoteCollection } from "@/lib/wiki-quotes";
import { QuotesView } from "./quotes-view";

export const metadata = { title: "Zitate" };

type SaverRow = { user_id: string; profiles: { username: string; nickname: string | null } | null };

// Gemeinsame Sammlung von Zitaten aus den Szenen der Welt
export default async function QuotesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const world = await getActiveWorld(user.id);
  if (!world) redirect("/worlds");

  const [{ data: collections }, { data: quotes }, { data: members }, adminIds] = await Promise.all([
    supabase.from("wiki_quote_collections").select("id, name, created_by").eq("world_id", world.id).order("position").order("created_at").returns<WikiQuoteCollection[]>(),
    supabase
      .from("wiki_quotes")
      .select("id, collection_id, story_post_id, scene_title, entry_ids, items, note, created_by, created_at")
      .eq("world_id", world.id)
      .order("created_at", { ascending: false })
      .limit(2000)
      .returns<WikiQuote[]>(),
    supabase.from("world_members").select("user_id, profiles(username, nickname)").eq("world_id", world.id).returns<SaverRow[]>(),
    getWorldAdminIds(world.id),
  ]);
  const names: Record<string, string> = {};
  for (const m of members ?? []) names[m.user_id] = m.profiles?.nickname || m.profiles?.username || "?";

  return <QuotesView worldId={world.id} userId={user.id} isAdmin={adminIds.includes(user.id)} collections={collections ?? []} quotes={quotes ?? []} names={names} />;
}
