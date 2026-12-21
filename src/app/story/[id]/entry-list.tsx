"use client";

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AtSign, ListFilter, VenetianMask } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { parseMentionedCharacterIdsFromHtml } from "@/lib/mentions";
import type { Character, StoryEntry } from "@/lib/types";
import { HIGHLIGHT_EVENT, flashEntries, highlightEntries } from "@/lib/scene-quote";
import { EarlierEntries } from "./earlier-entries";
import { ChapterFold } from "./chapter-fold";
import { BranchBar, BranchTag, MAIN, useSceneBranches } from "./scene-branches";
import { ChapterForm } from "./chapter-form";
import type { WikiCalendar } from "@/lib/wiki-calendar";
import type { DayAnchor } from "@/lib/story-calendar";
import { StoryEntryItem } from "./story-entry-item";
import { useSceneMasks } from "./scene-masks";
import { isMaskKey, maskCharacter, maskKey } from "@/lib/scene-mask";
import { captureScrollAnchor } from "@/lib/keep-scroll";
import { loadEarlierEntries, type LoadedEntry } from "../entries-actions";
import { insertChapter } from "../actions";
import { EXPAND_EARLIER_EVENT, GO_START_DONE_EVENT, GO_START_EVENT } from "@/lib/scene-nav";

// Marken zählen nicht als Beitrag: Kapitel und Ankündigungen (in der Datenbank beide kind = 'chapter')
function isMark(kind: string | null | undefined): boolean {
  return kind === "chapter" || kind === "announcement";
}

export type EntryListItem = {
  id: string;
  kind: string;
  createdAt: string;
  authorId: string;
  // Strang (null = Hauptstrang)
  branchId?: string | null;
  mentionedIds: string[];
  node: React.ReactNode;
};
// color: verborgenes Profil (voller Name, Masken-Symbol in seiner Farbe)
export type FilterCharacter = { id: string; name: string; own: boolean; wrote: boolean; color?: string };

type Mode = "mentions" | "author" | "both";
const MODES: { id: Mode; label: string }[] = [
  { id: "mentions", label: "Erwähnt" },
  { id: "author", label: "Geschrieben von" },
  { id: "both", label: "Beides" },
];
const KEEP_VISIBLE = 5;

