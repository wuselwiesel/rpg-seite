import "server-only";
import webpush from "web-push";
import { createClient } from "@/lib/supabase/server";
import { shouldSuppressPush } from "@/lib/notification-prefs";

let vapidConfigured = false;

function ensureVapidConfigured() {
  if (vapidConfigured) return true;

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return false;

  webpush.setVapidDetails("mailto:chronik@example.com", publicKey, privateKey);
  vapidConfigured = true;
  return true;
}

// Gleiche Art + gleiches Ziel: Die neue Meldung ERSETZT auf dem Gerät die vorige, statt sich zu stapeln.
// Das ist die Bremse gegen doppelte Meldungen: der zweite Versandversuch (siehe unten) und alles, was ein
// lange ausgeschaltetes Gerät beim Einschalten nachgereicht bekommt, erscheint als EINE aktuelle Meldung
// statt als Stapel längst überholter. Der Link kommt ohne Abfrageteil in den Namen, weil er je Meldung
// anders aussieht (Charakter, Strang, Sprungziel) und sonst doch wieder jede Meldung für sich stünde.
export function pushTag(type: string, link: string): string {
  return `${type}:${link.split(/[?#]/)[0]}`;
}

// „Du bist dran“ und Chat-Nachrichten sind schnell überholt: Ein Gerät, das einen halben Tag aus war,
// soll sie nicht noch nachgereicht bekommen — sonst meldet es sich, ohne dass es etwas Neues gibt.
const SHORT_TTL_TYPES = new Set(["turn", "message"]);
const TTL_SHORT = 60 * 60 * 6;
const TTL_DEFAULT = 60 * 60 * 24;

export async function sendPushToUser(
  userId: string,
  payload: { title: string; body: string; url: string; tag?: string },
  target: { recipientName?: string | null; recipientCharacterId?: string | null; type?: string } = {},
) {
  if (!ensureVapidConfigured()) return;
  // Nur mit diesem Geheimnis gibt die Datenbank fremde Abos heraus (siehe migration_push_secret.sql)
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("Push: CRON_SECRET fehlt, es wird nichts verschickt.");
    return;
  }
  if (await shouldSuppressPush(userId, target)) return;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("push_subscriptions_for", { p_secret: secret, p_user_id: userId });
  if (error) {
    console.error("Push: Abos nicht lesbar:", error.message);
    return;
  }
  const subscriptions = data as { endpoint: string; p256dh: string; auth: string }[] | null;
  if (!subscriptions?.length) return;
  const ttl = SHORT_TTL_TYPES.has(target.type ?? "") ? TTL_SHORT : TTL_DEFAULT;

  await Promise.all(
    subscriptions.map(async (sub) => {
      const host = hostOf(sub.endpoint);
      // Zwei Versuche: eine hängende oder kurz überlastete Push-Stelle (Apple, Google) soll eine Meldung nicht schlucken
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            JSON.stringify(payload),
            // Ohne Zeitgrenze blieb eine tote Verbindung ewig offen; TTL: Meldungen, die lange nicht ankommen, sind überholt; hoch: sofort zustellen
            { timeout: SEND_TIMEOUT_MS, TTL: ttl, urgency: "high" },
          );
          return;
        } catch (err) {
          const statusCode = (err as { statusCode?: number }).statusCode;
          if (statusCode === 404 || statusCode === 410) {
            await supabase.rpc("delete_dead_push_subscription", { p_secret: secret, p_endpoint: sub.endpoint });
            return;
          }
          const retryable = statusCode === undefined || statusCode === 429 || statusCode >= 500;
          const reason = (err as { body?: string; message?: string }).body || (err as Error).message;
          console.error(`Push: ${host} antwortet ${statusCode ?? "nicht"} (Versuch ${attempt}/2, ${payload.tag ?? payload.url}): ${String(reason).slice(0, 200)}`);
          if (!retryable || attempt === 2) return;
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
      }
    }),
  );
}

const SEND_TIMEOUT_MS = 8000;

function hostOf(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return "unbekannt";
  }
}
