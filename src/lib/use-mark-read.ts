"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import { isChatRead, recordRead, subscribeReads, type ChatKind } from "@/lib/read-marks";
import { requestAppBadgeRefresh } from "@/lib/app-badge";

// Speichert „gelesen bis zu dieser Nachricht“ samt den Glocken-Meldungen zu diesem Chat. Der Lesezeitpunkt rückt nur vor,
// nie zurück (ein zweiter Tab mit älterem Stand macht nichts wieder ungelesen).
function markChatRead(userId: string, kind: ChatKind, chatId: string, createdAt: string, characterId?: string) {
  const links = kind === "account" ? [`/redaktion/chat/${chatId}`] : [`/chats/${chatId}?as=${characterId}`, `/chats/${chatId}`];
  recordRead({ kind, chatId, createdAt, characterId, links }, async (upTo) => {
    const supabase = createClient();
    let error: unknown = null;
    if (kind === "account") {
      ({ error } = await supabase
        .from("account_chat_participants")
        .update({ last_read_at: upTo })
        .eq("chat_id", chatId)
        .eq("user_id", userId)
        .lt("last_read_at", upTo));
    } else {
      // Erst anlegen, falls es noch keinen Lesestand gibt, dann vorrücken
      ({ error } = await supabase
        .from("chat_reads")
        .upsert({ chat_id: chatId, user_id: userId, last_read_at: upTo }, { onConflict: "chat_id,user_id", ignoreDuplicates: true }));
      if (!error) ({ error } = await supabase.from("chat_reads").update({ last_read_at: upTo }).eq("chat_id", chatId).eq("user_id", userId).lt("last_read_at", upTo));
    }
    const { error: bellError } = await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", userId)
      .in("link", links)
      .is("read_at", null)
      .lte("created_at", upTo);
    requestAppBadgeRefresh();
    return !error && !bellError;
  });
}

// Solange ein Chat sichtbar offen ist, gilt er bis zur neuesten angezeigten Nachricht als gelesen
export function useMarkRead(userId: string, kind: ChatKind, chatId: string, newest: string | null, characterId?: string) {
  useEffect(() => {
    if (!newest) return;
    const mark = () => {
      if (document.visibilityState === "visible") markChatRead(userId, kind, chatId, newest, characterId);
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [userId, kind, chatId, newest, characterId]);
}

// Wurde der Chat hier schon bis `at` gelesen? (für Zähler, die vom Server kommen und älter sein können)
export function useIsChatRead(kind: ChatKind, chatId: string, at: string | null | undefined): boolean {
  return useSyncExternalStore(
    subscribeReads,
    () => isChatRead(kind, chatId, at),
    () => false,
  );
}
