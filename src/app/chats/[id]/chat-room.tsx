"use client";

import { useStoredText } from "@/lib/use-stored-text";
import { guardSend, sendFailedMessage } from "@/lib/send-error";
import { UnsentNote } from "@/components/unsent-note";
import { confirmDialog, alertDialog } from "@/components/confirm-dialog";
import { CustomEmojiPicker } from "@/components/custom-emoji-picker";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, CornerUpLeft, ImagePlus, Pencil, Plus, SendHorizontal, UserPlus, Users, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { newestAt } from "@/lib/read-marks";
import { useMarkRead } from "@/lib/use-mark-read";
import { RP_MESSAGE_SELECT } from "@/lib/rp-message-select";
import { CharacterAvatar } from "@/components/character-avatar";
import { ZoomAvatar } from "@/components/zoom-avatar";
import { AvatarUpload } from "@/components/avatar-upload";
import { resizeImage } from "@/lib/image-resize";
import { chatImageError, previewUrlFor } from "@/lib/chat-image";
import { AttachmentPreview } from "@/components/chat-media";
import { isVideoUrl } from "@/lib/chat-media-url";
import { aggregateReactions } from "@/lib/reactions";
import { parseSystemMessage } from "@/lib/system-message";
import { addChatParticipant, deleteChat, deleteMessage, leaveChat, removeChatParticipant, setChatAdmin, renameChat, sendMessage, setChatArchived, setChatMuted, updateMessage } from "../actions";
import { GifPicker } from "@/components/gif-picker";
import { isSendKey, useEnterSends } from "@/lib/send-pref";
import { encodeMentionsInText, findMentionQuery, firstName, type MentionQuery } from "@/components/mention-textarea";
import { MENTION_REGEX, plainMentions } from "@/lib/mentions";
import { PresenceBadge } from "@/components/character-presence";
import { MessageBubble } from "./message-bubble";
import { ChatThemePicker } from "@/components/chat-theme-picker";
import { chatThemeStyle, type ChatTheme } from "@/lib/chat-theme";
import { usePageBackground } from "@/lib/use-page-background";
import { useIsDark } from "@/lib/use-dark";
import { keepScrollAnchor } from "@/lib/keep-scroll";
import type { Character, Message } from "@/lib/types";
import { UPLOAD_CACHE } from "@/lib/upload-cache";
import { SearchSelect } from "@/components/search-select";

const OLDER_PAGE = 100;

// „n online“ bei einer Gruppe (nichts, wenn niemand online ist)
function GroupOnline({ online }: { online: number }) {
  if (online === 0) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
      <span aria-hidden className="h-2 w-2 rounded-full bg-emerald-500" />
      {online} online
    </span>
  );
}

// Gemerkte Erwähnungen aus dem Browser-Speicher lesen
function parseMentions(raw: string): { name: string; id: string }[] {
  try {
    const list: unknown = JSON.parse(raw || "[]");
    return Array.isArray(list) ? (list as { name: string; id: string }[]) : [];
  } catch {
    return [];
  }
}

