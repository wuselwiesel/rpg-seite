"use client";

import { useStoredText } from "@/lib/use-stored-text";
import { guardSend, sendFailedMessage } from "@/lib/send-error";
import { UnsentNote } from "@/components/unsent-note";
import { confirmDialog } from "@/components/confirm-dialog";
import { NameBadge } from "@/components/name-badge";
import { EmojiText } from "./custom-emoji-provider";
import { SpoilerText } from "./spoiler-text";
import { CustomEmojiPicker } from "./custom-emoji-picker";
import { useEffect, useRef, useState } from "react";
import { CornerUpLeft, ImagePlus, Quote, SendHorizontal, SmilePlus, X } from "lucide-react";
import { QuoteCard } from "./quote-card";
import { GifPicker } from "./gif-picker";
import type { ChatQuote } from "@/lib/clips";
import type { QuoteDraft } from "@/lib/scene-quote";
import { EmojiPickerDialog } from "./emoji-picker-dialog";
import { createClient } from "@/lib/supabase/client";
import { newestAt } from "@/lib/read-marks";
import { useMarkRead } from "@/lib/use-mark-read";
import { sendMessage, updateMessage, deleteMessage } from "@/app/chats/actions";
import { toggleReaction as toggleMessageReaction } from "@/app/reactions/actions";
import { useAccountChat, type AccountMessage, type AccountReaction } from "@/lib/use-account-chat";
import { messagePreview } from "@/lib/chat-preview";
import { chatThemeStyle, type ChatTheme } from "@/lib/chat-theme";
import { useIsDark } from "@/lib/use-dark";
import { isSendKey, useEnterSends } from "@/lib/send-pref";
import { useTyping } from "@/lib/use-typing";
import { TypingLine } from "@/components/typing-line";
import { AttachmentPreview, ChatMedia } from "@/components/chat-media";
import { ZoomAvatar } from "@/components/zoom-avatar";
import { useImageDraft, uploadChatImage } from "@/lib/chat-image";
import { parseSystemMessage } from "@/lib/system-message";
import { SENDER_COLOR_CLASS, senderColorStyle } from "@/lib/sender-color";
import { SwipeToReply } from "@/components/swipe-to-reply";

// Lädt die eigenen Chat-Farben (nur lesen; geändert wird im Vollbild-Chat).
function useChatThemeStyle(kind: "account" | "rp", chatId: string, userId: string) {
  const [theme, setTheme] = useState<ChatTheme | null>(null);
  const dark = useIsDark();
  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("chat_themes")
      .select("main, accent, bg")
      .eq("user_id", userId)
      .eq("chat_kind", kind)
      .eq("chat_id", chatId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setTheme((data as ChatTheme | null) ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, chatId, userId]);
  return chatThemeStyle(theme, dark);
}

type ThreadItem = {
  id: string;
  mine: boolean;
  name: string;
  // Konto der Absender:in (für Zeichen/Haken neben dem Namen), nur in Konto-Chats
  senderId?: string;
  // Figur der Absender:in (Namensfarbe in Gruppen)
  characterId?: string;
  avatarUrl: string | null;
  text: string;
  imageUrl?: string | null;
  pending?: boolean;
  edited?: boolean;
  // Antwort auf eine andere Nachricht (Name und Textanfang des Zitats) und Reaktionen (nur Redaktions-Chats)
  replyTo?: { name: string; text: string } | null;
  // Zitat aus der Szene (nur im Szenen-Chat)
  quote?: ChatQuote | null;
  reactions?: { emoji: string; count: number; mine: boolean; names: string }[];
};

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥"];

type PickedImage = { file: File; previewUrl: string };

