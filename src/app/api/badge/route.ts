import { createClient } from "@/lib/supabase/server";
import { getMyTurnCount } from "@/lib/turn-count";

// Zahl für das rote Zeichen am App-Symbol (abgefragt von der App und vom Service Worker)
export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return new Response(null, { status: 401 });
  return Response.json({ count: await getMyTurnCount(supabase, userId) }, { headers: { "Cache-Control": "no-store" } });
}
