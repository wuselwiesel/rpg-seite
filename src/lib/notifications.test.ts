import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const sendPushToUser = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (task: () => unknown) => void task() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("@/lib/push", () => ({ sendPushToUser, pushTag: (type: string, link: string) => `${type}:${link.split(/[?#]/)[0]}` }));

const { createNotification, notifySceneMask } = await import("@/lib/notifications");
const { shouldSuppressPush } = await import("@/lib/notification-prefs");

type Client = Parameters<typeof createNotification>[0];
const client = { rpc } as unknown as Client;
const notification = { userId: "user-1", type: "turn", actorName: "Mira", actorAvatarUrl: null, link: "/story/1", message: "wartet auf dich" };
const masked = { maskId: "mask-1", type: "turn", actorName: "Mira", actorAvatarUrl: null, message: "wartet auf dich" };

describe("Benachrichtigungen", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "geheim");
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockReset().mockResolvedValue({ data: null, error: null });
    sendPushToUser.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("legt sie mit dem Server-Geheimnis an und verschickt den Push", async () => {
    await createNotification(client, notification);
    expect(rpc).toHaveBeenCalledWith("send_notification", expect.objectContaining({ p_secret: "geheim", p_user_id: "user-1", p_message: "wartet auf dich" }));
    expect(sendPushToUser).toHaveBeenCalledWith("user-1", expect.objectContaining({ title: "Mira" }), expect.anything());
  });

  it("benennt den Push nach Art und Szene, damit die neue die alte ersetzt", async () => {
    await createNotification(client, { ...notification, link: "/story/1?as=7&strang=3" });
    expect(sendPushToUser).toHaveBeenCalledWith("user-1", expect.objectContaining({ tag: "turn:/story/1" }), expect.anything());
  });

  it("stellt auch an verborgene Profile nur mit dem Geheimnis zu", async () => {
    await notifySceneMask(client, masked);
    expect(rpc).toHaveBeenCalledWith("send_scene_mask_notification", expect.objectContaining({ p_secret: "geheim", p_mask: "mask-1" }));
  });

  it("fragt ohne CRON_SECRET die Datenbank nicht", async () => {
    vi.stubEnv("CRON_SECRET", "");
    await createNotification(client, notification);
    await notifySceneMask(client, masked);
    expect(rpc).not.toHaveBeenCalled();
    expect(sendPushToUser).not.toHaveBeenCalled();
  });

  it("liest die Ruhezeiten mit dem Server-Geheimnis", async () => {
    rpc.mockResolvedValue({ data: [{ dnd_enabled: false, muted_notification_types: ["turn"], muted_world_ids: [], muted_character_ids: [] }], error: null });
    expect(await shouldSuppressPush("user-1", { type: "turn" })).toBe(true);
    expect(rpc).toHaveBeenCalledWith("notification_prefs_for", { p_secret: "geheim", p_user_id: "user-1" });
  });
});
