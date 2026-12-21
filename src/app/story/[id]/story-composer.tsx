"use client";

import { useEffect, useRef, useState } from "react";
import { useSceneTable } from "./scene-table";
import Link from "next/link";
import { CircleHelp, Dices, Feather, MessageCircle, PenLine, Type, Users } from "lucide-react";
import { SceneChatPanel } from "./scene-chat";
import { QUOTE_EVENT, type QuoteDraft } from "@/lib/scene-quote";
import { createClient } from "@/lib/supabase/client";
import { StoryEntryForm } from "./story-entry-form";
import { BranchPicker } from "./scene-branches";
import { DiceTab } from "./dice-tab";
import { LuckOffers } from "./luck-offers";
import type { LuckOffer } from "@/lib/luck-offer";
import { NextSceneForm } from "./next-scene-form";
import { AnnouncementForm } from "./scene-announcement";
import { ChapterForm } from "./chapter-form";
import { insertChapter, insertAnnouncement } from "../actions";
import { useRouter } from "next/navigation";
import { WriterSelect } from "@/components/writer-select";
import { OnlineLine } from "@/components/online-members";
import { useOnline } from "@/components/online-status";
import { ChaboDrawer } from "@/components/chabo/chabo-drawer";
import type { Character } from "@/lib/types";
import type { WikiCalendar } from "@/lib/wiki-calendar";
import type { SceneTimeStart } from "@/lib/scene-clock-data";
import { useSceneMasks } from "./scene-masks";
import { MaskControl } from "./mask-control";
import { maskCharacter, maskKey } from "@/lib/scene-mask";