export function ChatRoom({
  chatId,
  userId,
  title,
  isGroup,
  avatarUrl,
  canDelete,
  isGroupAdmin,
  adminIds,
  creatorId,
  participants,
  availableCharacters,
  initialMessages,
  olderBefore = null,
  activeCharacter,
  myCharacterIds,
  initialReads,
  initialMuted,
  initialArchived = false,
  initialTheme,
}: {
  chatId: string;
  userId: string;
  title: string;
  isGroup: boolean;
  avatarUrl: string | null;
  canDelete: boolean;
  // Gruppen-Admin (Ersteller:in oder von einem Admin ernannt): Mitglieder hinzufügen/entfernen, Admins ernennen, Gruppe umbenennen
  isGroupAdmin: boolean;
  adminIds: string[];
  creatorId: string;
  participants: Character[];
  availableCharacters: Character[];
  initialMessages: Message[];
  // Zeitpunkt der ältesten geladenen Nachricht, wenn es davor noch frühere gibt
  olderBefore?: string | null;
  activeCharacter: Character;
  myCharacterIds: string[];
  // Lesezeitpunkte der anderen Teilnehmer:innen (für "Gelesen")
  initialReads: { user_id: string; last_read_at: string }[];
  initialMuted: boolean;
  initialArchived?: boolean;
  initialTheme: ChatTheme;
}) {
  // Reaktionen gehören dem aktiven Charakter: nur seine zählen als "von mir".
  const myCharacterIdSet = new Set([activeCharacter.id]);
  const [messages, setMessages] = useState(initialMessages);
  const [olderCursor, setOlderCursor] = useState<string | null>(olderBefore);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [receiptsOpen, setReceiptsOpen] = useState(false);
  const holdScroll = useRef(false);
  // Entwurf pro Chat im Browser merken (übersteht Tab-Wechsel und Neuladen), samt der darin erwähnten Charaktere
  const [draft, setDraft, outbox] = useStoredText(`draft:chat:${chatId}`);
  const enterSends = useEnterSends();
  const [sending, setSending] = useState(false);
  const [pendingImage, setPendingImage] = useState<{ file: File; previewUrl: string } | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [reads, setReads] = useState(initialReads);
  const [muted, setMuted] = useState(initialMuted);
  const [archived, setArchived] = useState(initialArchived);
  const router = useRouter();
  const [theme, setTheme] = useState(initialTheme);
  const dark = useIsDark();
  const themeStyle = chatThemeStyle(theme, dark);
  usePageBackground(themeStyle?.backgroundColor as string | undefined);
  const [gifOpen, setGifOpen] = useState(false);
  // Handy: Bild, GIF und Emoji liegen hinter einem „+“
  const [plusOpen, setPlusOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const plusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!plusOpen) return;
    const onDown = (e: PointerEvent) => !plusRef.current?.contains(e.target as Node) && setPlusOpen(false);
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [plusOpen]);
  const [storedMentions, setStoredMentions] = useStoredText(`draft:chat-mentions:${chatId}`);
  const mentions = useMemo(() => parseMentions(storedMentions), [storedMentions]);
  const [editMentions, setEditMentions] = useState<{ name: string; id: string }[]>([]);
  const [mentionQuery, setMentionQuery] = useState<MentionQuery | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const [typing, setTyping] = useState<Record<string, { name: string; until: number }>>({});
  const channelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);
  const lastTypingSent = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  // Nur ans Ende springen, wenn man ohnehin unten liest (sonst reißt jede neue Nachricht das Scrollen weg)
  const stickToBottom = useRef(true);
  const supabase = createClient();
  const addAction = addChatParticipant.bind(null, chatId);
  const [addError, addFormAction, addPending] = useActionState(addAction, null);
  const renameAction = renameChat.bind(null, chatId);
  const [renameError, renameFormAction, renamePending] = useActionState(renameAction, null);
  const wasRenamePending = useRef(false);

  useEffect(() => {
    if (wasRenamePending.current && !renamePending && !renameError) setRenaming(false);
    wasRenamePending.current = renamePending;
  }, [renamePending, renameError]);

  // Gelesen ist, was angezeigt wird: bis zur neuesten Nachricht, die nicht von der gerade gewählten Figur stammt
  useMarkRead(userId, "rp", chatId, newestAt(messages, (m) => m.character_id !== activeCharacter.id), activeCharacter.id);

  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  });

  // Was zwischen Laden und Zuhören oder während einer Pause (Handy im Hintergrund) ankam, nachholen
  async function catchUp() {
    // Ab der neuesten fremden Nachricht: eigene tragen kurz nach dem Senden noch die Uhrzeit des Geräts
    const since = newestAt(messagesRef.current, (m) => !myCharacterIds.includes(m.character_id)) ?? newestAt(messagesRef.current, () => true);
    let query = supabase.from("messages").select(RP_MESSAGE_SELECT).eq("chat_id", chatId);
    if (since) query = query.gt("created_at", since);
    const { data } = await query.order("created_at", { ascending: true }).limit(100).returns<Message[]>();
    if (!data?.length) return;
    setMessages((prev) => {
      const have = new Set(prev.map((m) => m.id));
      const missed = data.filter((m) => !have.has(m.id));
      return missed.length ? [...prev, ...missed].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)) : prev;
    });
  }

  // Zusatzdaten (geteilter Beitrag / Story) einer neu eingetroffenen Nachricht nachladen.
  async function loadExtras(row: Omit<Message, "characters">) {
    const patch: Partial<Message> = {};
    if (row.shared_post_id) {
      const { data } = await supabase
        .from("posts")
        .select("id, content, media_url, media_type, media_urls, characters!posts_character_id_fkey(name, username, avatar_url)")
        .eq("id", row.shared_post_id)
        .maybeSingle();
      if (data) patch.shared_post = data as unknown as Message["shared_post"];
    }
    if (row.story_id) {
      const { data } = await supabase
        .from("stories")
        .select("id, image_url, video_url, bg, text_content, expires_at")
        .eq("id", row.story_id)
        .maybeSingle();
      if (data) patch.story = data as Message["story"];
    }
    if (Object.keys(patch).length) {
      setMessages((prev) => prev.map((m) => (m.id === row.id ? { ...m, ...patch } : m)));
    }
  }

  // Wer im Chat schreibt: der Kanal hört seit dem Öffnen zu und kennt nur die damals eingetragenen Figuren. Wer danach dazukam,
  // wird beim ersten Eintreffen nachgeladen; sonst stünden bei neuen Nachrichten weder Name noch Bild und in Gruppen wirkte es,
  // als schriebe immer dieselbe Figur.
  const participantsRef = useRef(participants);
  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);
  const knownSenders = useRef(new Map<string, Character>());
  const requestedSenders = useRef(new Set<string>());
  function loadSender(characterId: string) {
    if (requestedSenders.current.has(characterId)) return;
    requestedSenders.current.add(characterId);
    supabase
      .from("characters")
      .select("*")
      .eq("id", characterId)
      .maybeSingle<Character>()
      .then(({ data }) => {
        if (!data) return;
        knownSenders.current.set(data.id, data);
        setMessages((prev) => prev.map((m) => (m.character_id === data.id && !m.characters ? { ...m, characters: data } : m)));
      });
  }

  useEffect(() => {
    const channel = supabase
      .channel(`chat-${chatId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `chat_id=eq.${chatId}` },
        (payload) => {
          const row = payload.new as Omit<Message, "characters">;
          const character = participantsRef.current.find((p) => p.id === row.character_id) ?? knownSenders.current.get(row.character_id) ?? null;
          if (!character) loadSender(row.character_id);
          setMessages((prev) =>
            prev.some((m) => m.id === row.id)
              ? // bereits optimistisch angezeigt: als zugestellt markieren
                prev.map((m) => (m.id === row.id ? { ...m, ...row, characters: m.characters ?? character, pending: false } : m))
              : [...prev, { ...row, characters: character }],
          );
          if (row.shared_post_id || row.story_id) loadExtras(row);
          if (!myCharacterIds.includes(row.character_id)) {
            setTyping((prev) => {
              const next = { ...prev };
              delete next[row.character_id];
              return next;
            });
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages", filter: `chat_id=eq.${chatId}` },
        (payload) => {
          const row = payload.new as Omit<Message, "characters">;
          setMessages((prev) => prev.map((m) => (m.id === row.id ? { ...m, ...row } : m)));
        },
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "messages" },
        (payload) => {
          const row = payload.old as { id: string };
          setMessages((prev) => prev.filter((m) => m.id !== row.id));
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "chat_reads", filter: `chat_id=eq.${chatId}` },
        (payload) => {
          const row = payload.new as { user_id?: string; last_read_at?: string };
          if (!row.user_id || row.user_id === userId || !row.last_read_at) return;
          setReads((prev) => [...prev.filter((r) => r.user_id !== row.user_id), { user_id: row.user_id!, last_read_at: row.last_read_at! }]);
        },
      )
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const { characterId, name } = payload as { characterId: string; name: string };
        setTyping((prev) => ({ ...prev, [characterId]: { name, until: Date.now() + 4000 } }));
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void catchUp();
      });
    channelRef.current = channel;
    const onVisible = () => {
      if (document.visibilityState === "visible") void catchUp();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId]);

  // "schreibt gerade..." verschwindet nach ein paar Sekunden ohne neues Signal.
  useEffect(() => {
    if (Object.keys(typing).length === 0) return;
    const timer = setInterval(() => {
      setTyping((prev) => {
        const now = Date.now();
        const next = Object.fromEntries(Object.entries(prev).filter(([, v]) => v.until > now));
        return Object.keys(next).length === Object.keys(prev).length ? prev : next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [typing]);

  function announceTyping() {
    const now = Date.now();
    if (now - lastTypingSent.current < 2500) return;
    lastTypingSent.current = now;
    channelRef.current?.send({
      type: "broadcast",
      event: "typing",
      payload: { characterId: activeCharacter.id, name: activeCharacter.name },
    });
  }

  // Beim Öffnen des Chats sofort ans Ende (sanft durch den ganzen Verlauf zu scrollen wäre lang und unruhig); danach sanft bei neuen Nachrichten
  const firstScroll = useRef(true);
  useEffect(() => {
    // Beim Nachladen früherer Nachrichten nicht ans Ende springen
    if (holdScroll.current) {
      holdScroll.current = false;
      return;
    }
    const list = listRef.current;
    if (!list) return;
    const last = messages[messages.length - 1];
    const ownLast = last ? myCharacterIds.includes(last.character_id) : false;
    if (stickToBottom.current || ownLast) {
      list.scrollTo({ top: list.scrollHeight, behavior: firstScroll.current ? "auto" : "smooth" });
      stickToBottom.current = true;
    }
    firstScroll.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length]);

  async function showOlder() {
    if (!olderCursor || loadingOlder) return;
    const restore = keepScrollAnchor(messages.map((m) => `rpmsg-${m.id}`));
    setLoadingOlder(true);
    const { data } = await createClient()
      .from("messages")
      .select(
        "*, characters(id, name, username, avatar_url, theme_accent, owner_id), reactions(emoji, character_id), shared_post:shared_post_id(id, content, media_url, media_type, media_urls, characters!posts_character_id_fkey(name, username, avatar_url)), story:story_id(id, image_url, video_url, bg, text_content, expires_at)",
      )
      .eq("chat_id", chatId)
      .lt("created_at", olderCursor)
      .order("created_at", { ascending: false })
      .limit(OLDER_PAGE + 1)
      .returns<Message[]>();
    setLoadingOlder(false);
    const rows = data ?? [];
    const page = rows.slice(0, OLDER_PAGE);
    setOlderCursor(rows.length > OLDER_PAGE ? page[page.length - 1].created_at : null);
    if (page.length === 0) return;
    holdScroll.current = true;
    setMessages((prev) => {
      const have = new Set(prev.map((m) => m.id));
      return [...page.reverse().filter((m) => !have.has(m.id)), ...prev];
    });
    restore();
  }

  const wasAddPending = useRef(false);
  useEffect(() => {
    if (wasAddPending.current && !addPending && !addError) setShowAddForm(false);
    wasAddPending.current = addPending;
  }, [addPending, addError]);

  function pickImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const problem = chatImageError(file);
    if (problem) {
      setImageError(problem);
      return;
    }
    setImageError(null);
    if (pendingImage) URL.revokeObjectURL(pendingImage.previewUrl);
    setPendingImage({ file, previewUrl: previewUrlFor(file) });
  }

  function clearImage() {
    if (pendingImage) URL.revokeObjectURL(pendingImage.previewUrl);
    setPendingImage(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const content = encodeMentionsInText(draft.trim(), mentions);
    if ((!content && !pendingImage) || sending) return;

    const id = crypto.randomUUID();
    const reply = replyTo;
    const previousImage = pendingImage;
    setImageError(null);
    // Bis der Server geantwortet hat, bleibt der Text im Browser vorgemerkt (Neuladen, Server hängt)
    const unsent = outbox.hold(plainMentions(content));

    // Sofort anzeigen (optimistisch), Bild-Upload und Server laufen im Hintergrund.
    setMessages((prev) => [
      ...prev,
      {
        id,
        chat_id: chatId,
        character_id: activeCharacter.id,
        content,
        image_url: previousImage?.previewUrl ?? null,
        reply_to_id: reply?.id ?? null,
        created_at: new Date().toISOString(),
        characters: activeCharacter,
        reactions: [],
        pending: true,
      },
    ]);
    setDraft("");
    setStoredMentions("");
    setMentionQuery(null);
    setReplyTo(null);
    setPendingImage(null);

    function fail(message: string) {
      outbox.release(unsent);
      setSending(false);
      setMessages((prev) => prev.filter((m) => m.id !== id));
      // Wer inzwischen schon weitergeschrieben hat, behält den neuen Text; der nicht gesendete kommt davor
      setDraft((current) => (current ? `${plainMentions(content)}\n\n${current}` : plainMentions(content)));
      setReplyTo(reply);
      setPendingImage(previousImage);
      setImageError(message);
    }

    // Auch wenn der Aufruf selbst scheitert (Netz weg, Server nicht erreichbar): Text und Bild kommen zurück, die Nachricht bleibt nicht hängen
    try {
      let imageUrl: string | null = null;
      if (previousImage) {
        setSending(true);
        const file = await resizeImage(previousImage.file);
        const ext = file.type.startsWith("video/")
          ? ({ "video/quicktime": "mov", "video/webm": "webm", "video/ogg": "ogv", "video/x-m4v": "m4v" }[file.type] ?? "mp4")
          : file.name.split(".").pop() || "jpg";
        const path = `${chatId}/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await supabase.storage.from("chat-media").upload(path, file, { ...UPLOAD_CACHE, contentType: file.type || undefined });
        setSending(false);
        if (uploadError) return fail(uploadError.message);
        imageUrl = supabase.storage.from("chat-media").getPublicUrl(path).data.publicUrl;
      }

      const error = await guardSend(() =>
        sendMessage(chatId, activeCharacter.id, content, imageUrl, {
          id,
          replyToId: reply?.id ?? null,
        }),
        { retry: true },
      );
      if (error) return fail(error);
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, pending: false, image_url: imageUrl ?? m.image_url } : m)));
      outbox.release(unsent);
      if (previousImage) URL.revokeObjectURL(previousImage.previewUrl);
    } catch {
      fail(sendFailedMessage());
    }
  }

  // "Gelesen" unter der letzten eigenen Nachricht (1:1) bzw. "Gelesen von N" (Gruppen).
  function receiptLabel(message: Message) {
    if (message.pending) return "Wird gesendet…";
    const otherOwners = new Set(participants.map((p) => p.owner_id).filter((o) => o !== userId));
    if (otherOwners.size === 0) return "Gesendet";
    const readers = reads.filter(
      (r) => otherOwners.has(r.user_id) && new Date(r.last_read_at) >= new Date(message.created_at),
    ).length;
    if (readers === 0) return "Gesendet";
    return otherOwners.size === 1 ? "Gelesen" : `Gelesen von ${readers}`;
  }

  // Wer hat gelesen, wer noch nicht: je Besitzer:in mit den Figuren im Chat.
  function receiptDetails(message: Message) {
    const owners = new Map<string, string[]>();
    for (const p of participants) {
      if (p.owner_id === userId) continue;
      owners.set(p.owner_id, [...(owners.get(p.owner_id) ?? []), p.name]);
    }
    const created = new Date(message.created_at);
    const read: string[] = [];
    const unread: string[] = [];
    for (const [owner, names] of owners) {
      const seen = reads.some((r) => r.user_id === owner && new Date(r.last_read_at) >= created);
      (seen ? read : unread).push(names.join(", "));
    }
    return { read, unread };
  }

  async function sendGif(url: string) {
    setGifOpen(false);
    const id = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      {
        id,
        chat_id: chatId,
        character_id: activeCharacter.id,
        content: "",
        image_url: url,
        created_at: new Date().toISOString(),
        characters: activeCharacter,
        reactions: [],
        pending: true,
      },
    ]);
    const error = await sendMessage(chatId, activeCharacter.id, "", url, { id });
    if (error) {
      setMessages((prev) => prev.filter((m) => m.id !== id));
      setImageError(error);
      return;
    }
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, pending: false } : m)));
  }

  async function toggleMute() {
    const next = !muted;
    setMuted(next);
    const error = await setChatMuted(chatId, next);
    if (error) {
      setMuted(!next);
      void alertDialog(error);
    }
  }

  async function toggleArchive() {
    const next = !archived;
    setArchived(next);
    const error = await setChatArchived(chatId, next);
    if (error) {
      setArchived(!next);
      void alertDialog(error);
      return;
    }
    if (next) router.push("/chats");
  }

  // @-Vorschläge: die anderen Teilnehmer:innen dieses Chats.
  const mentionCandidates = participants.filter((p) => p.id !== activeCharacter.id);
  const mentionMatches = mentionQuery
    ? mentionCandidates.filter((c) => c.name.toLowerCase().includes(mentionQuery.query.toLowerCase())).slice(0, 6)
    : [];

  function pickMention(character: Character) {
    if (!mentionQuery) return;
    const cursor = inputRef.current?.selectionStart ?? draft.length;
    const name = firstName(character.name);
    const inserted = `@${name} `;
    const next = draft.slice(0, mentionQuery.start) + inserted + draft.slice(cursor);
    setDraft(next);
    setStoredMentions((prev) => JSON.stringify([...parseMentions(prev), { name, id: character.id }]));
    setMentionQuery(null);
    requestAnimationFrame(() => {
      const pos = mentionQuery.start + inserted.length;
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(pos, pos);
    });
  }

  async function handleDeleteChat() {
    const text = isGroup
      ? "Diesen Gruppenchat mit allen Nachrichten für alle löschen? Das kann nicht rückgängig gemacht werden."
      : "Diesen Chat mit allen Nachrichten löschen? Das kann nicht rückgängig gemacht werden.";
    if (!(await confirmDialog({ message: text, confirmLabel: "Löschen", danger: true }))) return;
    const error = await deleteChat(chatId);
    if (error) void alertDialog(error);
  }

  async function handleRemoveMember(c: Character) {
    if (!(await confirmDialog({ message: `${c.name} aus der Gruppe entfernen? Die Nachrichten bleiben, die Gruppe bekommt eine Meldung.`, confirmLabel: "Entfernen", danger: true }))) return;
    setMemberError(null);
    const error = await removeChatParticipant(chatId, c.id);
    if (error) setMemberError(error);
    else router.refresh();
  }

  async function handleToggleAdmin(c: Character, makeAdmin: boolean) {
    setMemberError(null);
    const error = await setChatAdmin(chatId, c.id, makeAdmin);
    if (error) setMemberError(error);
    else router.refresh();
  }

  async function handleLeave() {
    if (!(await confirmDialog({ message: `${activeCharacter.name} aus dieser Gruppe austreten lassen? Die Nachrichten bleiben, die Gruppe bekommt eine Meldung.`, confirmLabel: "Verlassen", danger: true }))) return;
    const error = await leaveChat(chatId, activeCharacter.id);
    if (error) void alertDialog(error);
    else router.push("/chats");
  }

  function startEdit(message: Message) {
    setEditingId(message.id);
    setEditDraft(plainMentions(message.content));
    setEditMentions(Array.from(message.content.matchAll(MENTION_REGEX), (m) => ({ name: m[1], id: m[2] })));
  }

  async function handleSaveEdit(messageId: string) {
    const content = encodeMentionsInText(editDraft.trim(), editMentions);
    if (!content) return;
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, content } : m)));
    setEditingId(null);
    const error = await updateMessage(messageId, content);
    if (error) void alertDialog(error);
  }

  async function handleDelete(messageId: string) {
    if (!(await confirmDialog({ message: "Diese Nachricht wirklich löschen?", confirmLabel: "Löschen", danger: true }))) return;
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    const error = await deleteMessage(messageId, chatId);
    if (error) void alertDialog(error);
  }

  return (
    <div
      style={themeStyle}
      className="mx-auto flex h-dvh max-w-2xl xl:max-w-3xl 2xl:max-w-4xl flex-col px-4 text-fg lg:h-dvh lg:max-w-none lg:px-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line py-3 lg:py-4">
        <div className="flex min-w-0 items-center gap-1">
          <Link
            href="/chats"
            aria-label="Zurück zu allen Chats"
            className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg transition hover:bg-surface-2 active:bg-surface-3 lg:hidden"
          >
            <ChevronLeft className="h-7 w-7" strokeWidth={2} />
          </Link>
          <div className="min-w-0">
          {renaming ? (
            <form action={renameFormAction} className="flex flex-col gap-2">
              <AvatarUpload name="avatar_url" displayName={title} initialUrl={avatarUrl} />
              <div className="flex items-center gap-1">
                <input
                  name="name"
                  defaultValue={title}
                  autoFocus
                  required
                  className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 font-serif text-xl text-fg outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  disabled={renamePending}
                  title="Speichern"
                  className="shrink-0 rounded-full p-1.5 text-muted transition hover:bg-surface-2 hover:text-accent disabled:opacity-50"
                >
                  <Check className="h-4 w-4" strokeWidth={2} />
                </button>
                <button
                  type="button"
                  onClick={() => setRenaming(false)}
                  title="Abbrechen"
                  className="shrink-0 rounded-full p-1.5 text-muted transition hover:bg-surface-2 hover:text-fg"
                >
                  <X className="h-4 w-4" strokeWidth={2} />
                </button>
              </div>
            </form>
          ) : (
            <div className="flex items-center gap-2">
              {isGroup && <ZoomAvatar name={title} avatarUrl={avatarUrl} size={36} />}
              <div className="flex min-w-0 flex-col">
                <h1 className="truncate font-serif text-2xl leading-tight text-fg">{title}</h1>
                {isGroup ? (
                  <GroupOnline online={participants.filter((p) => p.id !== activeCharacter.id && p.presence_online).length} />
                ) : (
                  <PresenceBadge online={participants.find((p) => p.id !== activeCharacter.id)?.presence_online ?? false} />
                )}
              </div>
              {isGroup && isGroupAdmin && (
                <button
                  type="button"
                  onClick={() => setRenaming(true)}
                  title="Gruppenname und Bild ändern"
                  className="shrink-0 rounded-full p-1 text-muted transition hover:bg-surface-2 hover:text-fg"
                >
                  <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
            </div>
          )}
          {renameError && <p className="text-xs text-red-600 dark:text-red-400">{renameError}</p>}
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-3">
          {isGroup && (
            <p className="min-w-0 truncate text-right text-xs text-muted">
              {participants.map((p) => p.name).join(", ")}
            </p>
          )}
          <ChatThemePicker
            kind="rp"
            chatId={chatId}
            theme={theme}
            onChange={setTheme}
            muted={muted}
            onToggleMute={toggleMute}
            archived={archived}
            onToggleArchive={toggleArchive}
            onDelete={canDelete ? handleDeleteChat : undefined}
            onLeave={isGroup && participants.length > 1 ? handleLeave : undefined}
          />
          {isGroup && (
            <button
              type="button"
              onClick={() => setShowMembers((v) => !v)}
              title="Mitglieder"
              aria-label="Mitglieder"
              aria-expanded={showMembers}
              className="shrink-0 rounded-full p-1.5 text-muted transition hover:bg-surface-2 hover:text-fg"
            >
              <Users className="h-4 w-4" strokeWidth={2} />
            </button>
          )}
          {isGroup && isGroupAdmin && availableCharacters.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              title="Charakter hinzufügen"
              className="shrink-0 rounded-full p-1.5 text-muted transition hover:bg-surface-2 hover:text-fg"
            >
              <UserPlus className="h-4 w-4" strokeWidth={2} />
            </button>
          )}
          {!isGroup && (
            <Link
              href={`/chats/new?with=${participants
                .filter((p) => p.id !== activeCharacter.id)
                .map((p) => p.id)
                .join(",")}`}
              title="Neuen Gruppenchat erstellen"
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg-soft transition hover:bg-surface-3 hover:text-fg"
            >
              <Users className="h-4 w-4" strokeWidth={2} />
              Gruppe erstellen
            </Link>
          )}
        </div>
      </div>

      {showMembers && isGroup && (
        <div className="flex flex-col gap-1 border-b border-line py-3" aria-label="Mitglieder der Gruppe">
          {participants.map((c) => {
            const mine = myCharacterIds.includes(c.id);
            const isAdm = adminIds.includes(c.id);
            const isCreatorFigure = c.owner_id === creatorId;
            // Wer die Gruppe erstellt hat, bleibt Admin und lässt sich nur von ihr selbst entfernen
            const protectedFigure = isCreatorFigure && creatorId !== userId;
            return (
              <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-1">
                <ZoomAvatar name={c.name} avatarUrl={c.avatar_url} size={32} />
                <span className="min-w-0 flex-1 truncate text-sm text-fg">
                  {c.name}
                  {isAdm && <span className="ml-2 rounded-full bg-accent-strong/15 px-2 py-0.5 text-[11px] font-medium text-accent">Admin</span>}
                </span>
                {isGroupAdmin && !isCreatorFigure && (
                  <button type="button" onClick={() => void handleToggleAdmin(c, !isAdm)} className="rounded-md px-2 py-1 text-xs text-fg-soft transition hover:bg-surface-2 hover:text-fg">
                    {isAdm ? "Admin entfernen" : "Zum Admin machen"}
                  </button>
                )}
                {mine ? (
                  <span className="text-xs text-muted">deine Figur</span>
                ) : (
                  isGroupAdmin &&
                  !protectedFigure && (
                    <button type="button" onClick={() => void handleRemoveMember(c)} aria-label={`${c.name} entfernen`} className="rounded-full p-1.5 text-muted transition hover:bg-surface-2 hover:text-red-500">
                      <X className="h-4 w-4" strokeWidth={2} />
                    </button>
                  )
                )}
              </div>
            );
          })}
          {memberError && <p role="alert" className="px-1 text-xs text-red-600 dark:text-red-400">{memberError}</p>}
        </div>
      )}

      {showAddForm && (
        <form action={addFormAction} className="flex flex-col gap-2 border-b border-line py-3">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <SearchSelect
                name="character_id"
                ariaLabel="Charakter hinzufügen"
                placeholder="Charakter suchen …"
                className="rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-fg outline-none focus:border-accent"
                options={availableCharacters.map((c) => ({ value: c.id, label: c.name, avatar: true, avatarUrl: c.avatar_url }))}
              />
            </div>
            <button
              type="submit"
              disabled={addPending}
              className="shrink-0 rounded-md bg-accent-strong px-3 py-1.5 text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50"
            >
              {addPending ? "..." : "Hinzufügen"}
            </button>
          </div>
          {addError && <p className="text-xs text-red-600 dark:text-red-400">{addError}</p>}
        </form>
      )}

      <div
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
        }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-4 [overflow-anchor:none]"
      >
        {olderCursor && (
          <div className="mb-3 flex justify-center">
            <button
              type="button"
              onClick={() => void showOlder()}
              disabled={loadingOlder}
              className="rounded-full bg-surface-2 px-3 py-1 text-xs font-medium text-fg-soft transition hover:text-fg disabled:opacity-60"
            >
              {loadingOlder ? "Lade …" : "Frühere Nachrichten laden"}
            </button>
          </div>
        )}
        <div className="flex flex-col gap-3">
          {messages.map((message, index) => {
            // Eigen ist, was von einer meiner Figuren stammt (nicht nur von der gerade gewählten)
            const isOwn = message.character_id === activeCharacter.id || myCharacterIds.includes(message.character_id);
            const isLast = index === messages.length - 1;
            const systemText = parseSystemMessage(message.content);
            if (systemText) {
              return (
                <p key={message.id} id={`rpmsg-${message.id}`} className="py-1 text-center text-xs text-muted">
                  {systemText}
                </p>
              );
            }
            return (
              <div key={message.id} id={`rpmsg-${message.id}`} className="flex flex-col">
                <MessageBubble
                  message={message}
                  isOwn={isOwn}
                  isGroup={isGroup}
                  activeCharacter={activeCharacter}
                  replyTarget={message.reply_to_id ? messages.find((m) => m.id === message.reply_to_id) : undefined}
                  reactions={aggregateReactions(message.reactions, myCharacterIdSet)}
                  editing={editingId === message.id}
                  editDraft={editDraft}
                  onEditDraft={setEditDraft}
                  onStartEdit={() => startEdit(message)}
                  onSaveEdit={() => handleSaveEdit(message.id)}
                  onCancelEdit={() => setEditingId(null)}
                  onDelete={() => handleDelete(message.id)}
                  onReply={() => setReplyTo(message)}
                />
                {isLast && myCharacterIds.includes(message.character_id) && (
                  <div className="mt-1 text-right text-[11px] text-muted">
                    {isGroup && !message.pending ? (
                      <button type="button" onClick={() => setReceiptsOpen((o) => !o)} aria-expanded={receiptsOpen} className="hover:text-fg">
                        {receiptLabel(message)}
                      </button>
                    ) : (
                      receiptLabel(message)
                    )}
                    {isGroup && receiptsOpen && !message.pending && (() => {
                      const { read, unread } = receiptDetails(message);
                      return (
                        <div className="mt-0.5 space-y-0.5" data-testid="receipt-details">
                          {read.length > 0 && <p>Gelesen: {read.join("; ")}</p>}
                          {unread.length > 0 && <p>Noch nicht: {unread.join("; ")}</p>}
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            );
          })}
          {Object.keys(typing).length > 0 && (
            <div className="flex items-center gap-2 text-xs text-muted" role="status">
              <span className="flex gap-0.5">
                <span className="typing-dot" />
                <span className="typing-dot [animation-delay:150ms]" />
                <span className="typing-dot [animation-delay:300ms]" />
              </span>
              {Object.values(typing).map((t) => t.name).join(", ")} schreibt…
            </div>
          )}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-2 border-t border-line pt-4"
        style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}
      >
        {replyTo && (
          <div className="flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-1.5 text-xs text-fg-soft">
            <CornerUpLeft className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            <span className="min-w-0 flex-1 truncate">
              Antwort an <b className="font-semibold">{replyTo.characters?.name}</b>: {plainMentions(replyTo.content) || (isVideoUrl(replyTo.image_url) ? "Video" : "Foto")}
            </span>
            <button type="button" onClick={() => setReplyTo(null)} aria-label="Antwort abbrechen" className="shrink-0 text-muted hover:text-fg">
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        )}
        {pendingImage && (
          <div className="relative w-fit">
            <AttachmentPreview url={pendingImage.previewUrl} />
            <button
              type="button"
              onClick={clearImage}
              title="Anhang entfernen"
              className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-fg text-app shadow"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2.5} />
            </button>
          </div>
        )}
        {imageError && <p className="text-xs text-red-600 dark:text-red-400">{imageError}</p>}
        <UnsentNote show={outbox.recovered} />
        <div className="relative flex items-end gap-2 sm:items-stretch">
          {gifOpen && (
            <div className="absolute bottom-full left-0 right-0 mb-2 sm:right-auto">
              <GifPicker onPick={sendGif} onClose={() => setGifOpen(false)} />
            </div>
          )}
          {mentionQuery && mentionMatches.length > 0 && (
            <div className="absolute bottom-full left-10 z-10 mb-2 w-64 max-w-[calc(100%-2.5rem)] overflow-hidden rounded-md border border-line bg-surface shadow-lg">
              {mentionMatches.map((c, i) => (
                <button
                  key={c.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pickMention(c);
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition ${
                    i === mentionIndex ? "bg-surface-2 text-fg" : "text-fg-soft hover:bg-surface-2"
                  }`}
                >
                  <CharacterAvatar name={c.name} avatarUrl={c.avatar_url} size={24} />
                  {c.name}
                </button>
              ))}
            </div>
          )}
          <div ref={plusRef} className="relative shrink-0 sm:hidden">
            <button
              type="button"
              onClick={() => setPlusOpen((v) => !v)}
              aria-expanded={plusOpen}
              aria-label="Bild, GIF oder Emoji hinzufügen"
              className={`flex h-12 w-11 items-center justify-center rounded-md border border-line text-fg-soft transition ${plusOpen ? "bg-surface-2 text-fg" : ""}`}
            >
              <Plus className={`h-5 w-5 transition ${plusOpen ? "rotate-45" : ""}`} strokeWidth={2} />
            </button>
            {plusOpen && (
              <div role="menu" className="absolute bottom-full left-0 z-20 mb-2 w-44 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-lg">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setPlusOpen(false);
                    setEmojiOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-fg hover:bg-surface-2"
                >
                  <span aria-hidden>😊</span> Emoji
                </button>
                <p className="px-3 pb-0.5 pt-2 text-[11px] font-medium uppercase tracking-wide text-muted">Medien</p>
                <label role="menuitem" className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2.5 text-left text-sm text-fg hover:bg-surface-2">
                  <ImagePlus className="h-4 w-4 text-fg-soft" strokeWidth={1.75} />
                  Bild / Video
                  <input
                    type="file"
                    accept="image/*,video/*"
                    onChange={(e) => {
                      pickImage(e);
                      setPlusOpen(false);
                    }}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setPlusOpen(false);
                    setGifOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-fg hover:bg-surface-2"
                >
                  <span className="w-4 text-center text-[10px] font-bold tracking-wide text-fg-soft">GIF</span>
                  GIF
                </button>
              </div>
            )}
            <div className="sm:hidden">
              <CustomEmojiPicker hideButton open={emojiOpen} onOpenChange={setEmojiOpen} onPick={(t) => setDraft((d) => d + t)} />
            </div>
          </div>
          <div className="hidden gap-2 sm:flex">
          <label
              title="Bild oder Video senden"
              className="flex shrink-0 cursor-pointer items-center justify-center rounded-md border border-line px-2.5 text-fg-soft transition hover:bg-surface-2 hover:text-fg"
            >
              <ImagePlus className="h-5 w-5" strokeWidth={1.75} />
              <input type="file" accept="image/*,video/*" onChange={pickImage} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => setGifOpen((v) => !v)}
              aria-expanded={gifOpen}
              title="GIF senden"
              className="shrink-0 rounded-md border border-line px-2.5 text-xs font-bold tracking-wide text-fg-soft transition hover:bg-surface-2 hover:text-fg"
            >
              GIF
            </button>
            <CustomEmojiPicker onPick={(t) => setDraft((d) => d + t)} />
          </div>
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setMentionQuery(findMentionQuery(e.target.value, e.target.selectionStart ?? e.target.value.length));
              setMentionIndex(0);
              if (e.target.value) announceTyping();
            }}
            onKeyDown={(e) => {
              if (mentionQuery && mentionMatches.length > 0) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setMentionIndex((i) => (i + (e.key === "ArrowDown" ? 1 : mentionMatches.length - 1)) % mentionMatches.length);
                } else if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault();
                  pickMention(mentionMatches[mentionIndex]);
                } else if (e.key === "Escape") {
                  setMentionQuery(null);
                }
                return;
              }
              if (isSendKey(e, enterSends)) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={`Schreib als ${firstName(activeCharacter.name)}…`}
            className="max-h-44 min-h-12 min-w-0 flex-1 resize-none rounded-md border border-line bg-surface px-3 py-3 text-base text-fg outline-none [field-sizing:content] focus:border-accent sm:max-h-32 sm:min-h-10 sm:py-2 sm:text-sm"
          />
          <button
            type="submit"
            disabled={sending || (!draft.trim() && !pendingImage)}
            className="flex h-12 w-12 items-center justify-center rounded-md bg-accent-strong text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:bg-surface-2 sm:h-auto sm:w-auto sm:px-4 sm:py-2 disabled:text-muted disabled:opacity-100"
          >
            <span className="hidden sm:inline">Senden</span>
            <SendHorizontal className="h-5 w-5 sm:hidden" strokeWidth={2} aria-hidden />
            <span className="sr-only sm:hidden">Senden</span>
          </button>
        </div>
      </form>
    </div>
  );
}
