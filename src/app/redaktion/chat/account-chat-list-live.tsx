"use client";

import { useEffect, useId } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { noteRead } from "@/lib/read-marks";

// Die Chatliste steht im Layout und wird beim Wechsel zwischen Chats nicht neu geladen: hier kommt sie bei neuen
// Nachrichten frisch vom Server, und woanders Gelesenes (zweites Gerät) verschwindet sofort.
export function AccountChatListLive({ userId }: { userId: string }) {
  const router = useRouter();
  const instanceId = useId();

  useEffect(() => {
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`account-chat-list-${instanceId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "account_messages" }, (payload) => {
        if ((payload.new as { sender_id: string }).sender_id === userId) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => router.refresh(), 1500);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "account_chat_participants", filter: `user_id=eq.${userId}` }, (payload) => {
        const row = payload.new as { chat_id: string; last_read_at: string };
        noteRead("account", row.chat_id, row.last_read_at);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [userId, instanceId, router]);

  return null;
}