export function StoryComposer({
  storyPostId,
  worldId,
  ownCharacters,
  recentCharacterIds = [],
  activeCharacterId,
  characters,
  participantIds,
  calendar,
  locations,
  sceneLocation,
  timeStart = { minute: 720, weather: null, temperature: null },
  userId,
  accountName = "Erzähler:in",
  worldMembers,
  startInChat = false,
  diceEnabled = true,
  luckOffers = {},
}: {
  storyPostId: string;
  worldId: string;
  // Eigene Charaktere in dieser Welt (zur Auswahl) und der aktuell aktive.
  ownCharacters: Character[];
  // Zuletzt benutzte eigene Charaktere (neueste zuerst), für den Vorschlag beim Bündeln
  recentCharacterIds?: string[];
  activeCharacterId: string | null;
  // Alle ansprechbaren Charaktere der Welt (Erwähnungen, Wurf-Ziel, "Danach dran").
  characters: Character[];
  participantIds: string[];
  calendar: WikiCalendar;
  locations: string[];
  sceneLocation: string | null;
  // Womit „Zeit und Wetter“ einer Folgeszene vorausgefüllt ist
  timeStart?: SceneTimeStart;
  // Eigenes Konto (für den Chat dieser Szene) und ob der Reiter „Chat“ gleich offen sein soll (Link aus einer Benachrichtigung)
  userId: string;
  // Name des eigenen Kontos: im Erzähler-Modus schreibt man als Konto, nicht als Charakter
  accountName?: string;
  // Mitglieder der Welt (für „… ist online“ im Schreibbereich)
  worldMembers: { id: string; name: string; avatarUrl: string | null }[];
  startInChat?: boolean;
  // Würfeln der Welt eingeschaltet? Aus: kein Reiter „Würfeln“
  diceEnabled?: boolean;
  // Offene Glückspunkte je eigenem Charakter (lib/luck-offer.ts)
  luckOffers?: Record<string, LuckOffer>;
}) {
  const table = useSceneTable();
  const [writerId, setWriterId] = useState(activeCharacterId ?? ownCharacters[0]?.id ?? "");

  // Wer zuletzt in dieser Szene geschrieben hat, bleibt auch nach einem Neuladen ausgewählt.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(`wortwinkel:writer:${storyPostId}`);
      if (saved && saved !== writerId && ownCharacters.some((c) => c.id === saved)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Browser-Speicher ist erst nach dem Hydrieren lesbar
        setWriterId(saved);
      }
    } catch {
      /* egal */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyPostId]);

  // Beim Wechsel des schreibenden Charakters bleibt ein begonnener Entwurf stehen – nur wer
  // ausgewählt ist, ändert sich.
  function changeWriter(id: string) {
    setWriterId(id);
    try {
      localStorage.setItem(`wortwinkel:writer:${storyPostId}`, id);
    } catch {
      /* egal */
    }
  }
  const writer = ownCharacters.find((c) => c.id === writerId) ?? ownCharacters[0] ?? null;
  const { masks, own: ownMasks } = useSceneMasks();
  const writerMask = ownMasks.find((m) => m.characterId === writer?.id) ?? null;
  // Verborgene Profile der anderen: als „Danach dran“ und Wurf-Ziel wählbar
  const foreignMasks = masks.filter((m) => !ownMasks.some((o) => o.id === m.id)).map((m) => maskCharacter(m));
  const others = [...characters.filter((c) => c.id !== writerId), ...foreignMasks];
  // Unter diesem Namen sehen andere, wer gerade schreibt
  const typingId = writerMask ? maskKey(writerMask.id) : writerId;
  const writerName = writerMask?.label ?? writer?.name ?? "Jemand";
  const [mode, setMode] = useState<"write" | "roll" | "chat">(startInChat ? "chat" : "write");
  // Chat dieser Szene: erst bekannt, wenn man dabei ist; ungelesene Nachrichten als Punkt am Reiter
  const [sceneChatId, setSceneChatId] = useState<string | null>(null);
  const [chatUnread, setChatUnread] = useState(0);
  // Zitat aus der Szene (markierte Nachrichten oder ein Ausschnitt) für die nächste Chat-Nachricht
  const [quoteDraft, setQuoteDraft] = useState<QuoteDraft | null>(null);
  useEffect(() => {
    const onQuote = (e: Event) => {
      setQuoteDraft((e as CustomEvent<QuoteDraft>).detail);
      setMode("chat");
      // Das Eingabefeld des Chats ins Bild holen, damit man das Zitat sieht
      window.setTimeout(() => document.querySelector('[data-tour="story-composer"]')?.scrollIntoView({ behavior: "smooth", block: "end" }), 120);
    };
    window.addEventListener(QUOTE_EVENT, onQuote);
    return () => window.removeEventListener(QUOTE_EVENT, onQuote);
  }, []);
  // Wer beim Neuladen im Chat der Szene war, landet wieder dort (und sieht den begonnenen Satz)
  const modeKey = `wortwinkel:composer-chat:${storyPostId}`;
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Browser-Speicher ist erst nach dem Hydrieren lesbar
      if (sessionStorage.getItem(modeKey)) setMode("chat");
    } catch {
      /* egal */
    }
  }, [modeKey]);
  const modeSeen = useRef(false);
  useEffect(() => {
    try {
      if (mode === "chat") {
        modeSeen.current = true;
        sessionStorage.setItem(modeKey, "1");
      } else if (modeSeen.current) sessionStorage.removeItem(modeKey);
    } catch {
      /* egal */
    }
  }, [mode, modeKey]);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- beim Öffnen des Reiters gilt alles als gelesen
    if (mode === "chat") setChatUnread(0);
  }, [mode]);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    (async () => {
      const { data: chat } = await supabase.from("account_chats").select("id").eq("kind", "scene").eq("story_post_id", storyPostId).maybeSingle();
      if (cancelled || !chat) return;
      setSceneChatId(chat.id);
      const { data: mine } = await supabase.from("account_chat_participants").select("last_read_at").eq("chat_id", chat.id).eq("user_id", userId).maybeSingle();
      const { count } = await supabase
        .from("account_messages")
        .select("id", { count: "exact", head: true })
        .eq("chat_id", chat.id)
        .neq("sender_id", userId)
        .gt("created_at", mine?.last_read_at ?? "1970-01-01T00:00:00Z");
      if (!cancelled && modeRef.current !== "chat") setChatUnread(count ?? 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [storyPostId, userId]);

  useEffect(() => {
    if (!sceneChatId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`scene-chat-unread-${sceneChatId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "account_messages", filter: `chat_id=eq.${sceneChatId}` }, (payload) => {
        const row = payload.new as { sender_id: string };
        if (row.sender_id !== userId && modeRef.current !== "chat") setChatUnread((n) => n + 1);
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [sceneChatId, userId]);
  // Mit „Nein“ weggeklickte Glückspunkte bleiben auf diesem Gerät weg
  const dismissedKey = `wortwinkel:luck-no:${storyPostId}`;
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Browser-Speicher ist erst nach dem Hydrieren lesbar
      setDismissed(new Set(JSON.parse(localStorage.getItem(dismissedKey) ?? "[]") as string[]));
    } catch {
      /* egal */
    }
  }, [dismissedKey]);
  function dismissLuck(entryId: string) {
    const next = [...dismissed, entryId].slice(-50);
    setDismissed(new Set(next));
    try {
      localStorage.setItem(dismissedKey, JSON.stringify(next));
    } catch {
      /* egal */
    }
  }
  const offer = luckOffers[writerId];
  const offerIds = [offer?.hit?.entryId, offer?.roll?.entryId].filter((id): id is string => !!id && !dismissed.has(id));
  const [showToolbar, setShowToolbar] = useState(false);
  const [narrator, setNarrator] = useState(false);
  // Der Erzähler-Modus bleibt über ein Neuladen an, sonst wäre der darin begonnene Text scheinbar verschwunden
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Browser-Speicher ist erst nach dem Hydrieren lesbar
      if (localStorage.getItem(`wortwinkel:narrator:${storyPostId}`)) setNarrator(true);
    } catch {
      /* egal */
    }
  }, [storyPostId]);
  function toggleNarrator() {
    const next = !narrator;
    setNarrator(next);
    try {
      if (next) localStorage.setItem(`wortwinkel:narrator:${storyPostId}`, "1");
      else localStorage.removeItem(`wortwinkel:narrator:${storyPostId}`);
    } catch {
      /* egal */
    }
  }
  // Linie über dem Schreibfeld: erst wählen („Neues Kapitel in dieser Szene“ oder „Neue Szene beginnen“), dann das passende Formular
  const [chapterStep, setChapterStep] = useState<"closed" | "choose" | "chapter" | "announcement" | "scene">("closed");
  const router = useRouter();
  const [announcePending, setAnnouncePending] = useState(false);
  const [announceError, setAnnounceError] = useState<string | null>(null);

  // Zeigt anderen, die diese Szene gerade offen haben, wer hier schreibt (wie bei den Chats).
  const [typing, setTyping] = useState<Record<string, { name: string; until: number; kind: "write" | "roll" | "edit" }>>({});
  const channelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);
  const lastTypingSent = useRef(0);
  // Erzähler-Modus: „<Kontoname> schreibt“ nur, solange man wirklich tippt
  const [narratorTyping, setNarratorTyping] = useState(false);
  const narratorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { setWriting } = useOnline();

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`story-typing-${storyPostId}`)
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const { characterId, name, kind } = payload as { characterId: string; name: string; kind?: "write" | "roll" | "edit" };
        setTyping((prev) => ({ ...prev, [characterId]: { name, kind: kind ?? "write", until: Date.now() + 4000 } }));
      })
      .subscribe();
    channelRef.current = channel;
    return () => {
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [storyPostId]);

  useEffect(() => () => {
    if (narratorTimer.current) clearTimeout(narratorTimer.current);
  }, []);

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

  function announceTyping(kind: "write" | "roll") {
    // kontoweit (Seitenleiste): „schreibt gerade“. Nicht bei verborgenem Charakter, sonst ließen sich Konto und
    // Bezeichnung über den gleichen Zeitpunkt einander zuordnen
    if (!writerMask) setWriting(true);
    if (kind === "write" && narrator) {
      setNarratorTyping(true);
      if (narratorTimer.current) clearTimeout(narratorTimer.current);
      narratorTimer.current = setTimeout(() => setNarratorTyping(false), 4000);
    }
    const now = Date.now();
    if (now - lastTypingSent.current < 2500) return;
    lastTypingSent.current = now;
    channelRef.current?.send({
      type: "broadcast",
      event: "typing",
      payload: {
        characterId: typingId,
        name: kind === "write" && narrator ? (writerMask ? "Erzähler:in" : accountName) : writerName,
        kind,
      },
    });
  }

  // Sobald der Reiter „Würfeln“ offen ist, sehen die anderen „… würfelt“ (statt „schreibt“) – nicht erst nach einer Eingabe.
  useEffect(() => {
    if (mode !== "roll") return;
    const send = () => {
      if (document.visibilityState !== "visible") return;
      channelRef.current?.send({
        type: "broadcast",
        event: "typing",
        payload: { characterId: typingId, name: writerName, kind: "roll" },
      });
    };
    send();
    const timer = setInterval(send, 3000);
    return () => clearInterval(timer);
  }, [mode, typingId, writerName]);

  // Der Masken-Knopf steht oben neben dem T, sein Aufgeklapptes direkt unter der Leiste
  const [maskButtonSlot, setMaskButtonSlot] = useState<HTMLElement | null>(null);
  const [maskPanelSlot, setMaskPanelSlot] = useState<HTMLElement | null>(null);
  const maskControl = writer && (
    <MaskControl key={writer.id} storyPostId={storyPostId} characterId={writer.id} characterName={writer.name} mask={writerMask} slots={{ button: maskButtonSlot, panel: maskPanelSlot }} />
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Wie zwischen zwei Nachrichten, hier hinter der letzten: mit Maus erst beim Überfahren, am Handy erst nach Antippen einer Nachricht */}
      {mode !== "chat" && (
        <div data-chapter-gap="" data-open={chapterStep !== "closed" ? "" : undefined} className="chapter-gap relative -mb-3 h-4 [@media(hover:hover)]:h-0">
          <button
            type="button"
            onClick={() => setChapterStep((v) => (v === "closed" ? "choose" : "closed"))}
            aria-expanded={chapterStep !== "closed"}
            className={`group/gap absolute inset-x-0 top-0 z-[1] flex h-4 items-center gap-2 text-xs transition hover:text-accent focus-visible:opacity-100 hover:opacity-100 [@media(hover:hover)]:-top-4 ${
              chapterStep === "closed" ? "text-muted [@media(hover:hover)]:opacity-0" : "text-accent"
            }`}
          >
            <span className="h-px flex-1 border-t border-dashed border-line group-hover/gap:border-accent" />
            + Kapitel, Ankündigung oder Szene
            <span className="h-px flex-1 border-t border-dashed border-line group-hover/gap:border-accent" />
          </button>
        </div>
      )}
      {mode !== "chat" && chapterStep === "choose" && (
        <div className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-1.5 shadow-sm" role="menu" aria-label="Kapitel, Ankündigung oder Szene">
          <button type="button" role="menuitem" onClick={() => setChapterStep("chapter")} className="rounded-lg px-3 py-2 text-left transition hover:bg-surface-2">
            <span className="block text-sm font-medium text-fg">Neues Kapitel in dieser Szene</span>
            <span className="block text-xs text-muted">Die Szene bleibt, ab hier beginnt ein neuer Abschnitt.</span>
          </button>
          <button type="button" role="menuitem" onClick={() => setChapterStep("announcement")} className="rounded-lg px-3 py-2 text-left transition hover:bg-surface-2">
            <span className="block text-sm font-medium text-fg">Ankündigung</span>
          </button>
          <button type="button" role="menuitem" onClick={() => setChapterStep("scene")} className="rounded-lg px-3 py-2 text-left transition hover:bg-surface-2">
            <span className="block text-sm font-medium text-fg">Neue Szene beginnen</span>
            <span className="block text-xs text-muted">Eigene Szene, folgt auf diese; die alte wird abgeschlossen.</span>
          </button>
        </div>
      )}
      {mode !== "chat" && chapterStep === "chapter" && (
        <ChapterForm
          calendar={calendar}
          heading="Neues Kapitel in dieser Szene"
          anchor={timeStart.anchor}
          submitLabel="Kapitel beginnen"
          onCancel={() => setChapterStep("closed")}
          onSubmit={async (formData) => {
            const err = await insertChapter(storyPostId, null, formData);
            if (!err) {
              setChapterStep("closed");
              router.refresh();
            }
            return err;
          }}
        />
      )}
      {mode !== "chat" && chapterStep === "announcement" && (
        <AnnouncementForm
          pending={announcePending}
          error={announceError}
          submitLabel="Ankündigen"
          onCancel={() => setChapterStep("closed")}
          onSubmit={async (e) => {
            e.preventDefault();
            setAnnouncePending(true);
            setAnnounceError(null);
            const err = await insertAnnouncement(storyPostId, new FormData(e.currentTarget));
            setAnnouncePending(false);
            if (err) setAnnounceError(err);
            else {
              setChapterStep("closed");
              router.refresh();
            }
          }}
        />
      )}
      {mode !== "chat" && chapterStep === "scene" && (
        <NextSceneForm storyPostId={storyPostId} writerId={writerId} calendar={calendar} locations={locations} location={sceneLocation} timeStart={timeStart} onDone={() => setChapterStep("closed")} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-1 sm:gap-2">
        <div className="flex w-fit shrink-0 gap-0.5 rounded-lg bg-surface-2 p-1 sm:gap-1">
          <button
            type="button"
            onClick={() => setMode("write")}
            className={`flex items-center gap-1.5 rounded-md px-3.5 py-2 transition ${
              mode === "write" ? "bg-surface text-fg" : "text-muted hover:text-fg-soft"
            }`}
          >
            <PenLine className="h-[18px] w-[18px] shrink-0" strokeWidth={2} aria-hidden />
            <span className="sr-only">Schreiben</span>
          </button>
          {diceEnabled && (
            <button
              type="button"
              onClick={() => setMode("roll")}
              className={`relative flex items-center gap-1.5 rounded-md px-3.5 py-2 transition ${
                mode === "roll" ? "bg-surface text-fg" : "text-muted hover:text-fg-soft"
              }`}
            >
              <Dices className="h-[18px] w-[18px] shrink-0" strokeWidth={2} aria-hidden />
              <span className="sr-only">Würfeln</span>
              {offerIds.length > 0 && mode !== "roll" && (
                <span aria-label="Glückspunkt möglich" className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setMode("chat")}
            className={`relative flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 transition ${
              mode === "chat" ? "bg-surface text-fg" : "text-muted hover:text-fg-soft"
            }`}
          >
            <MessageCircle className="h-[18px] w-[18px] shrink-0" strokeWidth={2} aria-hidden />
            <span className="sr-only">Chat</span>
            {chatUnread > 0 && mode !== "chat" && (
              <span aria-label={`${chatUnread} neue Nachrichten`} className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-accent-strong" />
            )}
          </button>
        </div>
        <div className="ml-auto flex items-center gap-0.5">
          {/* Am Handy steht der Punkt schon in der Kopfzeile */}
          <OnlineLine members={worldMembers} selfId={userId} className="hidden lg:block" />
          {mode === "roll" && (
            <Link href="/hilfe#wuerfeln" title="Hilfe zum Würfeln" aria-label="Hilfe zum Würfeln" className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg">
              <CircleHelp className="h-4 w-4" strokeWidth={2} />
            </Link>
          )}
          {/* Am Computer stehen die Charaktere links; am Handy in einer Schublade */}
          {table && (
            <button type="button" onClick={table.openTable} aria-label="Charaktere und Zustände" data-tip="Charaktere und Zustände" className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg lg:hidden">
              <Users className="h-4 w-4" strokeWidth={2} />
            </button>
          )}
          {mode !== "chat" && writer && <ChaboDrawer characterId={writer.id} characterName={writer.name} mentionCharacters={[...ownCharacters, ...characters.filter((c) => !ownCharacters.some((o) => o.id === c.id))]} />}
          {mode === "write" && (
            <>
              <button
                type="button"
                onClick={toggleNarrator}
                aria-pressed={narrator}
                title={narrator ? "Als Erzähler:in schreiben: an" : "Als Erzähler:in schreiben"}
                className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                  narrator ? "bg-surface-2 text-accent" : "text-muted hover:bg-surface-2 hover:text-fg"
                }`}
              >
                <Feather className="h-4 w-4" strokeWidth={2} />
              </button>
              <button
                type="button"
                onClick={() => setShowToolbar((v) => !v)}
                title={showToolbar ? "Formatierung ausblenden" : "Formatierung anzeigen"}
                className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                  showToolbar ? "bg-surface-2 text-accent" : "text-muted hover:bg-surface-2 hover:text-fg"
                }`}
              >
                <Type className="h-4 w-4" strokeWidth={2} />
              </button>
            </>
          )}
          <span ref={setMaskButtonSlot} className="contents" />
        </div>
      </div>
      <div ref={setMaskPanelSlot} className="flex flex-wrap items-center gap-3 empty:hidden" />

      {mode === "chat" && <SceneChatPanel storyPostId={storyPostId} userId={userId} onOpened={setSceneChatId} quoteDraft={quoteDraft} onQuoteChange={setQuoteDraft} />}

      {mode !== "chat" && (mode === "roll" || !narrator) && <WriterSelect shortcuts characters={ownCharacters} value={writerId} onChange={changeWriter} />}
      {mode === "write" && narrator && narratorTyping && (
        <p className="text-xs text-muted" role="status">
          <span className="text-sm font-medium text-fg-soft">{accountName}</span> schreibt
        </p>
      )}

      {mode !== "chat" && Object.keys(typing).length > 0 && (
        <div className="-mt-1 flex items-center gap-2 text-xs text-muted" role="status">
          <span className="flex gap-0.5">
            <span className="typing-dot" />
            <span className="typing-dot [animation-delay:150ms]" />
            <span className="typing-dot [animation-delay:300ms]" />
          </span>
          {Object.values(typing)
            .map((t) => `${t.name} ${t.kind === "roll" ? "würfelt" : t.kind === "edit" ? "bearbeitet eine Nachricht" : "schreibt"}`)
            .join(", ")}
          …
        </div>
      )}


      {mode === "chat" ? null : mode === "write" ? (
        <StoryEntryForm
          key={`${writerId}-${narrator ? "n" : "c"}`}
          storyPostId={storyPostId}
          worldId={worldId}
          characterName={writer?.name ?? "deinem Charakter"}
          characters={characters}
          participantIds={participantIds}
          foreignMasks={foreignMasks}
          narrator={narrator}
          showToolbar={showToolbar}
          writerId={writerId}
          ownCharacters={ownCharacters}
          recentCharacterIds={recentCharacterIds}
          onTyping={() => announceTyping("write")}
          actions={!narrator && maskControl}
        />
      ) : (
        <>
          <DiceTab
            key={writerId}
            storyPostId={storyPostId}
            worldId={worldId}
            sheetUrl={writer?.sheet_url}
            targets={others}
            ownCharacters={ownCharacters}
            writerId={writerId}
            onTyping={() => announceTyping("roll")}
            luckKey={offerIds.join(",")}
            luck={offer && <LuckOffers storyPostId={storyPostId} worldId={worldId} writerId={writerId} offer={offer} dismissed={dismissed} onDismiss={dismissLuck} />}
          />
          <div className="flex flex-wrap items-center gap-3">
            {maskControl}
            <BranchPicker />
          </div>
        </>
      )}
    </div>
  );
}
