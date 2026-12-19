import { createClient } from "@/lib/supabase/server";
import { getMyBadgeCount } from "@/lib/badge-count";

// Zahl für das rote Zeichen am App-Symbol (abgefragt von der App und vom Service Worker):
// ungelesene Benachrichtigungen und Chat-Nachrichten
export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return new Response(null, { status: 401 });
  return Response.json({ count: await getMyBadgeCount(userId) }, { headers: { "Cache-Control": "no-store" } });
}
