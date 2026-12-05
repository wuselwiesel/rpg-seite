import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

export type AccountChatKind = "direct" | "group" | "world";

export type AccountChatSummary = {
  id: string;
  kind: AccountChatKind;
  // Anzeigename und Bild: bei 1:1 das Gegenüber, bei Gruppen der Gruppenname, beim Welt-Chat die Welt
  title: string;
  avatarUrl: string | null;
  // nur bei 1:1-Chats gesetzt
  partner: Pick<Profile, "id" | "username" | "nickname" | "avatar_url"> | null;
  lastMessage: { content: string; image_url: string | null; sender_id: string; created_at: string } | null;
  unread: number;
  // Zeitpunkt der neuesten ungelesenen Nachricht (damit ein älterer Stand nach dem Lesen nicht wieder als neu gilt)
  unreadAt: string | null;
  muted: boolean;
  archived: boolean;
  sortAt: string;
};

type Row = {
  chat_id: string;
  last_read_at: string;
  muted: boolean;
  archived: boolean;
  account_chats: {
    id: string;
    created_at: string;
    kind: AccountChatKind | "scene";
    name: string | null;
    avatar_url: string | null;
    worlds: { name: string; cover_image_url: string | null } | null;
    account_chat_participants: { user_id: string; profiles: Profile | null }[];
  } | null;
};

// Alle Redaktions-Chats des Accounts: Gegenüber, letzte Nachricht und Anzahl ungelesener Nachrichten.
// Archivierte Chats stehen nur mit `includeArchived` drin (die Chatliste zeigt sie im Archiv, Blase und Zähler nicht).
export async function getAccountChats(userId: string, includeArchived = false): Promise<AccountChatSummary[]> {
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("account_chat_participants")
    .select("chat_id, last_read_at, muted, archived, account_chats(id, created_at, kind, name, avatar_url, worlds(name, cover_image_url), account_chat_participants(user_id, profiles(*)))")
    .eq("user_id", userId)
    .returns<Row[]>();
  if (!rows?.length) return [];

  const chatIds = rows.map((r) => r.chat_id);
  const { data: recent } = await supabase
    .from("account_messages")
    .select("chat_id, content, image_url, sender_id, created_at")
    .in("chat_id", chatIds)
    .order("created_at", { ascending: false })
    .limit(Math.max(80, chatIds.length * 6));

  const last = new Map<string, { content: string; image_url: string | null; sender_id: string; created_at: string }>();
  const unread = new Map<string, number>();
  const readAt = new Map(rows.map((r) => [r.chat_id, r.last_read_at]));
  const unreadAt = new Map<string, string>();
  for (const m of recent ?? []) {
    if (!last.has(m.chat_id)) last.set(m.chat_id, m);
    if (m.sender_id !== userId && m.created_at > (readAt.get(m.chat_id) ?? "")) {
      unread.set(m.chat_id, (unread.get(m.chat_id) ?? 0) + 1);
      if (!unreadAt.has(m.chat_id)) unreadAt.set(m.chat_id, m.created_at);
    }
  }

  // Szenen-Chats leben nur in ihrer Szene (Reiter „Chat“), nicht in der Chatliste oder der Blase
  return rows
    .filter((r) => r.account_chats?.kind !== "scene" && (includeArchived || !r.archived))
    .map((r): AccountChatSummary => {
      const chat = r.account_chats;
      const kind = (chat?.kind ?? "direct") as AccountChatKind;
      const partner = kind === "direct" ? (chat?.account_chat_participants.find((p) => p.user_id !== userId)?.profiles ?? null) : null;
      const lastMessage = last.get(r.chat_id) ?? null;
      const title =
        kind === "world"
          ? (chat?.worlds?.name ?? "Welt")
          : kind === "group"
            ? (chat?.name ?? "Gruppe")
            : partner?.nickname || partner?.username || "Unbekannt";
      const avatarUrl = kind === "world" ? (chat?.worlds?.cover_image_url ?? null) : kind === "group" ? (chat?.avatar_url ?? null) : (partner?.avatar_url ?? null);
      return {
        id: r.chat_id,
        kind,
        title,
        avatarUrl,
        partner: partner
          ? { id: partner.id, username: partner.username, nickname: partner.nickname, avatar_url: partner.avatar_url }
          : null,
        lastMessage,
        unread: unread.get(r.chat_id) ?? 0,
        unreadAt: unreadAt.get(r.chat_id) ?? null,
        muted: r.muted,
        archived: r.archived,
        sortAt: lastMessage?.created_at ?? r.account_chats?.created_at ?? "",
      };
    })
    .sort((a, b) => b.sortAt.localeCompare(a.sortAt));
}

// Nur die Zahl ungelesener Nachrichten je Redaktions-Chat (für die Chat-Blase auf jeder Seite): ohne Profile, Welten und Teilnehmerlisten,
// also deutlich leichter als `getAccountChats`. Stumme, archivierte und Szenen-Chats zählen nicht.
export async function getAccountUnread(userId: string): Promise<Record<string, number>> {
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("account_chat_participants")
    .select("chat_id, last_read_at, muted, archived, account_chats(kind)")
    .eq("user_id", userId)
    .returns<{ chat_id: string; last_read_at: string; muted: boolean; archived: boolean; account_chats: { kind: string } | null }[]>();
  const open = (rows ?? []).filter((r) => !r.muted && !r.archived && r.account_chats?.kind !== "scene");
  if (open.length === 0) return {};
  const readAt = new Map(open.map((r) => [r.chat_id, r.last_read_at]));
  const oldest = open.reduce((min, r) => (r.last_read_at < min ? r.last_read_at : min), open[0].last_read_at);
  const { data: recent } = await supabase
    .from("account_messages")
    .select("chat_id, created_at")
    .in("chat_id", open.map((r) => r.chat_id))
    .neq("sender_id", userId)
    .gt("created_at", oldest)
    .order("created_at", { ascending: false })
    .limit(400);
  const unread: Record<string, number> = {};
  for (const m of recent ?? []) {
    if (m.created_at > (readAt.get(m.chat_id) ?? "")) unread[m.chat_id] = (unread[m.chat_id] ?? 0) + 1;
  }
  return unread;
}
