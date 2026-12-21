"use client";

import { CombatBar } from "./combat";
import { splitCombatCondition } from "@/lib/combat";
import { isCradleLabel, yesNoAnswer } from "@/lib/cradle";
import { confirmDialog, alertDialog } from "@/components/confirm-dialog";
import { EmojiHtml } from "@/components/custom-emoji-provider";
import { useEffect, useRef, useState, useActionState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { highlightEntries } from "@/lib/scene-quote";
import { GitBranch, BookMarked, Bookmark, Check, Clover, Copy, Dices, EyeOff, Flag, Pencil, Play, Shield, ShieldAlert, Swords, Trash2, Type } from "lucide-react";
import { CombatOutcome } from "@/components/combat-stat";
import { copyEntries } from "@/lib/entry-copy";
import { useClipSelection } from "./clip-selection";
import { MarkEventForm } from "./mark-event-form";
import { unmarkEvent } from "@/app/wiki/actions";
import { useRouter } from "next/navigation";
import { updateStoryEntry, deleteStoryEntry, updateChapter, chapterToScene, setEntrySpoiler, insertChapter } from "../actions";
import { chapterAnchor, chapterLabelText } from "@/lib/chapters";
import { ChapterForm } from "./chapter-form";
import { SceneAnnouncement } from "./scene-announcement";
import { setSessionStart } from "../session-actions";
import { SpoilerGate } from "@/components/spoiler-gate";
import { EventDateFields } from "@/components/event-date-fields";
import { formatDate, type EventDate, type WikiCalendar } from "@/lib/wiki-calendar";
import type { DayAnchor } from "@/lib/story-calendar";
import { CharacterAvatar } from "@/components/character-avatar";
import { NarratorAvatar } from "@/components/narrator-avatar";
import { RichTextEditor } from "@/components/rich-text-editor";
import { formatDateTime } from "@/lib/format";
import { NARRATOR_NAME, NARRATOR_SEGMENT_ID, plainWithNames, splitSegments } from "@/lib/segments";
import { BundleBuilder, type BundleSegment } from "./bundle-builder";
import { useDraft } from "@/lib/use-draft";
import type { Character, StoryEntry } from "@/lib/types";
import { effectiveRollValue } from "@/lib/roll-rules";
import { MaskAvatar, useSceneMasks } from "./scene-masks";
import { MAIN, useSceneBranches } from "./scene-branches";
import { confirmReveal } from "./mask-control";
import { BranchSelect } from "./scene-branches";

// Flagge, Stift und Papierkorb: mit Maus erst beim Darüberfahren, am Handy erst nach einmal Antippen der Nachricht
const REVEAL =
  "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100 [@media(hover:none)]:pointer-events-none [@media(hover:none)]:opacity-0 [@media(hover:none)]:group-data-[tapped]:pointer-events-auto [@media(hover:none)]:group-data-[tapped]:opacity-100";

export function StoryEntryItem({
  entry,
  storyPostId,
  canManage,
  mentionCharacters,
  chapterNumber,
  displayHtml,
  calendar,
  canEditChapter = false,
  canMark = false,
  markedEvent = null,
  eventType = null,
  sceneDate = null,
  ownCharacters = [],
  recentCharacterIds = [],
  canSetSessionStart = false,
  isSessionStart = false,
  canInsertChapter = false,
  dayAnchor = null,
}: {
  entry: StoryEntry;
  storyPostId: string;
  canManage: boolean;
  mentionCharacters: Character[];
  chapterNumber?: number;
  // Mit Wiki-Links und Hashtag-Links angereicherte Fassung von entry.content.
  displayHtml?: string;
  // Für Kapitel-Marken: Kalender der Welt (Datum) und ob man sie bearbeiten darf
  calendar?: WikiCalendar;
  canEditChapter?: boolean;
  // Nachricht als Ereignis für die Zeitleiste markieren: erlaubt?, schon markiert (Ereignisseite)?, Art „Ereignis“ der Welt, Datum der Szene als Vorschlag
  canMark?: boolean;
  markedEvent?: { id: string; title: string } | null;
  eventType?: string | null;
  sceneDate?: EventDate | null;
  // Eigene Figuren: nötig, um gebündelte Nachrichten abschnittsweise zu bearbeiten
  ownCharacters?: Character[];
  recentCharacterIds?: string[];
  // Diese Nachricht als Anfang der nächsten Session wählen (nur Mitspielende, nur nach dem Ende der letzten Session) / ist schon gewählt
  canSetSessionStart?: boolean;
  isSessionStart?: boolean;
  // „Kapitel beginnt hier“ an dieser Nachricht (Mitspielende; braucht den Kalender für das Datum)
  canInsertChapter?: boolean;
  // Wann das davor spielte (beim Datum eines Kapitels)
  dayAnchor?: DayAnchor | null;
}) {
  const { canCreate: canFork, forkHere, branches: sceneBranches, mainLabel, filter: branchFilter } = useSceneBranches();
  const [summaryFor, setSummaryFor] = useState<string>("main");
  const isRoll = !!entry.roll_label;
  const rollParts = splitCombatCondition(entry.roll_condition ?? null, entry.combat_kind ?? null);
  // Kampfwürfe (W100): „Wurf + Wert = Summe“ statt Erfolg oder Misserfolg; „defense“ ist ein mit Glückspunkt neu gewürfelter Angriff
  const isDuel = entry.roll_die === 100 && (entry.combat_kind === "attack" || entry.combat_kind === "defense");
  const isNarrator = entry.kind === "narrator";
  // Gebündelte Nachricht (mehrere Figuren): Abschnitte mit Bild und Namen
  const segments = isNarrator ? null : splitSegments(displayHtml ?? entry.content);
  const editSegments = isNarrator ? null : splitSegments(entry.content);
  const headerName = entry.characters?.name ?? "";
  // Verborgene Profile: Bezeichnung und Farbe statt Bild, Name und Link
  const { masks, own: ownMasks } = useSceneMasks();
  const maskFor = (id: string | null | undefined) => (id ? (masks.find((m) => m.id === id) ?? (entry.mask?.id === id ? entry.mask : undefined)) : undefined);
  // Beim Bearbeiten wählt man den eigenen Charakter; gespeichert wird wieder sein Profil
  const builderId = (id: string) => ownMasks.find((m) => m.id === id)?.characterId ?? id;
  const [editing, setEditing] = useState(false);
  // Entwurf der Bearbeitung (im Browser gesichert): nach dem Neuladen öffnet sich das Bearbeiten wieder mit dem Stand von vorher
  const editDraft = useDraft(canManage ? `draft:edit:${entry.id}` : "draft:edit:none", { content: "", segments: "" });
  const [draftContent, setDraftContent] = useState<string | null>(null);
  const [draftSegments, setDraftSegments] = useState<BundleSegment[] | null>(null);
  const editDraftChecked = useRef(false);
  useEffect(() => {
    if (!canManage || !editDraft.restored || editDraftChecked.current) return;
    editDraftChecked.current = true;
    const { content, segments } = editDraft.draft;
    try {
      if (segments && editSegments) {
        const parsed = JSON.parse(segments) as { characterId?: unknown; html?: unknown }[];
        const segs = (Array.isArray(parsed) ? parsed : []).filter((sg) => typeof sg?.characterId === "string" && typeof sg?.html === "string") as BundleSegment[];
        if (segs.length > 0) {
          // eslint-disable-next-line react-hooks/set-state-in-effect -- gesicherten Entwurf einmalig nach dem Laden einsetzen
          setDraftSegments(segs);
          setEditing(true);
        }
      } else if (content && !editSegments) {
        setDraftContent(content);
        setEditing(true);
      }
    } catch {
      /* kaputter Entwurf: ignorieren */
    }
  }, [canManage, editDraft.restored, editDraft.draft, editSegments]);
  // Beim Bearbeiten ist die Formatierungsleiste gleich da (über das „T“ lässt sie sich ausblenden)
  const [showToolbar, setShowToolbar] = useState(true);
  const updateAction = updateStoryEntry.bind(null, entry.id, storyPostId);
  const [error, formAction, pending] = useActionState(updateAction, null);
  const wasPending = useRef(false);

  useEffect(() => {
    if (wasPending.current && !pending && !error) {
      setEditing(false);
      editDraft.clear();
      setDraftContent(null);
      setDraftSegments(null);
      // Kurze Hervorhebung der soeben bearbeiteten Nachricht
      window.setTimeout(() => highlightEntries([entry.id]), 100);
    }
    wasPending.current = pending;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, error, entry.id]);

  // Solange das Bearbeiten-Formular offen ist, sehen andere im Composer „bearbeitet eine Nachricht…"
  useEffect(() => {
    if (!editing) return;
    const supabase = createClient();
    const channel = supabase.channel(`story-typing-${storyPostId}`);
    let timer: ReturnType<typeof setInterval> | undefined;
    channel.subscribe((status) => {
      if (status !== "SUBSCRIBED") return;
      const payload = {
        characterId: entry.character_id,
        name: isNarrator ? "Erzähler:in" : (entry.characters?.name ?? "Jemand"),
        kind: "edit" as const,
      };
      void channel.send({ type: "broadcast", event: "typing", payload });
      timer = setInterval(() => void channel.send({ type: "broadcast", event: "typing", payload }), 3000);
    });
    return () => {
      if (timer !== undefined) clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [editing, storyPostId, entry.character_id, entry.characters?.name, isNarrator]);

  const router = useRouter();
  const [markOpen, setMarkOpen] = useState(false);
  const [spoiler, setSpoiler] = useState(!!entry.is_spoiler);
  // Am Handy: einmal antippen zeigt die Knöpfe, ein Tippen daneben blendet sie wieder aus
  const [tapped, setTapped] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tapped) return;
    const outside = (e: PointerEvent) => {
      const target = e.target as Element;
      // Die Kapitel-Linie unter der letzten Nachricht erscheint nur solange eine Nachricht angetippt ist
      if (!cardRef.current?.contains(target) && !target.closest?.("[data-chapter-gap]")) setTapped(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [tapped]);
  const clipSelection = useClipSelection();
  const [copied, setCopied] = useState(false);
  const selectedForClip = !!clipSelection?.isSelected(entry.id);
  const [chapterEditing, setChapterEditing] = useState(false);
  const [insertingChapter, setInsertingChapter] = useState(false);
  const [splitting, setSplitting] = useState(false);

  async function splitChapter() {
    if (!(await confirmDialog({ message: "Dieses Kapitel zur eigenen Szene machen? Die Beiträge ab hier ziehen in die neue Szene um, die alte Szene wird abgeschlossen.", confirmLabel: "Zur Szene machen", danger: false }))) return;
    setSplitting(true);
    const result = await chapterToScene(entry.id, storyPostId);
    if ("error" in result) {
      setSplitting(false);
      void alertDialog(result.error);
    } else router.push(`/story/${result.id}`);
  }
  const [chapterError, setChapterError] = useState<string | null>(null);
  const [chapterPending, setChapterPending] = useState(false);

  async function saveChapter(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setChapterError(null);
    setChapterPending(true);
    const err = await updateChapter(entry.id, storyPostId, formData);
    setChapterPending(false);
    if (err) setChapterError(err);
    else setChapterEditing(false);
  }

  async function handleDelete() {
    if (!(await confirmDialog({ message: "Diesen Eintrag wirklich löschen?", confirmLabel: "Löschen", danger: true }))) return;
    const err = await deleteStoryEntry(entry.id, storyPostId);
    if (err) void alertDialog(err);
  }

  if (entry.kind === "chapter" && entry.is_announcement) {
    return (
      <SceneAnnouncement id={entry.id} storyPostId={storyPostId} title={entry.chapter_title ?? entry.content} text={entry.chapter_summary ?? null} canEdit={canEditChapter} canDelete={canEditChapter || canManage} />
    );
  }

  if (entry.kind === "chapter") {
    const chapterDate = entry.event_year != null && calendar ? formatDate(calendar, { year: entry.event_year, month: entry.event_month ?? null, day: entry.event_day ?? null }) : null;
    if (chapterEditing && calendar) {
      return (
        <form id={chapterAnchor(entry.id)} onSubmit={saveChapter} className="my-4 flex scroll-mt-28 flex-col gap-3 rounded-lg bg-surface-2 p-3">
          <input
            type="text"
            name="label"
            maxLength={40}
            defaultValue={entry.chapter_label ?? ""}
            placeholder={`Kapitel ${chapterNumber}`}
            aria-label="Bezeichnung (statt Kapitel)"
            className="rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-fg outline-none focus:border-accent"
          />
          <input
            type="text"
            name="title"
            required
            maxLength={100}
            defaultValue={entry.chapter_title ?? entry.content}
            aria-label="Name des Kapitels"
            className="rounded-md border border-line bg-surface px-3 py-2 font-serif text-xl text-fg outline-none focus:border-accent"
          />
          <EventDateFields prefix="date" calendar={calendar} initial={entry.event_year != null ? { year: entry.event_year, month: entry.event_month ?? null, day: entry.event_day ?? null } : null} label="Datum im Kalender der Welt" anchor={dayAnchor} />
          {sceneBranches.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Zusammenfassung für">
              <span className="text-muted">Zusammenfassung für</span>
              {[{ id: "main", name: mainLabel, color: null as string | null }, ...sceneBranches].map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSummaryFor(b.id)}
                  aria-pressed={summaryFor === b.id}
                  className={`flex items-center gap-1 rounded-full px-2.5 py-1 transition ${summaryFor === b.id ? "bg-accent-strong text-on-accent-strong" : "bg-surface text-fg-soft hover:text-fg"}`}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: b.color ?? "var(--muted)" }} aria-hidden />
                  {b.name}
                </button>
              ))}
            </div>
          )}
          <textarea
            name="summary"
            hidden={summaryFor !== "main"}
            maxLength={1500}
            rows={2}
            defaultValue={entry.chapter_summary ?? ""}
            placeholder="Was ist bisher geschehen? (für den Rückblick)"
            className="rounded-md border border-line bg-surface px-3 py-2 text-base text-fg outline-none focus:border-accent sm:text-sm"
          />
          {sceneBranches.map((b) => (
            <textarea
              key={b.id}
              name={`summary_branch_${b.id}`}
              hidden={summaryFor !== b.id}
              maxLength={1500}
              rows={2}
              defaultValue={entry.chapter_branch_summaries?.[b.id] ?? ""}
              placeholder={`Was ist im Strang „${b.name}“ bisher geschehen?`}
              className="rounded-md border border-line bg-surface px-3 py-2 text-base text-fg outline-none focus:border-accent sm:text-sm"
            />
          ))}
          {chapterError && <p className="text-xs text-red-600 dark:text-red-400">{chapterError}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={chapterPending} className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50">
              {chapterPending ? "Speichert..." : "Speichern"}
            </button>
            <button type="button" onClick={() => setChapterEditing(false)} className="rounded-md px-3 py-1.5 text-xs text-muted hover:text-fg">
              Abbrechen
            </button>
          </div>
        </form>
      );
    }
    return (
      <div id={chapterAnchor(entry.id)} className="group my-4 scroll-mt-28 text-center">
        <div className="flex items-center gap-3 text-muted">
          <span className="h-px flex-1 bg-line" />
          <span className="text-xs">{chapterLabelText(entry.chapter_label, chapterNumber ?? 2)}</span>
          <span className="h-px flex-1 bg-line" />
        </div>
        <h3 className="mt-2 font-serif text-2xl text-fg">{entry.chapter_title ?? entry.content}</h3>
        {chapterDate && <p className="mt-0.5 text-xs text-muted">{chapterDate}</p>}
        {(() => {
          // Liest man gerade einen Strang, zeigt das Kapitel dessen Zusammenfassung (sonst die allgemeine)
          const strandText = branchFilter && branchFilter !== MAIN ? entry.chapter_branch_summaries?.[branchFilter] : null;
          const text = strandText || entry.chapter_summary;
          return text ? <p className="mx-auto mt-1 max-w-md text-sm italic text-muted">{text}</p> : null;
        })()}
        {(canEditChapter || canManage) && (
          <div className="mt-1 flex justify-center gap-3">
            {canEditChapter && calendar && (
              <button
                type="button"
                onClick={() => setChapterEditing(true)}
                className="text-xs text-muted transition hover:text-fg md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
              >
                Kapitel bearbeiten
              </button>
            )}
            {canEditChapter && (
              <button
                type="button"
                onClick={splitChapter}
                disabled={splitting}
                className="text-xs text-muted transition hover:text-fg disabled:opacity-50 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
              >
                {splitting ? "Wandle um..." : "Als eigene Szene"}
              </button>
            )}
            {canManage && (
              <button
                type="button"
                onClick={handleDelete}
                className="text-xs text-muted transition hover:text-red-500 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
              >
                Kapitel entfernen
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // Gebündelte Nachricht (nicht beim Bearbeiten): jeder Abschnitt sieht aus wie eine eigene Nachricht.
  // Der erste steckt in der Karte mit den Aktionen, die weiteren folgen darunter.
  const bundled = !editing && segments ? segments : null;
  const first = bundled ? bundled[0] : null;
  const firstChar = first ? mentionCharacters.find((x) => x.id === first.id) : null;
  const firstId = first?.id ?? entry.character_id;
  const firstName = first ? (firstChar?.name ?? first.name) : headerName;
  const firstAvatar = first ? firstChar?.avatar_url : entry.characters?.avatar_url;
  // Ganzer Beitrag oder erster Abschnitt „als Erzähler:in“
  const headNarrator = isNarrator || first?.id === NARRATOR_SEGMENT_ID;
  const headMask = headNarrator ? undefined : maskFor(first ? first.id : entry.mask_id);
  const shownName = headMask?.label ?? firstName;
  // Meine verborgenen Profile in dieser Nachricht: nur ich sehe, wer dahintersteckt, und kann enttarnen
  const myHidden = ownMasks.filter((m) => m.id === entry.mask_id || segments?.some((sg) => sg.id === m.id));
  const characterNameOf = (id: string) => ownCharacters.find((c) => c.id === id)?.name ?? mentionCharacters.find((c) => c.id === id)?.name ?? "dein Charakter";

  return (
    <div className="flex flex-col">
    {isSessionStart && (
      <div className="mb-2 flex items-center gap-2 text-xs font-medium text-accent">
        <span className="h-px flex-1 bg-accent/40" />
        <Play className="h-3 w-3 fill-current" strokeWidth={2} />
        Session-Anfang
        <span className="h-px flex-1 bg-accent/40" />
      </div>
    )}
    {insertingChapter && calendar && (
      <ChapterForm
        calendar={calendar}
        heading="Neues Kapitel vor dieser Nachricht"
        anchor={dayAnchor}
        submitLabel="Kapitel beginnen"
        onCancel={() => setInsertingChapter(false)}
        onSubmit={async (formData) => {
          const err = await insertChapter(storyPostId, entry.id, formData);
          if (!err) {
            setInsertingChapter(false);
            router.refresh();
          }
          return err;
        }}
      />
    )}
    <div className="flex gap-3">
      {isNarrator ? (
        <NarratorAvatar size={32} />
      ) : (
        <div className="flex shrink-0 flex-col items-center">
          {headNarrator ? (
            <NarratorAvatar size={32} />
          ) : headMask ? (
            <MaskAvatar color={headMask.color} />
          ) : (
            <Link href={`/characters/${firstId}/chabo`} aria-label={`ChaBo von ${firstName || "Charakter"}`} className="h-fit shrink-0">
              <CharacterAvatar name={firstName || "?"} avatarUrl={firstAvatar} size={32} />
            </Link>
          )}
          {bundled && bundled.length > 1 && <span className="mt-1 w-px flex-1 bg-line" />}
        </div>
      )}
      <div
        id={`beitrag-${entry.id}`}
        ref={cardRef}
        data-tapped={tapped ? "" : undefined}
        data-author={headNarrator ? NARRATOR_NAME : shownName}
        onClick={(e) => {
          // Läuft gerade eine Auswahl, wählt ein Klick auf die Nachricht (Links und Knöpfe darin bleiben unberührt)
          if (clipSelection?.picking && !(e.target as HTMLElement).closest("a, button, input, textarea, select, form, [contenteditable]")) {
            clipSelection.pick(entry.id);
            return;
          }
          if (!window.matchMedia("(hover: none)").matches) return;
          if ((e.target as HTMLElement).closest("a, button, input, textarea, select, form, [contenteditable]")) return;
          setTapped((v) => !v);
        }}
        className={`group min-w-0 flex-1 scroll-mt-24 rounded-lg ${bundled && bundled.length > 1 ? "rounded-b-none" : ""} border bg-surface px-4 py-2 ${selectedForClip ? "ring-2 ring-accent" : ""} ${clipSelection?.picking ? "cursor-pointer select-none" : ""} ${markedEvent ? "border-accent/50 border-l-[3px] border-l-accent" : "border-line"}`}
      >
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            {headNarrator ? (
              <p className="whitespace-nowrap text-sm font-medium text-fg">{NARRATOR_NAME}</p>
            ) : headMask ? (
              <p className="shrink-0 whitespace-nowrap text-sm font-semibold" style={{ color: headMask.color }}>
                {headMask.label}
              </p>
            ) : (
              <Link href={`/characters/${firstId}/chabo`} className="shrink-0 whitespace-nowrap text-sm font-medium text-fg transition hover:text-accent">
                {firstName}
              </Link>
            )}
            <p className="shrink-0 whitespace-nowrap text-xs text-muted">
              {formatDateTime(entry.created_at)}
              {entry.updated_at && " · bearbeitet"}
            </p>
            {myHidden.map((m) => (
              <span key={m.id} className="inline-flex items-center gap-1.5 text-xs text-muted">
                nur du siehst: {characterNameOf(m.characterId)}
                <button
                  type="button"
                  onClick={() =>
                    void confirmReveal(storyPostId, m, characterNameOf(m.characterId)).then((err) => {
                      if (err) void alertDialog(err);
                      else router.refresh();
                    })
                  }
                  className="rounded-full border border-line px-2 py-0.5 font-medium text-fg-soft transition hover:bg-surface-3 hover:text-fg"
                >
                  Enttarnen
                </button>
              </span>
            ))}
          </div>
          {!editing && (
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {!isRoll && (
                <button
                  type="button"
                  onClick={() =>
                    void copyEntries([entry.id], false).then((ok) => {
                      if (!ok) return;
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1500);
                    })
                  }
                  title={copied ? "Kopiert" : "Nachricht kopieren"}
                  aria-label={copied ? "Kopiert" : "Nachricht kopieren"}
                  className={`rounded p-1 transition hover:bg-surface-2 ${copied ? "text-accent" : `text-muted hover:text-fg ${REVEAL}`}`}
                >
                  {copied ? <Check className="h-3.5 w-3.5" strokeWidth={2.25} /> : <Copy className="h-3.5 w-3.5" strokeWidth={2} />}
                </button>
              )}
              {clipSelection && (
                <button
                  type="button"
                  onClick={() => clipSelection.pick(entry.id)}
                  title="Als Ausschnitt wählen"
                  aria-label="Als Ausschnitt wählen"
                  aria-pressed={selectedForClip}
                  className={`rounded p-1 transition hover:bg-surface-2 ${selectedForClip ? "text-accent" : `text-muted hover:text-fg ${clipSelection.picking ? "" : REVEAL}`}`}
                >
                  <Bookmark className={`h-3.5 w-3.5 ${selectedForClip ? "fill-current" : ""}`} strokeWidth={2} />
                </button>
              )}
              {canMark && calendar &&
                (markedEvent ? (
                  <>
                  <Link
                    href={`/wiki/${markedEvent.id}`}
                    title={`Ereignis: ${markedEvent.title}`}
                    aria-label={`Ereignis: ${markedEvent.title}`}
                    className="rounded p-1 text-accent transition hover:bg-surface-2"
                  >
                    <Flag className="h-3.5 w-3.5 fill-current" strokeWidth={2} />
                  </Link>
                  <button
                    type="button"
                    onClick={() => void unmarkEvent(markedEvent.id, storyPostId)}
                    title="Markierung entfernen"
                    aria-label="Markierung entfernen"
                    className={`rounded px-1 py-0.5 text-[11px] text-muted transition hover:bg-surface-2 hover:text-red-500 ${REVEAL}`}
                  >
                    ✕
                  </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setMarkOpen((v) => !v)}
                    title="Als Ereignis markieren"
                    aria-label="Als Ereignis markieren"
                    aria-pressed={markOpen}
                    className={`rounded p-1 text-muted transition hover:bg-surface-2 hover:text-accent ${markOpen ? "" : REVEAL}`}
                  >
                    <Flag className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                ))}
              {canFork && (
                <button
                  type="button"
                  onClick={() => forkHere(entry.id, entry.characters?.name?.split(" ")[0] || "diesem Charakter")}
                  title="Hier abzweigen"
                  aria-label="Hier abzweigen"
                  className={`rounded p-1 text-muted transition hover:bg-surface-2 hover:text-fg ${REVEAL}`}
                >
                  <GitBranch className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
              {canInsertChapter && calendar && (
                <button
                  type="button"
                  onClick={() => setInsertingChapter((v) => !v)}
                  title="Kapitel beginnt hier"
                  aria-label="Kapitel beginnt hier"
                  aria-pressed={insertingChapter}
                  // Mit Maus geht das über die Linie zwischen zwei Nachrichten; nur am Handy braucht es den Knopf
                  className={`rounded p-1 transition hover:bg-surface-2 [@media(hover:hover)]:hidden ${insertingChapter ? "text-accent" : `text-muted hover:text-fg ${REVEAL}`}`}
                >
                  <BookMarked className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
              {(canSetSessionStart || isSessionStart) && (
                <button
                  type="button"
                  onClick={() =>
                    void setSessionStart(storyPostId, isSessionStart ? null : entry.id).then((err) => {
                      if (err) void alertDialog(err);
                      else router.refresh();
                    })
                  }
                  title={isSessionStart ? "Session-Anfang entfernen" : "Session beginnt hier"}
                  aria-label={isSessionStart ? "Session-Anfang entfernen" : "Session beginnt hier"}
                  aria-pressed={isSessionStart}
                  className={`rounded p-1 transition hover:bg-surface-2 ${isSessionStart ? "text-accent" : `text-muted hover:text-fg ${REVEAL}`}`}
                >
                  <Play className={`h-3.5 w-3.5 ${isSessionStart ? "fill-current" : ""}`} strokeWidth={2} />
                </button>
              )}
              {canManage && !isRoll && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !spoiler;
                    setSpoiler(next);
                    void setEntrySpoiler(entry.id, storyPostId, next).then((err) => {
                      if (err) {
                        setSpoiler(!next);
                        void alertDialog(err);
                      }
                    });
                  }}
                  title={spoiler ? "Spoiler-Marke entfernen" : "Als Spoiler markieren"}
                  aria-label={spoiler ? "Spoiler-Marke entfernen" : "Als Spoiler markieren"}
                  aria-pressed={spoiler}
                  className={`rounded p-1 transition hover:bg-surface-2 ${spoiler ? "text-accent" : `text-muted hover:text-fg ${REVEAL}`}`}
                >
                  <ShieldAlert className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
              {canManage && !isRoll && (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  title="Bearbeiten"
                  className={`rounded p-1 text-muted transition hover:bg-surface-2 hover:text-fg ${REVEAL}`}
                >
                  <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
              {canManage && (
                <button
                  type="button"
                  onClick={handleDelete}
                  title="Löschen"
                  className={`rounded p-1 text-muted transition hover:bg-surface-2 hover:text-red-500 ${REVEAL}`}
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
            </div>
          )}
        </div>

        {markOpen && !markedEvent && calendar && (
          <MarkEventForm
            entryId={entry.id}
            excerpt={plainWithNames(entry.content, entry.characters?.name ?? "").slice(0, 280)}
            calendar={calendar}
            eventType={eventType}
            defaultDate={sceneDate}
            onDone={() => setMarkOpen(false)}
          />
        )}

        {editing ? (
          <form action={formAction} className="flex flex-col gap-2">
            {editSegments && ownCharacters.length > 0 ? (
              <BundleBuilder
                ownCharacters={ownCharacters}
                recentCharacterIds={recentCharacterIds}
                mentionCharacters={mentionCharacters}
                initial={draftSegments ?? editSegments.map((sg) => (sg.id === NARRATOR_SEGMENT_ID ? { characterId: ownCharacters[0].id, html: sg.html, narrator: true } : { characterId: builderId(sg.id), html: sg.html }))}
                showToolbar={showToolbar}
                onChange={(segs) => {
                  const same =
                    segs.length === editSegments.length &&
                    segs.every((sg, i) => sg.html === editSegments[i].html && (sg.narrator ? editSegments[i].id === NARRATOR_SEGMENT_ID && !(sg.npc && sg.npcName) : sg.characterId === builderId(editSegments[i].id)));
                  editDraft.update({ content: "", segments: same ? "" : JSON.stringify(segs) });
                }}
              />
            ) : (
              <RichTextEditor
                name="content"
                initialContent={draftContent ?? entry.content}
                onChange={(html) => editDraft.update({ content: html === entry.content ? "" : html, segments: "" })}
                mentionCharacters={mentionCharacters}
                minHeight={80}
                showToolbar={showToolbar}
                allowFontSelection
              />
            )}
            <BranchSelect current={entry.branch_id} />
            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={pending}
                className="rounded-md bg-accent-strong px-3 py-1 text-xs font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50"
              >
                {pending ? "Speichere..." : "Speichern"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  editDraft.clear();
                  setDraftContent(null);
                  setDraftSegments(null);
                }}
                className="rounded-md px-3 py-1 text-xs text-muted hover:text-fg"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={() => setShowToolbar((v) => !v)}
                title={showToolbar ? "Formatierung ausblenden" : "Formatierung anzeigen"}
                className={`ml-auto flex h-7 w-7 items-center justify-center rounded-full transition ${
                  showToolbar ? "bg-surface-2 text-accent" : "text-muted hover:bg-surface-2 hover:text-fg"
                }`}
              >
                <Type className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            </div>
          </form>
        ) : isRoll ? (
          <div className="flex items-start gap-2 text-sm">
            {entry.combat_kind === "attack" ? (
              <Swords className="mt-0.5 h-4 w-4 shrink-0 text-muted" strokeWidth={2} aria-label="Angriff" data-tip="Angriff" />
            ) : entry.combat_kind === "defense" ? (
              <Shield className="mt-0.5 h-4 w-4 shrink-0 text-muted" strokeWidth={2} aria-label="Abwehr" data-tip="Abwehr" />
            ) : (
              <Dices className="mt-0.5 h-4 w-4 shrink-0 text-muted" strokeWidth={2} aria-label="Wurf" data-tip="Wurf" />
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-fg-soft">
                  {isDuel && entry.combat_kind === "defense" ? (
                    <>setzt einen <span className="font-medium text-fg">Glückspunkt</span> ein, es zählt der niedrigere Angriffswurf</>
                  ) : (
                    <>
                      würfelt{entry.roll_secret ? " geheim" : ""} auf <span className="font-medium text-fg">„{entry.roll_label}“</span>
                      {entry.roll_stat_name && entry.roll_stat_name !== entry.roll_label && <span className="text-muted"> ({entry.roll_stat_name})</span>}
                    </>
                  )}
                  {entry.roll_target_character?.name && (
                    <>
                      {" "}
                      {isCradleLabel(entry.roll_label) ? "für" : isDuel && entry.combat_kind === "defense" ? "von" : "gegen"} <span className="font-medium text-fg">{entry.roll_target_character.name}</span>
                    </>
                  )}
                  {entry.roll_kind === "yesno" ? null : isDuel ? (
                    <>
                      :{" "}
                      <span className="whitespace-nowrap tabular-nums">
                        {entry.roll_value != null && (
                          <>
                            <span className="text-muted">
                              {entry.roll_result} + {entry.roll_value + (entry.roll_bonus ?? 0)} ={" "}
                            </span>
                            <span className="font-medium text-fg">{(entry.roll_result ?? 0) + entry.roll_value + (entry.roll_bonus ?? 0)}</span>
                          </>
                        )}
                        {entry.roll_value == null && <span className="font-medium text-fg">{entry.roll_result}</span>} <span className="text-muted">(W100)</span>
                      </span>
                    </>
                  ) : (
                    <>
                      :{" "}
                      <span className="whitespace-nowrap">
                        <span className="font-medium tabular-nums text-fg">
                          {entry.roll_result}
                          {entry.roll_value != null && <>/{effectiveRollValue(entry.roll_value, entry.roll_bonus ?? 0, entry.roll_die ?? 20)}</>}
                        </span>
                        {entry.roll_value != null && entry.roll_bonus ? (
                          <span className="text-muted">
                            {" "}
                            ({entry.roll_value}
                            {entry.roll_bonus > 0 ? "+" : ""}
                            {entry.roll_bonus})
                          </span>
                        ) : null}{" "}
                        <span className="text-muted">(W{entry.roll_die})</span>
                      </span>
                    </>
                  )}
                </span>
                {entry.roll_kind === "yesno" && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      isCradleLabel(entry.roll_label) ? "bg-accent/15 text-fg" : entry.roll_success ? "bg-green-500/15 text-green-700 dark:text-green-400" : "bg-red-500/15 text-red-700 dark:text-red-400"
                    }`}
                  >
                    {yesNoAnswer(entry.roll_label, entry.roll_success)}
                  </span>
                )}
                {entry.roll_secret && <EyeOff className="h-3.5 w-3.5 shrink-0 text-muted" strokeWidth={2} aria-label="Geheim" />}
                {entry.roll_kind !== "yesno" && !isDuel && entry.roll_value != null && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      entry.roll_success ? "bg-green-500/15 text-green-700 dark:text-green-400" : "bg-red-500/15 text-red-700 dark:text-red-400"
                    }`}
                  >
                    {entry.roll_success ? "Erfolg" : "Misserfolg"}
                  </span>
                )}
                {entry.roll_luck_remaining != null && (
                  <span
                    className="inline-flex items-center gap-0.5"
                    title={`${entry.roll_luck_remaining} Glückspunkt${entry.roll_luck_remaining === 1 ? "" : "e"} übrig`}
                  >
                    {Array.from({ length: entry.roll_luck_remaining }, (_, i) => (
                      <Clover key={i} className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={2} />
                    ))}
                    {entry.roll_luck_remaining === 0 && <span className="text-xs text-muted">0 Glück</span>}
                  </span>
                )}
              </div>
              {rollParts.conditions && <p className="text-xs leading-relaxed text-muted">{rollParts.conditions}</p>}
              {rollParts.outcome && (
                <p className="text-xs font-medium leading-relaxed text-fg">
                  <CombatOutcome text={rollParts.outcome} />
                </p>
              )}
              {entry.combat_kind === "attack" && <CombatBar entryId={entry.id} />}
            </div>
          </div>
        ) : (
          // Bereits serverseitig sanitisiert (siehe createStoryEntry/updateStoryEntry) -
          // Einträge kommen nie ungeprüft vom Client in die Datenbank.
          <SpoilerGate spoiler={spoiler}>
            {first ? (
              <EmojiHtml className="post-content text-[15.5px] leading-[1.75] text-fg" html={first.html} />
            ) : (
              <EmojiHtml className="post-content text-[15.5px] leading-[1.75] text-fg" html={displayHtml ?? entry.content} />
            )}
          </SpoilerGate>
        )}
      </div>
    </div>
    {bundled?.slice(1).map((seg, i, rest) => {
      const isLast = i === rest.length - 1;
      const c = mentionCharacters.find((x) => x.id === seg.id);
      const mask = maskFor(seg.id);
      const name = mask?.label ?? c?.name ?? seg.name;
      const narration = seg.id === NARRATOR_SEGMENT_ID;
      return (
        <div key={i} className="flex gap-3">
          <div className="flex shrink-0 flex-col items-center">
            {narration ? (
              <NarratorAvatar size={32} />
            ) : mask ? (
              <MaskAvatar color={mask.color} />
            ) : (
              <Link href={`/characters/${seg.id}/chabo`} aria-label={`ChaBo von ${name}`} className="h-fit shrink-0">
                <CharacterAvatar name={name} avatarUrl={c?.avatar_url} size={32} />
              </Link>
            )}
            {!isLast && <span className="mt-1 w-px flex-1 bg-line" />}
          </div>
          <div className={`min-w-0 flex-1 border border-t-0 border-line bg-surface px-4 py-2 ${isLast ? "rounded-b-lg" : ""}`}>
            <div className="mb-1 flex min-w-0 flex-wrap items-baseline gap-x-2">
              {narration ? (
                <p className="shrink-0 whitespace-nowrap text-sm font-medium text-fg">{NARRATOR_NAME}</p>
              ) : mask ? (
                <p className="shrink-0 whitespace-nowrap text-sm font-semibold" style={{ color: mask.color }}>
                  {name}
                </p>
              ) : (
                <Link href={`/characters/${seg.id}/chabo`} className="shrink-0 whitespace-nowrap text-sm font-medium text-fg transition hover:text-accent">
                  {name}
                </Link>
              )}
              <p className="shrink-0 whitespace-nowrap text-xs text-muted">{formatDateTime(entry.created_at)}</p>
            </div>
            <SpoilerGate spoiler={spoiler}>
              <EmojiHtml className="post-content text-[15.5px] leading-[1.75] text-fg" html={seg.html} />
            </SpoilerGate>
          </div>
        </div>
      );
    })}
    </div>
  );
}
