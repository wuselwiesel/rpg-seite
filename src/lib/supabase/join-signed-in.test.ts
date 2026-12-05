import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { joinChannelsSignedIn } from "./join-signed-in";

// Steht für die Verbindung zum Server: öffnet kurz nach dem Anlegen und merkt sich, was gesendet wurde
let sent: string[] = [];
class FakeSocket {
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: (() => void) | null = null;
  constructor() {
    setTimeout(() => {
      this.readyState = 1;
      this.onopen?.();
    }, 10);
  }
  send(data: string) {
    sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
}

const clients: ReturnType<typeof makeClient>[] = [];

// Wie direkt nach dem Seitenaufruf: die Sitzung liegt im Speicher, der Realtime-Socket kennt sie noch nicht
function makeClient() {
  const session = { access_token: "nutzer-token", refresh_token: "r", token_type: "bearer", expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: "u" } };
  const store = new Map([["sitzung", JSON.stringify(session)]]);
  return createClient("http://localhost:9", "gast-schluessel", {
    auth: {
      storageKey: "sitzung",
      autoRefreshToken: false,
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
    },
    realtime: { transport: FakeSocket as unknown as typeof WebSocket },
  });
}

function setup(fixed: boolean) {
  sent = [];
  const client = makeClient();
  clients.push(client);
  return fixed ? joinChannelsSignedIn(client) : client;
}

function watch(client: ReturnType<typeof makeClient>, name: string) {
  return client.channel(name).on("postgres_changes", { event: "INSERT", schema: "public", table: "account_messages" }, () => {});
}

// Gesendete Beitritte: [join_ref, ref, topic, event, payload]
const joins = () =>
  sent
    .map((frame) => JSON.parse(frame) as [string, string, string, string, { access_token?: string }])
    .filter((frame) => frame[3] === "phx_join")
    .map((frame) => ({ topic: frame[2], token: frame[4].access_token }));

afterEach(async () => {
  for (const client of clients.splice(0)) await client.realtime.disconnect();
});

describe("joinChannelsSignedIn", () => {
  it("ohne die Anpassung tritt ein sofort abonnierter Kanal ohne Token bei", async () => {
    const client = setup(false);
    watch(client, "blase").subscribe();
    await vi.waitFor(() => expect(joins()).toHaveLength(1));
    expect(joins()[0].token).toBeUndefined();
  });

  it("schickt beim Beitritt gleich nach dem Laden das Anmelde-Token mit", async () => {
    const client = setup(true);
    watch(client, "blase").subscribe();
    watch(client, "glocke").subscribe();
    await vi.waitFor(() => expect(joins()).toHaveLength(2));
    expect(joins()).toEqual([
      { topic: "realtime:blase", token: "nutzer-token" },
      { topic: "realtime:glocke", token: "nutzer-token" },
    ]);
  });

  it("tritt nicht mehr bei, wenn der Kanal vorher abgebaut wurde", async () => {
    const client = setup(true);
    const gone = watch(client, "weg");
    gone.subscribe();
    void client.removeChannel(gone);
    watch(client, "bleibt").subscribe();
    await vi.waitFor(() => expect(joins()).toHaveLength(1));
    expect(joins()[0].topic).toBe("realtime:bleibt");
  });
});
