// Abfragen, die nebenbei laufen (Chat-Zähler, Abzeichen, Kampfwerte, Glückspunkte). Bewusst kein Server-Aufruf:
// Next führt Serveraktionen im Browser nur nacheinander aus, sie stünden sonst vor jedem Klick (z. B. „Würfeln“) in der Schlange.
// Jede Funktion prüft selbst, wer angemeldet ist und was diese Person sehen darf.
import { getFeaturedBadges } from "@/app/badges/actions";
import { getBubbleChats, getBubbleUnread } from "@/app/bubble-actions";
import { getCombatPreview, getLuckPointsRemaining } from "@/app/story/actions";

const READS = {
  bubbleChats: getBubbleChats,
  bubbleUnread: getBubbleUnread,
  badges: getFeaturedBadges,
  combatPreview: getCombatPreview,
  luckPoints: getLuckPointsRemaining,
};

export type Reads = typeof READS;

export async function POST(request: Request) {
  // Nur von der eigenen Seite: ein fremdes Formular kann kein JSON schicken
  if (!request.headers.get("content-type")?.startsWith("application/json")) return new Response(null, { status: 415 });
  const body = (await request.json().catch(() => null)) as { name?: unknown; args?: unknown } | null;
  if (!body || typeof body.name !== "string" || !Object.hasOwn(READS, body.name) || !Array.isArray(body.args)) return new Response(null, { status: 400 });
  const read = READS[body.name as keyof Reads] as (...args: unknown[]) => Promise<unknown>;
  return Response.json((await read(...body.args)) ?? null, { headers: { "Cache-Control": "no-store" } });
}