// Beiträge einer Szene: die letzten sind sichtbar, ältere lassen sich einklappen. Zusätzlich lässt sich nach einem
// Charakter filtern (@Erwähnungen und/oder Beiträge dieses Charakters), um beim Antworten schnell das Relevante zu sehen.
export function EntryList({
  items,
  characters,
  storyPostId,
  myCharacterIds,
  mentionCharacters,
  ownCharacters = [],
  recentCharacterIds = [],
  olderCount = 0,
  olderBefore = null,
  sessionStart = null,
  chapterTools = null,
}: {
  items: EntryListItem[];
  // „Session beginnt hier“ auch an nachgeladenen und neu eintreffenden Beiträgen: darf ich (Mitspielende), Ende der letzten Session, gewählter Anfang
  sessionStart?: { canSet: boolean; lastEnd: string | null; pendingEntryId: string | null } | null;
  // Kapitel innerhalb der Szene anlegen („Kapitel beginnt hier“, Trenner zwischen Nachrichten): Mitspielende, mit Kalender für das Datum
  chapterTools?: { canInsert: boolean; calendar: WikiCalendar; anchor?: DayAnchor | null } | null;
  // Noch nicht geladene frühere Beiträge und der Zeitpunkt des ältesten geladenen (Kapitel zählen nicht mit)
  olderCount?: number;
  olderBefore?: string | null;
  characters: FilterCharacter[];
  storyPostId: string;
  // Für neu eintreffende Beiträge (Realtime): wer darf sie bearbeiten/löschen, und wer sind
  // die Charaktere für Avatar/Name und @-Erwähnungen im Bearbeiten-Formular.
  myCharacterIds: string[];
  mentionCharacters: Character[];
  ownCharacters?: Character[];
  recentCharacterIds?: string[];
}) {
  const { own: ownMasks, lookup: lookupMask } = useSceneMasks();
  const { filter: branchFilter, branches, find: findBranch, mainLabel, setFilter: setBranchFilter, setWriteTo } = useSceneBranches();
  // Für den Realtime-Kanal, der nur einmal aufgebaut wird
  const mine = useRef({ ids: myCharacterIds, characters: mentionCharacters, ownMaskIds: new Set<string>() });
  useEffect(() => {
    mine.current = { ids: myCharacterIds, characters: mentionCharacters, ownMaskIds: new Set(ownMasks.map((m) => m.id)) };
  }, [myCharacterIds, mentionCharacters, ownMasks]);
  const [filterId, setFilterId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("mentions");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  // Neue Beiträge anderer, die diese Szene offen haben, kommen per Realtime dazu – kein Neuladen nötig.
  const [live, setLive] = useState<StoryEntry[]>([]);
  const seenIds = useRef<Set<string>>(new Set(items.map((i) => i.id)));
  // Gelöschte Beiträge (auch die von anderen) verschwinden sofort bei allen, die die Szene offen haben.
  const router = useRouter();
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());
  // Nachgeladene frühere Beiträge
  const [older, setOlder] = useState<LoadedEntry[]>([]);
  const [remaining, setRemaining] = useState(olderCount);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const cursor = useRef<string | null>(olderBefore);
  // Lesestelle für das Einsetzen nachgeladener Beiträge: wird nach dem Rendern, noch vor dem nächsten Bild, wiederhergestellt
  const anchorRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    anchorRef.current?.();
    anchorRef.current = null;
  }, [older]);
  const tried = useRef<Set<string>>(new Set());
  const known = useRef<Set<string>>(new Set(items.map((i) => i.id)));

  async function loadOlder(until?: string): Promise<boolean> {
    if (!cursor.current || loadingOlder) return false;
    setLoadingOlder(true);
    setLoadError(null);
    const res = await loadEarlierEntries(storyPostId, cursor.current, until);
    setLoadingOlder(false);
    if ("error" in res) {
      setLoadError(res.error);
      return false;
    }
    if (res.items.length > 0) {
      for (const it of res.items) {
        known.current.add(it.entry.id);
        seenIds.current.add(it.entry.id);
      }
      cursor.current = res.items[0].entry.created_at;
      if (until === undefined) anchorRef.current = captureScrollAnchor(Array.from(document.querySelectorAll<HTMLElement>("#beitragsliste [id^='beitrag-']"), (el) => el.id));
      setOlder((prev) => [...res.items, ...prev]);
    }
    setRemaining(res.remaining);
    return res.items.length > 0;
  }

  // Wenn der eigene Beitrag (Fortsetzung/Wurf/Kapitel) durch revalidatePath() serverseitig neu
  // in `items` auftaucht, muss das hier nachgezogen werden - sonst hält der Realtime-Listener
  // ihn weiterhin für "noch nicht gesehen" und hängt ihn zusätzlich an `live` an (Duplikat).
  useEffect(() => {
    for (const item of items) seenIds.current.add(item.id);
  }, [items]);
  // Was inzwischen serverseitig in `items` steht, wird aus `live` ausgeblendet (statt den Zustand nachzuziehen).
  const liveEntries = useMemo(() => {
    const itemIds = new Set(items.map((i) => i.id));
    return live.filter((entry) => !itemIds.has(entry.id));
  }, [live, items]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`story-entries-${storyPostId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "story_entries", filter: `story_post_id=eq.${storyPostId}` },
        (payload) => {
          const row = payload.new as StoryEntry;
          if (seenIds.current.has(row.id)) return;
          seenIds.current.add(row.id);
          // Eine Kapitel-Marke kann vor schon vorhandenen Nachrichten liegen: Liste neu laden statt ans Ende zu hängen
          if (row.kind === "chapter") {
            router.refresh();
            return;
          }
          void (async () => {
            const { characters: known, ownMaskIds, ids } = mine.current;
            const mask = row.mask_id ? await lookupMask(row.mask_id) : null;
            const targetName = row.roll_target_mask_id
              ? (await lookupMask(row.roll_target_mask_id))?.label
              : known.find((c) => c.id === row.roll_target_character_id)?.name;
            const authorId = mask ? maskKey(mask.id) : row.character_id;
            const entry: StoryEntry = {
              ...row,
              character_id: authorId,
              mask,
              characters: mask ? maskCharacter(mask) : (known.find((c) => c.id === row.character_id) ?? null),
              roll_target_character: targetName ? { name: targetName } : null,
            };
            setLive((prev) => [...prev, entry]);
            // Kampf: Stand der Angriffe kommt vom Server (der Angriff selbst wird kurz nach dem Eintrag gespeichert)
            if (row.combat_kind) window.setTimeout(() => router.refresh(), 1500);
            // Beiträge anderer leuchten kurz auf (ohne zu scrollen), damit man sieht, was neu ist; eigene nicht
            if (!ids.includes(authorId) && !(mask && ownMaskIds.has(mask.id))) flashEntries([row.id]);
          })();
        },
      )
      // DELETE-Ereignisse lassen sich nicht nach Szene filtern; die ID reicht, fremde IDs sind hier wirkungslos.
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "story_entries" }, (payload) => {
        const id = (payload.old as { id?: string }).id;
        if (!id || !seenIds.current.has(id)) return;
        setDeletedIds((prev) => new Set(prev).add(id));
        // Serverseitig gerenderte Teile (z. B. die Vorschau des letzten Beitrags) mitziehen.
        router.refresh();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "story_entries", filter: `story_post_id=eq.${storyPostId}` }, (payload) => {
        const row = payload.new as StoryEntry;
        if (!row?.id || !seenIds.current.has(row.id)) return;
        // Beitrag in der live-Liste aktualisieren (falls er dort liegt, ansonsten reicht router.refresh)
        const apply = (e: StoryEntry): StoryEntry => {
          if (e.id !== row.id) return e;
          const next = { ...e, content: row.content, updated_at: row.updated_at, branch_id: row.branch_id ?? null };
          // Enttarnt: ab jetzt steht der Charakter an der Nachricht
          if (!e.mask_id || row.mask_id) return next;
          return { ...next, mask_id: null, mask: null, character_id: row.character_id, characters: mine.current.characters.find((c) => c.id === row.character_id) ?? null };
        };
        setLive((prev) => prev.map(apply));
        setOlder((prev) => prev.map((o) => (o.entry.id === row.id ? { entry: apply(o.entry), displayHtml: null } : o)));
        // Hervorhebung (für alle, die die Szene offen haben) und Inhalt aktualisieren
        window.setTimeout(() => highlightEntries([row.id]), 50);
        router.refresh();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyPostId]);

  // „Zum Anfang“: alle früheren Beiträge nachladen (in Etappen) und nach oben scrollen
  useEffect(() => {
    let running = false;
    async function goStart() {
      if (running) return;
      running = true;
      try {
        for (let round = 0; cursor.current && round < 80; round++) {
          const res = await loadEarlierEntries(storyPostId, cursor.current);
          if ("error" in res) {
            setLoadError(res.error);
            break;
          }
          if (res.items.length === 0) {
            cursor.current = null;
            setRemaining(0);
            break;
          }
          for (const it of res.items) {
            known.current.add(it.entry.id);
            seenIds.current.add(it.entry.id);
          }
          cursor.current = res.items[0].entry.created_at;
          setOlder((prev) => [...res.items, ...prev]);
          setRemaining(res.remaining);
          if (res.remaining <= 0) {
            cursor.current = null;
            break;
          }
        }
      } finally {
        running = false;
        // Eingeklappte frühere Beiträge aufklappen, dann ohne sanftes Scrollen (das bricht bei langen Strecken ab) an den Listenanfang springen
        window.dispatchEvent(new Event(EXPAND_EARLIER_EVENT));
        const toStart = () => {
          const list = Array.from(document.querySelectorAll<HTMLElement>("#beitragsliste")).find((el) => el.offsetParent !== null);
          list?.scrollIntoView({ block: "start", behavior: "instant" });
        };
        window.setTimeout(() => {
          toStart();
          // Nachladende Bilder verschieben die Lage kurz: noch zweimal nachziehen
          window.setTimeout(toStart, 250);
          window.setTimeout(() => {
            toStart();
            window.dispatchEvent(new Event(GO_START_DONE_EVENT));
          }, 600);
        }, 200);
      }
    }
    window.addEventListener(GO_START_EVENT, goStart);
    return () => window.removeEventListener(GO_START_EVENT, goStart);
  }, [storyPostId]);

  // Sprung zu einem Beitrag, der noch nicht geladen ist (Link, Suchtreffer, Zitat): erst nachladen, dann erneut anspringen
  useEffect(() => {
    function missing(ids: string[]) {
      return ids.find((id) => !known.current.has(id) && !tried.current.has(id));
    }
    async function handle(ids: string[]) {
      const target = missing(ids);
      if (!target || !cursor.current) return;
      tried.current.add(target);
      if (await loadOlder(target)) window.setTimeout(() => window.dispatchEvent(new CustomEvent<string[]>(HIGHLIGHT_EVENT, { detail: ids })), 80);
    }
    const onHighlight = (e: Event) => {
      const ids = (e as CustomEvent<string[]>).detail;
      if (ids?.length) void handle(ids);
    };
    window.addEventListener(HIGHLIGHT_EVENT, onHighlight);
    // Link mit #beitrag-… beim Öffnen
    if (location.hash.startsWith("#beitrag-")) {
      const extra = (new URLSearchParams(location.search).get("hervor") ?? "").split(",").filter((id) => /^[0-9a-f-]{36}$/i.test(id));
      void handle(extra.length ? extra : [location.hash.slice("#beitrag-".length)]);
    }
    return () => window.removeEventListener(HIGHLIGHT_EVENT, onHighlight);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function onDown(e: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  function matches(item: EntryListItem, id: string, m: Mode) {
    if (isMark(item.kind)) return false;
    const mentioned = item.mentionedIds.includes(id);
    const written = item.authorId === id && item.kind !== "narrator";
    // Verborgene Charaktere kann man nicht erwähnen: bei ihnen zählt immer, was sie geschrieben haben
    if (isMaskKey(id)) return written;
    return m === "mentions" ? mentioned : m === "author" ? written : mentioned || written;
  }

  const sessionStartProps = (entry: { id: string; kind?: string | null; created_at: string }) => ({
    canSetSessionStart: !!sessionStart?.canSet && !isMark(entry.kind) && (!sessionStart.lastEnd || entry.created_at > sessionStart.lastEnd),
    isSessionStart: !!sessionStart && sessionStart.pendingEntryId === entry.id,
  });

  const chapterProps = (entry: { kind?: string | null }) => ({
    canInsertChapter: !!chapterTools?.canInsert && !isMark(entry.kind),
    calendar: chapterTools?.calendar,
    dayAnchor: chapterTools?.anchor,
  });

  const olderListItems: EntryListItem[] = older.map(({ entry, displayHtml }) => ({
    id: entry.id,
    kind: entry.kind ?? "entry",
    createdAt: entry.created_at,
    authorId: entry.character_id,
    branchId: entry.branch_id ?? null,
    mentionedIds: parseMentionedCharacterIdsFromHtml(entry.content),
    node: (
      <StoryEntryItem
        entry={entry}
        storyPostId={storyPostId}
        canManage={myCharacterIds.includes(entry.character_id)}
        mentionCharacters={mentionCharacters}
        displayHtml={displayHtml ?? undefined}
        ownCharacters={ownCharacters}
        recentCharacterIds={recentCharacterIds}
        {...sessionStartProps(entry)}
        {...chapterProps(entry)}
      />
    ),
  }));
  const liveListItems: EntryListItem[] = liveEntries.map((entry) => ({
    id: entry.id,
    kind: entry.kind ?? "entry",
    createdAt: entry.created_at,
    authorId: entry.character_id,
    branchId: entry.branch_id ?? null,
    mentionedIds: isMark(entry.kind) ? [] : parseMentionedCharacterIdsFromHtml(entry.content),
    node: (
      <StoryEntryItem
        entry={entry}
        storyPostId={storyPostId}
        canManage={myCharacterIds.includes(entry.character_id)}
        mentionCharacters={mentionCharacters}
        ownCharacters={ownCharacters}
        recentCharacterIds={recentCharacterIds}
        {...sessionStartProps(entry)}
        {...chapterProps(entry)}
      />
    ),
  }));
  // Nachgeladene frühere Beiträge werden nach Zeit zwischen die schon sichtbaren (und die Kapitel) einsortiert
  const baseItems =
    olderListItems.length > 0
      ? [...items, ...olderListItems].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      : items;
  const mergedItems = liveEntries.length > 0 ? [...baseItems, ...liveListItems] : baseItems;
  const allItems = deletedIds.size > 0 ? mergedItems.filter((i) => !deletedIds.has(i.id)) : mergedItems;

  // Strang: nur dessen Beiträge (Kapitel-Marken bleiben stehen); ein Strang, den es nicht mehr gibt, filtert nichts
  const knownBranchIds = new Set(branches.map((b) => b.id));
  const branchCounts: Record<string, number> = {};
  for (const i of allItems) {
    if (isMark(i.kind)) continue;
    const key = i.branchId && knownBranchIds.has(i.branchId) ? i.branchId : MAIN;
    branchCounts[key] = (branchCounts[key] ?? 0) + 1;
  }
  const activeBranch = branchFilter && (branchFilter === MAIN || knownBranchIds.has(branchFilter)) ? branchFilter : null;
  const inBranch = (i: EntryListItem) =>
    !activeBranch || isMark(i.kind) || (activeBranch === MAIN ? !i.branchId || !knownBranchIds.has(i.branchId) : i.branchId === activeBranch);
  const inScene = activeBranch ? allItems.filter(inBranch) : allItems;

  // Neues in anderen Strängen: Punkt am Strang, solange man nicht dort (oder in „Alle“) liest. Gemerkt wird nur auf diesem Gerät.
  const seenKey = `strang-gesehen-${storyPostId}`;
  const [seen, setSeen] = useState<Record<string, string>>({});
  const branchIdsKey = branches.map((b) => b.id).join(",");
  useEffect(() => {
    let base: Record<string, string> = {};
    try {
      base = JSON.parse(localStorage.getItem(seenKey) || "{}");
    } catch {}
    const now = new Date().toISOString();
    const next = { ...base };
    for (const id of [MAIN, ...(branchIdsKey ? branchIdsKey.split(",") : [])]) {
      if (!activeBranch || activeBranch === id || !next[id]) next[id] = now;
    }
    try {
      localStorage.setItem(seenKey, JSON.stringify(next));
    } catch {}
    window.setTimeout(() => setSeen(next), 0);
  }, [activeBranch, allItems.length, branchIdsKey, seenKey]);
  const unreadBranches = new Set<string>();
  if (activeBranch) {
    const mine = new Set(myCharacterIds);
    for (const i of allItems) {
      if (isMark(i.kind)) continue;
      const key = i.branchId && knownBranchIds.has(i.branchId) ? i.branchId : MAIN;
      if (key === activeBranch || !seen[key]) continue;
      if (Date.parse(i.createdAt) > Date.parse(seen[key]) && !(i.authorId && mine.has(i.authorId))) unreadBranches.add(key);
    }
  }

  const filter = filterId ? characters.find((c) => c.id === filterId) ?? null : null;
  const shown = filter ? inScene.filter((i) => matches(i, filter.id, mode)) : inScene;
  const showFilterBar = allItems.length >= 3 && characters.length > 0;
  // Direkt sichtbar: wer in der Szene selbst geschrieben hat. Alle anderen (eigene Charaktere,
  // die hier noch nicht dran waren, oder nur Erwähnte) landen im "weitere"-Button, damit die
  // Leiste nicht überläuft und man am Desktop nicht scrollen muss, um sie zu sehen.
  const primary = characters.filter((c) => c.wrote);
  const secondary = characters.filter((c) => !c.wrote);

  // Trenner „+ Kapitel beginnt hier“ zwischen den Nachrichten (nur mit Maus sichtbar; Formular erscheint an dieser Stelle)
  const [insertBefore, setInsertBefore] = useState<string | null>(null);
  // Beiträge eines Strangs: farbiger Rand rechts, so hoch wie die Nachricht; der Name steht nur am ersten Beitrag einer Folge (und gar nicht, wenn man nur diesen Strang liest)
  const nameFirst = new Set<string>();
  {
    let prev: string | null = null;
    for (const i of shown) {
      if (isMark(i.kind)) continue;
      const key = i.branchId && knownBranchIds.has(i.branchId) ? i.branchId : null;
      if (key && key !== prev && activeBranch !== key) nameFirst.add(i.id);
      prev = key;
    }
  }
  // „↳ Strang … zweigt hier ab“ unter dem Beitrag, an dem ein Strang beginnt (Klick zeigt den Strang)
  const pickBranch = (id: string) => {
    setBranchFilter(id);
    setWriteTo(id);
  };
  const forkMarks = (itemId: string) => {
    const forks = branches.filter((b) => b.from_entry_id === itemId);
    if (forks.length === 0) return null;
    return (
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 pl-12 text-xs">
        {forks.map((b) => (
          <button key={b.id} type="button" onClick={() => pickBranch(b.id)} className="flex items-center gap-1 transition hover:underline" style={{ color: b.color }}>
            <span aria-hidden>↳</span> Strang „{b.name}“ zweigt hier ab
          </button>
        ))}
      </div>
    );
  };
  const tagged = (item: EntryListItem) => {
    const branch = !isMark(item.kind) && item.branchId ? findBranch(item.branchId) : undefined;
    const marks = !isMark(item.kind) ? forkMarks(item.id) : null;
    if (!branch)
      return marks ? (
        <>
          {item.node}
          {marks}
        </>
      ) : (
        item.node
      );
    return (
      <>
        <div>
          {nameFirst.has(item.id) && <BranchTag id={item.branchId} />}
          <div className="rounded-r-[12px] border-r-4" style={{ borderColor: branch.color }}>
            {item.node}
          </div>
        </div>
        {marks}
      </>
    );
  };
  // Zwischen zwei Beiträgen erscheint beim Überfahren (nur mit Maus) „+ Kapitel beginnt hier“; am Handy gibt es das Symbol am Beitrag
  const withDivider = (item: EntryListItem) =>
    chapterTools?.canInsert && !isMark(item.kind) ? (
      <>
        {insertBefore === item.id ? (
          <ChapterForm
            calendar={chapterTools.calendar}
            heading="Neues Kapitel vor dieser Nachricht"
            anchor={chapterTools.anchor}
            submitLabel="Kapitel beginnen"
            onCancel={() => setInsertBefore(null)}
            onSubmit={async (formData) => {
              const err = await insertChapter(storyPostId, item.id, formData);
              if (!err) {
                setInsertBefore(null);
                router.refresh();
              }
              return err;
            }}
          />
        ) : (
          <div className="relative hidden h-0 [@media(hover:hover)]:block">
            <button
              type="button"
              onClick={() => setInsertBefore(item.id)}
              aria-label="Hier beginnt ein Kapitel"
              className="group/gap absolute inset-x-0 -top-4 z-[1] flex h-4 items-center gap-2 text-xs text-muted opacity-0 transition hover:text-accent focus-visible:opacity-100 hover:opacity-100"
            >
              <span className="h-px flex-1 border-t border-dashed border-line group-hover/gap:border-accent" />
              + Kapitel beginnt hier
              <span className="h-px flex-1 border-t border-dashed border-line group-hover/gap:border-accent" />
            </button>
          </div>
        )}
        {tagged(item)}
      </>
    ) : (
      tagged(item)
    );

  const mark = (list: EntryListItem[], offset: number) =>
    list.map((item, i) =>
      offset + i === shown.length - 1 ? (
        <div key={item.id} id="letzter-beitrag" className="scroll-mt-20">
          {withDivider(item)}
        </div>
      ) : (
        <div key={item.id}>{withDivider(item)}</div>
      ),
    );

  // Ein Filterknopf rechts in der Strang-Leiste: Charaktere (wer schrieb oder wird erwähnt)
  const filterMenu =
    showFilterBar ? (
      <div ref={menuRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs transition active:scale-95 ${
            filter ? "bg-accent-strong text-on-accent-strong" : "text-fg-soft hover:bg-surface-2 hover:text-fg"
          }`}
        >
          <ListFilter className="h-3 w-3" strokeWidth={2.5} />
          Filter
        </button>
        {menuOpen && (
          <div role="menu" aria-label="Filter" className="menu-pop absolute right-0 top-full z-30 mt-1 max-h-80 w-64 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-line bg-surface p-1.5 shadow-lg">
            {showFilterBar &&
              [...primary, ...secondary].map((c) => {
                const count = allItems.filter((i) => matches(i, c.id, mode)).length;
                const active = filterId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => {
                      setFilterId(active ? null : c.id);
                      setMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-left text-sm transition ${active ? "bg-accent-strong/15 text-accent" : "text-fg-soft hover:bg-surface-2 hover:text-fg"}`}
                  >
                    {c.color ? <VenetianMask className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} style={{ color: c.color }} /> : <AtSign className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />}
                    <span className="min-w-0 flex-1 truncate">{c.color ? c.name : c.name.split(" ")[0]}</span>
                    {c.own && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-label="dein Charakter" />}
                    <span className="shrink-0 text-xs text-muted">{count}</span>
                  </button>
                );
              })}
          </div>
        )}
      </div>
    ) : null;

  const earlierCount = filter ? 0 : Math.max(0, shown.length - KEEP_VISIBLE);

  // Mit Kapiteln: die Szene besteht aus Abschnitten (Anfang, dann je Kapitel-Marke), deren Beiträge sich einklappen lassen
  const hasChapters = !filter && shown.some((i) => i.kind === "chapter");
  const segments: { chapter: EntryListItem | null; entries: EntryListItem[] }[] = [{ chapter: null, entries: [] }];
  if (hasChapters) {
    for (const i of shown) {
      if (i.kind === "chapter") segments.push({ chapter: i, entries: [] });
      else segments[segments.length - 1].entries.push(i);
    }
  }
  const writingCount = shown.filter((i) => !isMark(i.kind)).length;
  const lastShownId = shown[shown.length - 1]?.id;
  const wrapOne = (item: EntryListItem) =>
    item.id === lastShownId ? (
      <div key={item.id} id="letzter-beitrag" className="scroll-mt-20">
        {withDivider(item)}
      </div>
    ) : (
      <div key={item.id}>{withDivider(item)}</div>
    );

  return (
    <>
      <BranchBar counts={branchCounts} unread={unreadBranches} trailing={filterMenu} />
      {filter && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted">
          <div className={`rounded-full border border-line bg-surface p-0.5 ${isMaskKey(filter.id) ? "hidden" : "flex"}`} role="group" aria-label="Filterart">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                aria-pressed={mode === m.id}
                className={`rounded-full px-2.5 py-1 transition ${mode === m.id ? "bg-surface-3 font-medium text-fg" : "hover:text-fg"}`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <span>
            {shown.length} {shown.length === 1 ? "Beitrag" : "Beiträge"} für {isMaskKey(filter.id) ? filter.name : filter.name.split(" ")[0]}
          </span>
          <button type="button" onClick={() => setFilterId(null)} className="rounded-full px-2 py-0.5 text-fg-soft transition hover:bg-surface-2 hover:text-fg">
            Filter aufheben
          </button>
        </div>
      )}

      <div id="beitragsliste" className="mb-6 flex scroll-mt-24 flex-col gap-4">
        {!filter && activeBranch && shown.length === 0 && (
          <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">
            {remaining > 0 ? "In den geladenen Beiträgen ist hier nichts. Frühere Beiträge nachladen, um weiter zu suchen." : "In diesem Strang steht noch nichts."}
          </p>
        )}
        {filter && shown.length === 0 && (
          <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">
            Keine Beiträge{" "}
            {isMaskKey(filter.id) ? `von ${filter.name}` : `${mode === "mentions" ? "mit einer Erwähnung von" : mode === "author" ? "von" : "zu"} ${filter.name.split(" ")[0]}`}.
          </p>
        )}
        {remaining > 0 && !filter && (
          <button
            type="button"
            onClick={() => void loadOlder()}
            disabled={loadingOlder}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-line bg-surface px-4 py-2.5 text-sm text-fg-soft transition hover:bg-surface-2 hover:text-fg active:scale-[0.99] disabled:opacity-60"
          >
            {loadingOlder ? "Lade …" : `Frühere Beiträge laden (${remaining})`}
          </button>
        )}
        {loadError && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {loadError}
          </p>
        )}
        {hasChapters ? (
          segments.map((seg, idx) => {
            const isLast = idx === segments.length - 1;
            const key = seg.chapter?.id ?? "anfang";
            const counts: Record<string, number> = {};
            for (const e of seg.entries) {
              const k = e.branchId && knownBranchIds.has(e.branchId) ? e.branchId : MAIN;
              counts[k] = (counts[k] ?? 0) + 1;
            }
            // Stränge in diesem Kapitel als Chips (nur wenn man nicht schon einen Strang liest)
            const strands =
              branches.length > 0 && !activeBranch ? (
                <>
                  {(counts[MAIN] ?? 0) > 0 && Object.keys(counts).length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setBranchFilter(MAIN);
                        setWriteTo(null);
                      }}
                      className="flex items-center gap-1 rounded-full px-2 py-1 text-muted transition hover:bg-surface-2 hover:text-fg"
                    >
                      <span className="h-2 w-2 rounded-full bg-muted" aria-hidden />
                      {mainLabel} <span className="tabular-nums">{counts[MAIN]}</span>
                    </button>
                  )}
                  {branches
                    .filter((b) => (counts[b.id] ?? 0) > 0)
                    .map((b) => (
                      <button key={b.id} type="button" onClick={() => pickBranch(b.id)} className="flex items-center gap-1 rounded-full px-2 py-1 text-muted transition hover:bg-surface-2 hover:text-fg">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: b.color }} aria-hidden />
                        {b.name} <span className="tabular-nums">{counts[b.id]}</span>
                      </button>
                    ))}
                </>
              ) : null;
            const older = isLast && seg.entries.length > 20 ? seg.entries.length - 10 : 0;
            return (
              <Fragment key={key}>
                {seg.chapter && wrapOne(seg.chapter)}
                {seg.entries.length > 0 && (
                  <ChapterFold storyPostId={storyPostId} id={key} count={seg.entries.length} defaultOpen={isLast || writingCount <= 30} strands={strands}>
                    {older > 0 ? (
                      <>
                        <EarlierEntries count={older}>{seg.entries.slice(0, older).map(wrapOne)}</EarlierEntries>
                        {seg.entries.slice(older).map(wrapOne)}
                      </>
                    ) : (
                      seg.entries.map(wrapOne)
                    )}
                  </ChapterFold>
                )}
              </Fragment>
            );
          })
        ) : earlierCount >= 2 ? (
          <>
            <EarlierEntries count={earlierCount}>
              {shown.slice(0, earlierCount).map((i) => (
                <div key={i.id}>{withDivider(i)}</div>
              ))}
            </EarlierEntries>
            {mark(shown.slice(earlierCount), earlierCount)}
          </>
        ) : (
          mark(shown, 0)
        )}
      </div>
    </>
  );
}
