import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const sendNotification = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("web-push", () => ({ default: { setVapidDetails: vi.fn(), sendNotification } }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("@/lib/notification-prefs", () => ({ shouldSuppressPush: async () => false }));

const { sendPushToUser, pushTag } = await import("@/lib/push");

const payload = { title: "Titel", body: "Text", url: "/" };
const subscription = { endpoint: "https://push.example/abo", p256dh: "p", auth: "a" };

describe("pushTag", () => {
  it("lässt den Abfrageteil weg, damit Meldungen zur selben Szene einander ersetzen", () => {
    expect(pushTag("turn", "/story/abc?as=1&strang=2")).toBe("turn:/story/abc");
    expect(pushTag("turn", "/story/abc?as=9")).toBe(pushTag("turn", "/story/abc#beitrag-7"));
  });
});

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
      { timeout: 8000, TTL: 86400, urgency: "high" },
    );
  });

  it("versucht es bei einem Serverfehler ein zweites Mal und meldet den Fehler", async () => {
    sendNotification.mockRejectedValueOnce({ statusCode: 503, body: "überlastet" }).mockResolvedValueOnce(undefined);
    await sendPushToUser("user-1", payload);
    expect(sendNotification).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("push.example antwortet 503"));
  });

  it("versucht es bei einer Ablehnung (403) nicht erneut, meldet sie aber", async () => {
    sendNotification.mockRejectedValue({ statusCode: 403, body: "BadJwtToken" });
    await sendPushToUser("user-1", payload);
    expect(sendNotification).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("403"));
  });

  it("wiederholt nach einer Zeitüberschreitung", async () => {
    sendNotification.mockRejectedValue(new Error("Socket timed out"));
    await sendPushToUser("user-1", payload);
    expect(sendNotification).toHaveBeenCalledTimes(2);
  });

  it("räumt ein totes Abo auf", async () => {
    sendNotification.mockRejectedValue({ statusCode: 410 });
    await sendPushToUser("user-1", payload);
    expect(rpc).toHaveBeenCalledWith("delete_dead_push_subscription", { p_secret: "geheim", p_endpoint: subscription.endpoint });
  });

  it("gibt „dran“ und Chat eine kurze Gültigkeit, damit nichts Überholtes nachgereicht wird", async () => {
    await sendPushToUser("user-1", payload, { type: "turn" });
    expect(sendNotification).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ TTL: 6 * 60 * 60 }));
    await sendPushToUser("user-1", payload, { type: "mention" });
    expect(sendNotification).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ TTL: 24 * 60 * 60 }));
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
