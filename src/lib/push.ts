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

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(payload),
        );
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await supabase.rpc("delete_dead_push_subscription", { p_secret: secret, p_endpoint: sub.endpoint });
        }
      }
    }),
  );
}
