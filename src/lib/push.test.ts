import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const sendNotification = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("web-push", () => ({ default: { setVapidDetails: vi.fn(), sendNotification } }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("@/lib/notification-prefs", () => ({ shouldSuppressPush: async () => false }));

const { sendPushToUser } = await import("@/lib/push");

const payload = { title: "Titel", body: "Text", url: "/" };
const subscription = { endpoint: "https://push.example/abo", p256dh: "p", auth: "a" };

describe("sendPushToUser", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "public");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private");
    vi.stubEnv("CRON_SECRET", "geheim");
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockReset().mockResolvedValue({ data: [subscription], error: null });
    sendNotification.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("liest die Abos mit dem Server-Geheimnis und verschickt", async () => {
    await sendPushToUser("user-1", payload);
    expect(rpc).toHaveBeenCalledWith("push_subscriptions_for", { p_secret: "geheim", p_user_id: "user-1" });
    expect(sendNotification).toHaveBeenCalledWith(
      { endpoint: subscription.endpoint, keys: { p256dh: "p", auth: "a" } },
      JSON.stringify(payload),
    );
  });

  it("räumt ein totes Abo auf", async () => {
    sendNotification.mockRejectedValue({ statusCode: 410 });
    await sendPushToUser("user-1", payload);
    expect(rpc).toHaveBeenCalledWith("delete_dead_push_subscription", { p_secret: "geheim", p_endpoint: subscription.endpoint });
  });

  it("fragt ohne CRON_SECRET nichts ab", async () => {
    vi.stubEnv("CRON_SECRET", "");
    await sendPushToUser("user-1", payload);
    expect(rpc).not.toHaveBeenCalled();
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("verschickt nichts, wenn die Datenbank ablehnt", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "Nicht erlaubt" } });
    await sendPushToUser("user-1", payload);
    expect(sendNotification).not.toHaveBeenCalled();
  });
});
