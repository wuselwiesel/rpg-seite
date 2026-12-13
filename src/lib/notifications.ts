import { after } from "next/server";
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { parseMentions } from "@/lib/mentions";
import { sendPushToUser } from "@/lib/push";
import { parseWorldLink, worldSwitchHref } from "@/lib/link-world";

// Typen, deren Meldungen zum selben Ziel gebündelt werden (siehe migration_bundle_notifications.sql).
const BUNDLED_TYPES = new Set(["like", "story_like", "comment", "redaktion_comment", "redaktion_reaction"]);

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

// Legt eine In-App-Benachrichtigung an und schickt - falls die Zielperson ein
// Push-Abo hat - direkt danach auch eine echte Browser-Push-Benachrichtigung.
// Zentraler Ort für beides, damit neue Benachrichtigungs-Typen nicht beides
// separat verdrahten müssen.
export async function createNotification(
  supabase: SupabaseServerClient,
  params: {
    userId: string;
    type: string;
    actorName: string;
    actorAvatarUrl: string | null;
    link: string;
    message: string;
    // Charakter der Empfänger:in, für den die Benachrichtigung gedacht ist.
    recipientName?: string | null;
    // Push sofort senden: nötig beim Seitenaufbau, dort geht es nach der Antwort nicht mehr (Cookies sind dann weg)
    sendNow?: boolean;
  },
) {
  // Die Datenbank nimmt Benachrichtigungen nur mit dem Server-Geheimnis an
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("Benachrichtigung: CRON_SECRET fehlt, es wird nichts angelegt.");
    return;
  }
  const { error } = await supabase.rpc("send_notification", {
    p_secret: secret,
    p_user_id: params.userId,
    p_type: params.type,
    p_actor_name: params.actorName,
    p_actor_avatar_url: params.actorAvatarUrl,
    p_link: params.link,
    p_message: params.message,
    p_recipient_name: params.recipientName ?? null,
  });
  if (error) console.error("Benachrichtigung nicht angelegt:", error.message);

  // Die Push-Meldung geht nach der Antwort raus: Der Versand an die Geräte dauert oft Sekunden, niemand soll darauf warten
  const push = () => sendPushToUser(params.userId, {
    title: params.actorName,
    // „für <Charakter>“ steht hinten: ein Namenspräfix würde wie der Absender aussehen
    body: params.recipientName ? `${params.message} (für ${params.recipientName})` : params.message,
    // Szenen und Beiträge können in einer anderen Welt liegen: erst dorthin wechseln
    url: ["story", "posts"].includes(parseWorldLink(params.link)?.kind ?? "") ? worldSwitchHref(null, params.link) : params.link,
    // Gleiche Art + Ziel ersetzt die vorige Push-Meldung, statt sich zu stapeln.
    tag: BUNDLED_TYPES.has(params.type) ? `${params.type}:${params.link}` : undefined,
  }, { recipientName: params.recipientName, type: params.type });
  if (params.sendNow) await push();
  else await afterResponse(push);
}

// Meldung an die Person hinter einem verborgenen Profil: die Datenbank stellt zu, ohne zu verraten, wem
export async function notifySceneMask(
  supabase: SupabaseServerClient,
  params: { maskId: string; type: string; actorName: string; actorAvatarUrl: string | null; message: string },
) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("Benachrichtigung: CRON_SECRET fehlt, es wird nichts angelegt.");
    return;
  }
  const { error } = await supabase.rpc("send_scene_mask_notification", {
    p_secret: secret,
    p_mask: params.maskId,
    p_type: params.type,
    p_actor_name: params.actorName,
    p_actor_avatar_url: params.actorAvatarUrl,
    p_message: params.message,
  });
  if (error) console.error("Benachrichtigung nicht angelegt:", error.message);
}

// Nach der Antwort ausführen; außerhalb einer Anfrage (Tests, Skripte) sofort
async function afterResponse(task: () => Promise<unknown>): Promise<void> {
  try {
    after(task);
  } catch {
    await task();
  }
}

export type AppNotification = {
  id: string;
  type: string;
  actor_name: string | null;
  actor_avatar_url: string | null;
  link: string;
  message: string;
  recipient_name?: string | null;
  // Welt, zu der die Benachrichtigung gehört (null = weltübergreifend, z. B. Freundschaften)
  world_id?: string | null;
  actor_count?: number;
  read_at: string | null;
  created_at: string;
};

// worldId gesetzt: nur Benachrichtigungen dieser Welt und weltübergreifende (ohne Welt).
export async function getRecentNotifications(userId: string, worldId: string | null = null): Promise<AppNotification[]> {
  const supabase = await createClient();
  let query = supabase.from("notifications").select("*").eq("user_id", userId);
  if (worldId) query = query.or(`world_id.is.null,world_id.eq.${worldId}`);
  const { data } = await query.order("created_at", { ascending: false }).limit(20).returns<AppNotification[]>();

  return data ?? [];
}

export async function getUnreadNotificationCount(userId: string, worldId: string | null = null): Promise<number> {
  const supabase = await createClient();
  let query = supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null);
  if (worldId) query = query.or(`world_id.is.null,world_id.eq.${worldId}`);
  const { count } = await query;

  return count ?? 0;
}

export async function markAllNotificationsRead(userId: string) {
  const supabase = await createClient();
  await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("read_at", null);
}

// Benachrichtigt alle per @-Erwähnung markierten Charaktere (außer der
// schreibenden Person selbst) über einen neuen Kommentar/Story-Eintrag.
export async function notifyMentionedCharacterIds(
  mentionedCharacterIds: string[],
  actorUserId: string,
  actorCharacterId: string,
  link: string,
  message: string,
  // Erzähler:in-Beitrag: ohne Namen und Bild des schreibenden Charakters.
  neutralActor = false,
  // Verborgener Charakter: unter diesem Namen, ohne Bild.
  hiddenName: string | null = null,
) {
  if (mentionedCharacterIds.length === 0) return;

  const supabase = await createClient();

  const [{ data: owners }, { data: actor }] = await Promise.all([
    supabase.from("characters").select("id, owner_id, name").in("id", mentionedCharacterIds),
    supabase.from("characters").select("name, avatar_url").eq("id", actorCharacterId).maybeSingle(),
  ]);

  const targetUserIds = Array.from(
    new Set((owners ?? []).map((o) => o.owner_id).filter((id) => id !== actorUserId)),
  );
  if (targetUserIds.length === 0) return;

  await Promise.all(
    targetUserIds.map((targetUserId) =>
      createNotification(supabase, {
        userId: targetUserId,
        type: "mention",
        actorName: neutralActor ? "Erzähler:in" : (hiddenName ?? actor?.name ?? "Jemand"),
        actorAvatarUrl: neutralActor || hiddenName ? null : (actor?.avatar_url ?? null),
        link,
        message,
        recipientName: (owners ?? [])
          .filter((o) => o.owner_id === targetUserId)
          .map((o) => o.name)
          .join(", "),
      }),
    ),
  );
}

// Für Plain-Text-Inhalte mit der alten @[Name](id)-Kodierung (Feed-Posts/Kommentare).
export async function notifyMentionedCharacters(
  content: string,
  actorUserId: string,
  actorCharacterId: string,
  link: string,
  message: string,
) {
  const mentionedCharacterIds = Array.from(
    new Set(
      parseMentions(content)
        .filter((s) => s.type === "mention")
        .map((s) => (s as Extract<typeof s, { type: "mention" }>).characterId),
    ),
  );
  return notifyMentionedCharacterIds(mentionedCharacterIds, actorUserId, actorCharacterId, link, message);
}