function MiniThread({
  draftKey,
  items,
  error,
  showNames,
  onSend,
  onSendGif,
  onEdit,
  onDelete,
  onReact,
  typingNames = [],
  onTyping,
  quoteDraft = null,
  onClearQuote,
  onRestoreQuote,
}: {
  // Unter diesem Schlüssel bleibt Ungesendetes über ein Neuladen erhalten (gemeinsam mit der großen Chatseite)
  draftKey: string;
  items: ThreadItem[];
  error: string | null;
  showNames: boolean;
  // Zitat aus der Szene, das mit der nächsten Nachricht mitgeschickt wird
  quoteDraft?: QuoteDraft | null;
  onClearQuote?: () => void;
  onRestoreQuote?: (draft: QuoteDraft) => void;
  // Mit onReact können Nachrichten beantwortet und mit Emojis bedacht werden
  onReact?: (id: string, emoji: string) => void;
  onSend: (text: string, image: PickedImage | null, replyToId?: string | null, quoteDraft?: QuoteDraft | null) => Promise<boolean>;
  // Mit onSendGif gibt es den GIF-Knopf (Auswahl über Suche oder Link)
  onSendGif?: (url: string) => Promise<boolean>;
  typingNames?: string[];
  onTyping?: () => void;
  onEdit?: (id: string, text: string) => void;
  onDelete?: (id: string) => void;
}) {
  const [draft, setDraft, outbox] = useStoredText(draftKey);
  const enterSends = useEnterSends();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const image = useImageDraft();
  const [replyTo, setReplyTo] = useState<ThreadItem | null>(null);
  const [emojiFor, setEmojiFor] = useState<string | null>(null);
  const [gifOpen, setGifOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  // Klebt die Ansicht am Ende, solange man unten ist. Nur die Nachrichtenliste scrollt (kein scrollIntoView: das schob die ganze Seite mit
  // und ließ sie hüpfen), und wachsen Bilder oder Zitate nach, rutscht die Liste mit nach unten.
  const stickRef = useRef(true);

  function toBottom() {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }

  useEffect(() => {
    stickRef.current = true;
    toBottom();
  }, [items.length, typingNames.length]);

  useEffect(() => {
    const content = contentRef.current;
    if (!content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (stickRef.current) toBottom();
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  function submit() {
    const text = draft;
    if (!text.trim() && !image.pending && !quoteDraft) return;
    const attached = image.take();
    const reply = replyTo;
    const quoted = quoteDraft;
    // Bis der Server geantwortet hat, bleibt der Text im Browser vorgemerkt (Neuladen, Server hängt)
    const unsent = outbox.hold(text);
    setDraft("");
    setReplyTo(null);
    onClearQuote?.();
    void onSend(text, attached, reply?.id, quoted)
      .catch(() => false)
      .then((ok) => {
      outbox.release(unsent);
      if (ok) return;
      if (quoted) onRestoreQuote?.(quoted);
      setDraft((d) => (d ? `${text}\n\n${d}` : text));
      setReplyTo((r) => r ?? reply);
      if (attached) image.restore(attached);
    });
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {gifOpen && onSendGif && (
        // Kleines Fenster über der Eingabe, nie höher als der Chat selbst (er ist oft niedrig: sonst würde es oben abgeschnitten)
        <div className="absolute bottom-[3.75rem] left-2 z-20 h-[min(21rem,calc(100%-4.5rem))] w-[min(20rem,calc(100%-1rem))]">
          <GifPicker
            fill
            onPick={(url) => {
              setGifOpen(false);
              void onSendGif(url);
            }}
            onClose={() => setGifOpen(false)}
          />
        </div>
      )}
      <div
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="flex-1 overflow-y-auto overscroll-contain px-3 py-3 [overflow-anchor:none]"
      >
        <div ref={contentRef}>
        {items.length === 0 && (
          <p className="py-6 text-center text-xs text-muted">
            Noch keine Nachrichten.
          </p>
        )}
        <div className="flex flex-col gap-1.5">
          {items.map((m, i) => {
            const prev = items[i - 1];
            const newSender =
              !prev || prev.mine !== m.mine || prev.name !== m.name;
            const systemText = parseSystemMessage(m.text);
            if (systemText) {
              return (
                <p key={m.id} className="py-0.5 text-center text-[11px] text-muted">
                  {systemText}
                </p>
              );
            }
            return (
              <SwipeToReply
                key={m.id}
                onReply={() => {
                  setReplyTo(m);
                  setActiveId(null);
                }}
                disabled={!onReact || !!m.pending || editingId === m.id}
                className={`flex flex-col ${m.mine ? "items-end" : "items-start"} ${showNames && !m.mine ? "pl-6" : ""}`}
              >
                {showNames && !m.mine && (
                  <span className="absolute bottom-0 left-0">
                    <ZoomAvatar name={m.name} avatarUrl={m.avatarUrl} size={20} />
                  </span>
                )}
                {showNames && !m.mine && newSender && (
                  <span
                    className={`mb-0.5 flex items-center gap-1.5 px-1 text-[11px] font-semibold ${m.characterId ? SENDER_COLOR_CLASS : "text-fg-soft"}`}
                    style={senderColorStyle(m.characterId)}
                  >
                    {m.name}
                    {m.senderId && <NameBadge userId={m.senderId} symbolOnly />}
                  </span>
                )}
                {editingId === m.id ? (
                  <div className="flex w-[85%] flex-col gap-1">
                    <textarea
                      value={editDraft}
                      autoFocus
                      rows={2}
                      onChange={(e) => setEditDraft(e.target.value)}
                      className="resize-none rounded-2xl border border-accent bg-surface px-3 py-1.5 text-sm text-fg outline-none"
                    />
                    <div className="flex justify-end gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="text-muted hover:text-fg"
                      >
                        Abbrechen
                      </button>
                      <button
                        type="button"
                        disabled={!editDraft.trim()}
                        onClick={() => {
                          onEdit?.(m.id, editDraft);
                          setEditingId(null);
                          setActiveId(null);
                        }}
                        className="font-medium text-accent disabled:opacity-40"
                      >
                        Speichern
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    onClick={
                      !m.pending && ((m.mine && onEdit) || onReact)
                        ? () => setActiveId(activeId === m.id ? null : m.id)
                        : undefined
                    }
                    className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl text-sm ${
                      m.imageUrl ? "p-1" : "px-3 py-1.5"
                    } ${
                      m.mine
                        ? "rounded-br-md bg-accent-strong text-on-accent-strong"
                        : "rounded-bl-md bg-surface-2 text-fg"
                    } ${(m.mine && onEdit) || onReact ? "cursor-pointer" : ""} ${m.pending ? "opacity-60" : ""}`}
                  >
                    {m.replyTo && (
                      <div className={`mb-1 rounded-lg border-l-2 border-current/50 bg-black/10 px-2 py-1 text-xs ${m.imageUrl ? "mx-1 mt-1" : ""}`}>
                        <span className="block font-semibold">{m.replyTo.name}</span>
                        <span className="line-clamp-2 opacity-90">{m.replyTo.text}</span>
                      </div>
                    )}
                    {m.quote && <QuoteCard quote={m.quote} className={m.imageUrl ? "mx-1 mt-1" : ""} />}
                    {m.imageUrl && (
                      <ChatMedia url={m.imageUrl} size="sm" />
                    )}
                    {m.text && (
                      <div className={m.imageUrl ? "px-2 pb-0.5 pt-1" : ""}>
                        <SpoilerText text={m.text} />
                        {m.edited && <span className="ml-1 text-[10px] opacity-70">bearbeitet</span>}
                      </div>
                    )}
                  </div>
                )}
                {m.reactions && m.reactions.length > 0 && (
                  <div className={`mt-0.5 flex flex-wrap gap-1 ${m.mine ? "justify-end" : ""}`}>
                    {m.reactions.map((r) => (
                      <button
                        key={r.emoji}
                        type="button"
                        title={r.names}
                        onClick={() => onReact?.(m.id, r.emoji)}
                        className={`flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] transition ${
                          r.mine ? "bg-accent-strong/20 text-accent ring-1 ring-accent/40" : "bg-surface-2 text-fg-soft"
                        }`}
                      >
                        <EmojiText text={r.emoji} />
                        <span>{r.count}</span>
                      </button>
                    ))}
                  </div>
                )}
                {activeId === m.id && editingId !== m.id && !m.pending && (
                  <div className="mt-1 flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11px]">
                    {onReact && (
                      <>
                        <span className="flex items-center gap-0.5">
                          {QUICK_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => {
                                onReact(m.id, emoji);
                                setActiveId(null);
                              }}
                              className="flex h-6 w-6 items-center justify-center rounded-full text-sm transition hover:bg-surface-2"
                            >
                              {emoji}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setEmojiFor(m.id)}
                            aria-label="Weitere Reaktionen"
                            title="Weitere Reaktionen"
                            className="flex h-6 w-6 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg"
                          >
                            <SmilePlus className="h-3.5 w-3.5" strokeWidth={2} />
                          </button>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setReplyTo(m);
                            setActiveId(null);
                          }}
                          className="flex items-center gap-1 text-muted hover:text-fg"
                        >
                          <CornerUpLeft className="h-3 w-3" strokeWidth={2} />
                          Antworten
                        </button>
                      </>
                    )}
                    {m.mine && onEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(m.id);
                            setEditDraft(m.text);
                          }}
                          className="text-muted hover:text-fg"
                        >
                          Bearbeiten
                        </button>
                        <button
                          type="button"
                          onClick={async () =>
                            (await confirmDialog({ message: "Diese Nachricht wirklich löschen?", confirmLabel: "Löschen", danger: true })) &&
                            onDelete?.(m.id)
                          }
                          className="text-muted hover:text-red-500"
                        >
                          Löschen
                        </button>
                      </>
                    )}
                  </div>
                )}
              </SwipeToReply>
            );
          })}
          <TypingLine names={typingNames} className="px-1" />
        </div>
        </div>
      </div>
      {(error || image.error) && (
        <p className="px-3 pb-1 text-xs text-red-600 dark:text-red-400">
          {error ?? image.error}
        </p>
      )}
      <UnsentNote show={outbox.recovered} className="px-3 pb-1" />
      {quoteDraft && (
        <div className="mx-2 mb-1 flex items-start gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs text-fg-soft">
          <Quote className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={2} />
          <QuoteCard quote={quoteDraft.quote} compact className="min-w-0 flex-1" />
          <button type="button" onClick={onClearQuote} aria-label="Zitat entfernen" className="shrink-0 text-muted hover:text-fg">
            <X className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </div>
      )}
      {replyTo && (
        <div className="mx-2 mb-1 flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-1 text-xs text-fg-soft">
          <CornerUpLeft className="h-3 w-3 shrink-0" strokeWidth={2} />
          <span className="min-w-0 flex-1 truncate">
            Antwort an <b className="font-semibold">{replyTo.mine ? "dich" : replyTo.name || "…"}</b>: {replyTo.text || (replyTo.imageUrl ? "Anhang" : "")}
          </span>
          <button type="button" onClick={() => setReplyTo(null)} aria-label="Antwort abbrechen" className="shrink-0 text-muted hover:text-fg">
            <X className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </div>
      )}
      {image.pending && (
        <div className="relative mx-3 mb-2 w-fit">
          <AttachmentPreview url={image.pending.previewUrl} className="max-h-28" />
          <button
            type="button"
            onClick={image.clear}
            title="Anhang entfernen"
            aria-label="Anhang entfernen"
            className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-fg text-app shadow"
          >
            <X className="h-3 w-3" strokeWidth={2.5} />
          </button>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex items-end gap-2 border-t border-line p-2"
      >
        <CustomEmojiPicker
          className="flex h-9 w-9 items-center justify-center rounded-full text-fg-soft transition hover:bg-surface-2 hover:text-fg"
          onPick={(t) => setDraft((d) => d + t)}
        />
        <label
          title="Bild oder Video senden"
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-soft transition hover:bg-surface-2 hover:text-fg"
        >
          <ImagePlus className="h-[18px] w-[18px]" strokeWidth={1.75} />
          <input type="file" accept="image/*,video/*" onChange={image.pick} className="hidden" />
        </label>
        {onSendGif && (
          <button
            type="button"
            onClick={() => setGifOpen((v) => !v)}
            aria-expanded={gifOpen}
            title="GIF senden"
            className="flex h-9 shrink-0 items-center justify-center rounded-full px-2 text-[11px] font-bold tracking-wide text-fg-soft transition hover:bg-surface-2 hover:text-fg"
          >
            GIF
          </button>
        )}
        <textarea
          value={draft}
          rows={1}
          maxLength={4000}
          onChange={(e) => {
            setDraft(e.target.value);
            if (e.target.value) onTyping?.();
          }}
          onKeyDown={(e) => {
            if (isSendKey(e, enterSends)) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Nachricht…"
          className="max-h-24 min-h-9 flex-1 resize-none rounded-2xl border border-line bg-surface px-3 py-1.5 text-sm text-fg outline-none focus:border-accent"
        />
        <button
          type="submit"
          disabled={!draft.trim() && !image.pending && !quoteDraft}
          aria-label="Senden"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-strong text-on-accent-strong transition hover:opacity-90 disabled:opacity-40"
        >
          <SendHorizontal className="h-4 w-4" strokeWidth={2} />
        </button>
      </form>
      {emojiFor && onReact && (
        <EmojiPickerDialog
          onClose={() => setEmojiFor(null)}
          onPick={(emoji) => {
            onReact(emojiFor, emoji);
            setEmojiFor(null);
            setActiveId(null);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

type AccountMember = { id: string; name: string; avatarUrl: string | null };

// Reaktionen einer Nachricht nach Emoji zusammenfassen (Anzahl, ob man selbst dabei ist, wer reagiert hat)
function groupReactions(
  rows: { emoji: string; user_id: string }[],
  userId: string,
  nameOf: (id: string) => string,
  isMine: (id: string) => boolean = (id) => id === userId,
) {
  const by = new Map<string, string[]>();
  for (const r of rows) by.set(r.emoji, [...(by.get(r.emoji) ?? []), r.user_id]);
  return [...by.entries()].map(([emoji, ids]) => ({ emoji, count: ids.length, mine: ids.some(isMine), names: ids.map(nameOf).join(", ") }));
}

function AccountThread({
  chatId,
  userId,
  initial,
  initialReactions,
  members,
  quoteDraft,
  onQuoteChange,
  alwaysNames = false,
}: {
  chatId: string;
  userId: string;
  initial: AccountMessage[];
  initialReactions: AccountReaction[];
  members: AccountMember[];
  quoteDraft?: QuoteDraft | null;
  onQuoteChange?: (draft: QuoteDraft | null) => void;
  // Namen der Absender:innen auch im Zweier-Chat zeigen (Szenen-Chat)
  alwaysNames?: boolean;
}) {
  const names = new Map(members.map((m) => [m.id, m]));
  const grouped = alwaysNames || members.length > 2;
  const { messages, reactions, error, send, sendGif, edit, remove, toggleReaction } = useAccountChat(
    chatId,
    userId,
    initial,
    {},
    undefined,
    initialReactions,
  );
  const nameOf = (id: string) => (id === userId ? "Du" : (names.get(id)?.name ?? "Ehemaliges Mitglied"));
  const typing = useTyping(`account-typing-${chatId}`, userId, names.get(userId)?.name ?? "");
  const clearTyping = typing.clear;
  const lastIncomingId = [...messages].reverse().find((m) => m.sender_id !== userId)?.id;
  useEffect(() => {
    clearTyping();
  }, [lastIncomingId, clearTyping]);
  const items: ThreadItem[] = messages.map((m) => ({
    id: m.id,
    mine: m.sender_id === userId,
    name: grouped ? (names.get(m.sender_id)?.name ?? "Ehemaliges Mitglied") : "",
    senderId: grouped ? m.sender_id : undefined,
    characterId: grouped ? m.sender_id : undefined,
    avatarUrl: names.get(m.sender_id)?.avatarUrl ?? null,
    text: m.content,
    imageUrl: m.image_url,
    pending: m.pending,
    quote: m.quote ?? null,
    replyTo: m.reply_to_id
      ? (() => {
          const target = messages.find((x) => x.id === m.reply_to_id);
          return target
            ? { name: nameOf(target.sender_id), text: target.content.replace(/\s+/g, " ").trim().slice(0, 90) || (target.image_url ? "Anhang" : "") }
            : { name: "Nachricht", text: "Nicht mehr vorhanden" };
        })()
      : null,
    reactions: groupReactions(reactions.filter((r) => r.message_id === m.id), userId, nameOf),
  }));
  return (
    <MiniThread
      draftKey={`draft:account-chat:${chatId}`}
      items={items}
      error={error}
      showNames={grouped}
      onReact={(id, emoji) => void toggleReaction(id, emoji)}
      typingNames={typing.names.length ? (grouped ? [typing.names.filter(Boolean).join(", ")] : [""]) : []}
      onTyping={typing.announce}
      onSend={send}
      onSendGif={sendGif}
      quoteDraft={quoteDraft}
      onClearQuote={() => onQuoteChange?.(null)}
      onRestoreQuote={(d) => onQuoteChange?.(d)}
      onEdit={(id, t) => void edit(id, t)}
      onDelete={(id) => void remove(id)}
    />
  );
}

export function AccountMiniRoom({
  chatId,
  userId,
  quoteDraft,
  onQuoteChange,
  alwaysNames = false,
}: {
  chatId: string;
  userId: string;
  // Zitat aus der Szene für die nächste Nachricht (nur im Chat einer Szene)
  quoteDraft?: QuoteDraft | null;
  onQuoteChange?: (draft: QuoteDraft | null) => void;
  // Absender:innen immer mit Namen zeigen, auch wenn nur zwei im Chat sind (Szenen-Chat)
  alwaysNames?: boolean;
}) {
  const [initial, setInitial] = useState<AccountMessage[] | null>(null);
  const [initialReactions, setInitialReactions] = useState<AccountReaction[] | null>(null);
  const [members, setMembers] = useState<AccountMember[]>([]);
  const themeStyle = useChatThemeStyle("account", chatId, userId);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("account_messages")
      .select("id, sender_id, content, image_url, reply_to_id, pinned_at, mentioned_user_ids, quote, created_at, updated_at")
      .eq("chat_id", chatId)
      .order("created_at", { ascending: false })
      .limit(60)
      .then(({ data }) => {
        if (!cancelled) setInitial([...(data ?? [])].reverse());
      });
    createClient()
      .from("account_message_reactions")
      .select("message_id, user_id, emoji, account_messages!inner(chat_id)")
      .eq("account_messages.chat_id", chatId)
      .returns<AccountReaction[]>()
      .then(({ data }) => {
        if (!cancelled) setInitialReactions((data ?? []).map((r) => ({ message_id: r.message_id, user_id: r.user_id, emoji: r.emoji })));
      });
    createClient()
      .from("account_chat_participants")
      .select("user_id, profiles(username, nickname, avatar_url)")
      .eq("chat_id", chatId)
      .returns<{ user_id: string; profiles: { username: string; nickname: string | null; avatar_url: string | null } | null }[]>()
      .then(({ data }) => {
        if (!cancelled)
          setMembers((data ?? []).map((p) => ({ id: p.user_id, name: p.profiles?.nickname || p.profiles?.username || "Unbekannt", avatarUrl: p.profiles?.avatar_url ?? null })));
      });
    return () => {
      cancelled = true;
    };
  }, [chatId]);

  if (!initial || !initialReactions)
    return <p className="p-6 text-center text-xs text-muted">Lädt…</p>;
  return (
    <div style={themeStyle} className="flex min-h-0 flex-1 flex-col text-fg">
      <AccountThread key={chatId} chatId={chatId} userId={userId} initial={initial} initialReactions={initialReactions} members={members} quoteDraft={quoteDraft} onQuoteChange={onQuoteChange} alwaysNames={alwaysNames} />
    </div>
  );
}

// ---------------------------------------------------------------------------

type RpRow = {
  id: string;
  character_id: string;
  content: string;
  image_url: string | null;
  shared_post_id: string | null;
  story_id: string | null;
  created_at: string;
  updated_at?: string | null;
  pending?: boolean;
};
type Who = { id: string; name: string; avatar_url: string | null; owner_id?: string };

function RpThread({
  chatId,
  userId,
  activeCharacterId,
  people: initialPeople,
  initial,
}: {
  chatId: string;
  userId: string;
  activeCharacterId: string;
  people: Record<string, Who>;
  initial: RpRow[];
}) {
  const [rows, setRows] = useState(initial);
  // Wer im Chat schreibt: wer erst nach dem Öffnen dazukam (oder keine Teilnehmer:in mehr ist), wird beim ersten Eintreffen nachgeladen,
  // sonst stünde bei allen Neuen „?“ und in Gruppen sähe es aus, als schriebe immer dieselbe Figur.
  const [loadedPeople, setLoadedPeople] = useState<Record<string, Who>>({});
  const people = { ...initialPeople, ...loadedPeople };
  const requested = useRef(new Set<string>());
  const initialPeopleRef = useRef(initialPeople);
  function loadSender(characterId: string) {
    if (requested.current.has(characterId)) return;
    requested.current.add(characterId);
    createClient()
      .from("characters")
      .select("id, name, avatar_url, owner_id")
      .eq("id", characterId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setLoadedPeople((prev) => ({ ...prev, [data.id]: data as Who }));
      });
  }
  const [error, setError] = useState<string | null>(null);
  const [reactionRows, setReactionRows] = useState<{ id: string; message_id: string; character_id: string; emoji: string }[]>([]);
  const rowIdsRef = useRef(new Set(initial.map((r) => r.id)));
  const typing = useTyping(`chat-${chatId}`, activeCharacterId, people[activeCharacterId]?.name ?? "");

  // Reaktionen der geladenen Nachrichten
  useEffect(() => {
    const ids = initial.map((r) => r.id);
    if (ids.length === 0) return;
    createClient()
      .from("reactions")
      .select("id, message_id, character_id, emoji")
      .in("message_id", ids)
      .then(({ data }) => {
        if (data) setReactionRows(data as typeof reactionRows);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Absender früherer Nachrichten, die nicht mehr in der Teilnehmerliste stehen
  useEffect(() => {
    for (const id of new Set(initial.map((r) => r.character_id))) if (!initialPeopleRef.current[id]) loadSender(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useMarkRead(userId, "rp", chatId, newestAt(rows, (m) => m.character_id !== activeCharacterId), activeCharacterId);

  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  });

  useEffect(() => {
    const supabase = createClient();
    // Was zwischen Laden und Zuhören oder während einer Pause (Handy im Hintergrund) ankam, nachholen
    const catchUp = async () => {
      // Ab der neuesten Nachricht anderer Figuren: eigene tragen kurz nach dem Senden noch die Uhrzeit des Geräts
      const since = newestAt(rowsRef.current, (m) => m.character_id !== activeCharacterId) ?? newestAt(rowsRef.current, () => true);
      let query = supabase.from("messages").select("id, character_id, content, image_url, shared_post_id, story_id, created_at, updated_at").eq("chat_id", chatId);
      if (since) query = query.gt("created_at", since);
      const { data } = await query.order("created_at", { ascending: true }).limit(60).returns<RpRow[]>();
      if (!data?.length) return;
      for (const m of data) if (!initialPeopleRef.current[m.character_id]) loadSender(m.character_id);
      setRows((prev) => {
        const have = new Set(prev.map((m) => m.id));
        const missed = data.filter((m) => !have.has(m.id));
        return missed.length ? [...prev, ...missed].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)) : prev;
      });
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void catchUp();
    };
    document.addEventListener("visibilitychange", onVisible);
    const channel = supabase
      .channel(`bubble-rp-${chatId}-${Math.random().toString(36).slice(2, 8)}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `chat_id=eq.${chatId}`,
        },
        (payload) => {
          const row = payload.new as RpRow;
          if (!initialPeopleRef.current[row.character_id]) loadSender(row.character_id);
          setRows((prev) =>
            prev.some((m) => m.id === row.id)
              ? prev.map((m) => (m.id === row.id ? row : m))
              : [...prev, row],
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages", filter: `chat_id=eq.${chatId}` },
        (payload) => {
          const row = payload.new as RpRow;
          setRows((prev) => prev.map((m) => (m.id === row.id ? { ...m, content: row.content, updated_at: row.updated_at } : m)));
        },
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "messages" },
        (payload) => {
          const id = (payload.old as { id?: string }).id;
          if (id) setRows((prev) => prev.filter((m) => m.id !== id));
        },
      )
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "reactions" }, (payload) => {
        const row = payload.new as { id: string; message_id: string | null; character_id: string; emoji: string };
        if (!row.message_id || !rowIdsRef.current.has(row.message_id)) return;
        const r = row as { id: string; message_id: string; character_id: string; emoji: string };
        setReactionRows((prev) => (prev.some((x) => x.id === r.id) ? prev : [...prev, r]));
        if (!initialPeopleRef.current[r.character_id]) loadSender(r.character_id);
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "reactions" }, (payload) => {
        const id = (payload.old as { id?: string }).id;
        if (id) setReactionRows((prev) => prev.filter((x) => x.id !== id));
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void catchUp();
      });
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [chatId, activeCharacterId]);

  useEffect(() => {
    rowIdsRef.current = new Set(rows.map((r) => r.id));
  }, [rows]);

  async function edit(id: string, text: string) {
    const err = await updateMessage(id, text);
    if (err) return setError(err);
    setRows((prev) => prev.map((m) => (m.id === id ? { ...m, content: text.trim(), updated_at: new Date().toISOString() } : m)));
  }

  async function remove(id: string) {
    const err = await deleteMessage(id, chatId);
    if (err) return setError(err);
    setRows((prev) => prev.filter((m) => m.id !== id));
  }

  async function react(messageId: string, emoji: string) {
    const mine = reactionRows.find((r) => r.message_id === messageId && r.emoji === emoji && (r.character_id === activeCharacterId || people[r.character_id]?.owner_id === userId));
    // sofort anzeigen, der Server-Stand kommt per Echtzeit nach
    if (mine) setReactionRows((prev) => prev.filter((r) => r.id !== mine.id));
    else setReactionRows((prev) => [...prev, { id: `tmp-${messageId}-${emoji}`, message_id: messageId, character_id: activeCharacterId, emoji }]);
    const err = await toggleMessageReaction({ messageId, characterId: mine?.character_id ?? activeCharacterId }, emoji);
    if (err) {
      setError(err);
      setReactionRows((prev) => (mine ? [...prev, mine] : prev.filter((r) => r.id !== `tmp-${messageId}-${emoji}`)));
    }
  }

  async function send(text: string, image: PickedImage | null): Promise<boolean> {
    const content = text.trim();
    if (!content && !image) return false;
    const id = crypto.randomUUID();
    setError(null);
    setRows((prev) => [
      ...prev,
      {
        id,
        character_id: activeCharacterId,
        content,
        image_url: image?.previewUrl ?? null,
        shared_post_id: null,
        story_id: null,
        created_at: new Date().toISOString(),
        pending: true,
      },
    ]);
    const fail = (message: string) => {
      setRows((prev) => prev.filter((m) => m.id !== id));
      setError(message);
      return false;
    };
    // Scheitert der Aufruf selbst (Netz weg, Server nicht erreichbar), bleibt die Nachricht nicht hängen und der Text kommt zurück
    try {
      let imageUrl: string | null = null;
      if (image) {
        const uploaded = await uploadChatImage(chatId, image.file);
        if ("error" in uploaded) return fail(uploaded.error);
        imageUrl = uploaded.url;
      }
      const err = await guardSend(() =>
        sendMessage(chatId, activeCharacterId, content, imageUrl, {
          id,
        }),
        { retry: true },
      );
      if (err) return fail(err);
      setRows((prev) =>
        prev.map((m) => (m.id === id ? { ...m, pending: false, image_url: imageUrl ?? m.image_url } : m)),
      );
      if (image) URL.revokeObjectURL(image.previewUrl);
      return true;
    } catch {
      return fail(sendFailedMessage());
    }
  }

  // GIF per Link (Giphy/Tenor) senden: kein Hochladen
  async function sendGif(url: string): Promise<boolean> {
    const id = crypto.randomUUID();
    setError(null);
    setRows((prev) => [
      ...prev,
      { id, character_id: activeCharacterId, content: "", image_url: url, shared_post_id: null, story_id: null, created_at: new Date().toISOString(), pending: true },
    ]);
    const err = await guardSend(() => sendMessage(chatId, activeCharacterId, "", url, { id }), { retry: true });
    if (err) {
      setRows((prev) => prev.filter((m) => m.id !== id));
      setError(err);
      return false;
    }
    setRows((prev) => prev.map((m) => (m.id === id ? { ...m, pending: false } : m)));
    return true;
  }

  const items: ThreadItem[] = rows.map((m) => ({
    id: m.id,
    // Eigen ist, was von einer meiner Figuren stammt (nicht nur von der gerade gewählten)
    mine: m.character_id === activeCharacterId || people[m.character_id]?.owner_id === userId,
    characterId: m.character_id,
    name: people[m.character_id]?.name ?? "?",
    avatarUrl: people[m.character_id]?.avatar_url ?? null,
    text: parseSystemMessage(m.content) ? m.content : m.image_url && !m.content.trim() ? "" : messagePreview(m),
    imageUrl: m.image_url,
    pending: m.pending,
    edited: !!m.updated_at,
    reactions: groupReactions(
      reactionRows.filter((r) => r.message_id === m.id).map((r) => ({ emoji: r.emoji, user_id: r.character_id })),
      activeCharacterId,
      (id) => people[id]?.name ?? "?",
      (id) => id === activeCharacterId || people[id]?.owner_id === userId,
    ),
  }));
  return (
    <MiniThread
      draftKey={`draft:chat:${chatId}`}
      items={items}
      error={error}
      onEdit={(id, t) => void edit(id, t)}
      onDelete={(id) => void remove(id)}
      onReact={(id, emoji) => void react(id, emoji)}
      showNames={Object.keys(people).length > 2}
      typingNames={typing.names}
      onTyping={typing.announce}
      onSend={send}
      onSendGif={sendGif}
    />
  );
}

export function RpMiniRoom({
  chatId,
  userId,
  activeCharacterId,
}: {
  chatId: string;
  userId: string;
  activeCharacterId: string;
}) {
  const [state, setState] = useState<{
    rows: RpRow[];
    people: Record<string, Who>;
  } | null>(null);
  const themeStyle = useChatThemeStyle("rp", chatId, userId);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all([
      supabase
        .from("messages")
        .select(
          "id, character_id, content, image_url, shared_post_id, story_id, created_at, updated_at",
        )
        .eq("chat_id", chatId)
        .order("created_at", { ascending: false })
        .limit(60),
      supabase
        .from("chat_participants")
        .select("characters(id, name, avatar_url, owner_id)")
        .eq("chat_id", chatId),
    ]).then(([{ data: rows }, { data: parts }]) => {
      if (cancelled) return;
      const people: Record<string, Who> = {};
      for (const p of (parts ?? []) as unknown as { characters: Who }[])
        people[p.characters.id] = p.characters;
      setState({ rows: [...((rows ?? []) as RpRow[])].reverse(), people });
    });
    return () => {
      cancelled = true;
    };
  }, [chatId]);

  if (!state)
    return <p className="p-6 text-center text-xs text-muted">Lädt…</p>;
  return (
    <div style={themeStyle} className="flex min-h-0 flex-1 flex-col text-fg">
      <RpThread
        key={chatId}
        chatId={chatId}
        userId={userId}
        activeCharacterId={activeCharacterId}
        people={state.people}
        initial={state.rows}
      />
    </div>
  );
}
