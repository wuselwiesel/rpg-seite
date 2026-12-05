import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

type Client = Pick<SupabaseClient, "auth" | "channel" | "getChannels" | "realtime">;

const done = new WeakSet<object>();

// Der Beitritt zu einem Kanal schickt das Anmelde-Token nur mit, wenn es beim Aufruf von subscribe() schon am Realtime-Socket
// sitzt. Direkt nach dem Laden ist das noch nicht so: der Kanal tritt als Gast bei, meldet trotzdem SUBSCRIBED, und die
// Zugriffsregeln filtern jede Änderung weg (keine Live-Nachrichten bis zum nächsten Seitenwechsel). Deshalb wartet
// subscribe() in diesem Fall erst auf die Sitzung.
export function joinChannelsSignedIn<T extends Client>(client: T): T {
  if (done.has(client)) return client;
  done.add(client);

  let pending: Promise<void> | null = null;
  const signIn = () =>
    (pending ??= client.auth
      .getSession()
      .then(async ({ data }) => {
        if (data.session) await client.realtime.setAuth(data.session.access_token);
      })
      .catch(() => {}) // ohne Sitzung wie bisher als Gast beitreten
      .finally(() => {
        pending = null;
      }));

  const wrapped = new WeakSet<RealtimeChannel>();
  const createChannel = client.channel.bind(client);
  client.channel = (name, options) => {
    const channel = createChannel(name, options);
    if (wrapped.has(channel)) return channel;
    wrapped.add(channel);
    const subscribe = channel.subscribe.bind(channel);
    channel.subscribe = (callback, timeout) => {
      if (client.realtime.accessTokenValue) return subscribe(callback, timeout);
      void signIn().then(() => {
        // Inzwischen wieder abgebaut (Seite verlassen): nicht mehr beitreten
        if (client.getChannels().includes(channel)) subscribe(callback, timeout);
      });
      return channel;
    };
    return channel;
  };
  return client;
}
