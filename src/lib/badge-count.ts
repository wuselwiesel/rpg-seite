import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getUnreadCounts } from "@/lib/chat-reads";
import { getAccountUnread } from "@/lib/account-chat";
import { sumCounts } from "@/lib/app-badge";

// Zahl am App-Symbol: alles Neue, das auch eine Meldung bekommt – ungelesene Benachrichtigungen (Glocke, alle Welten)
// plus ungelesene Chat-Nachrichten (RPG-Chats aller eigenen Charaktere, ohne archivierte; Redaktions-Chats ohne stumm/archiviert).
export async function getMyBadgeCount(userId: string): Promise<number> {
  const supabase = await createClient();
  const [{ count: notifications }, { data: characters }, account] = await Promise.all([
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null),
    supabase.from("characters").select("id").eq("owner_id", userId).is("deleted_at", null),
    getAccountUnread(userId),
  ]);
  const characterIds = (characters ?? []).map((c) => c.id as string);
  let rp = 0;
  if (characterIds.length) {
    const [counts, { data: open }] = await Promise.all([
      getUnreadCounts(userId, characterIds),
      supabase.from("chat_participants").select("chat_id").in("character_id", characterIds).eq("archived", false),
    ]);
    const openIds = new Set((open ?? []).map((r) => r.chat_id as string));
    rp = sumCounts(counts, openIds);
  }
  return (notifications ?? 0) + rp + sumCounts(account);
}
