"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { createStoryEntry } from "../actions";
import { Layers } from "lucide-react";
import { RichTextEditor } from "@/components/rich-text-editor";
import { hasContent } from "@/lib/has-content";
import { BundleBuilder, type BundleSegment } from "./bundle-builder";
import { suggestBundleCharacter } from "@/lib/bundle-suggest";
import { mergeSceneDrafts, recoverUnsentScene, sceneUnsentKey, sceneUnsentValue } from "@/lib/scene-draft";
import { holdUnsent, releaseUnsent } from "@/lib/unsent";
import { sendFailedMessage, withRetry } from "@/lib/send-error";
import { UnsentNote } from "@/components/unsent-note";
import { useDraft } from "@/lib/use-draft";
import { ACTION_FAILED_EVENT } from "@/components/update-notice";
import type { Character } from "@/lib/types";
import { SearchSelect } from "@/components/search-select";
import { BranchField, BranchPicker } from "./scene-branches";
import { AvatarUpload } from "@/components/avatar-upload";
import { DEFAULT_AVATAR_URL } from "@/lib/default-avatar";

export function StoryEntryForm({
  storyPostId,
  worldId,
  characterName,
  characters,
  participantIds,
  foreignMasks = [],
  narrator,
  showToolbar,
  writerId,
  ownCharacters = [],
  recentCharacterIds = [],
  onTyping,
  actions,
}: {
  storyPostId: string;
  worldId: string;
  characterName: string;
  characters: Character[];
  participantIds: string[];
  // Verborgene Profile anderer in dieser Szene (nur für „Danach dran“)
  foreignMasks?: Character[];
  narrator: boolean;
  showToolbar: boolean;
  writerId: string;
  // Eigene Charaktere in dieser Welt, für „Bündeln“ (mehrere Abschnitte in einer Nachricht)
  ownCharacters?: Character[];
  // Zuletzt benutzte eigene Charaktere (neueste zuerst) für den Vorschlag beim Bündeln
  recentCharacterIds?: string[];
  // Meldet anderen, die die Szene offen haben, dass hier gerade geschrieben wird.
  onTyping?: () => void;
  // Zusätzliche Knöpfe rechts neben dem Absenden
  actions?: React.ReactNode;
}) {
  const selectable = characters.filter((c) => c.id !== writerId);
  const involved = selectable.filter((c) => participantIds.includes(c.id));
  const others = selectable.filter((c) => !participantIds.includes(c.id));
  // Schlägt der Aufruf selbst fehl (Netz weg, Seite nach einem Update veraltet), bleibt der Text erhalten und eine Meldung erscheint,
  // statt dass die Nachricht stillschweigend verschwindet.
  // Jeder Fehlschlag zählt hoch und bringt den Text zurück. Das darf nicht am Wechsel von „sendet“ zu „fertig“ hängen: Ohne Netz scheitert der
  // Aufruf sofort, React zeichnet den Zwischenzustand dann gar nicht erst und der Text wäre verloren.
  const [failures, setFailures] = useState(0);
  const failedNow = useRef(false);
  // Kennung des im Browser vorgemerkten Texts, bis der Server geantwortet hat
  const unsentId = useRef("");
  const action = async (prev: string | null, formData: FormData) => {
    let result: string | null;
    let threw = false;
    try {
      // Feste Kennung je Absenden, damit die Wiederholung bei einer Netzstörung den Beitrag nicht doppelt anlegt
      formData.set("client_id", crypto.randomUUID());
      result = await withRetry(() => createStoryEntry(storyPostId, worldId, prev, formData));
    } catch {
      threw = true;
      window.dispatchEvent(new Event(ACTION_FAILED_EVENT));
      result = sendFailedMessage();
    }
    failedNow.current = Boolean(result);
    // Der Server hat geantwortet (ob mit Erfolg oder Fehlermeldung): Das Vormerken im Browser ist erledigt. Das hängt hier und nicht an einem
    // Effekt, damit es auch gilt, wenn das Formular nach dem Senden neu aufgebaut wird (Szene lädt neu, App war kurz im Hintergrund).
    if (!threw) {
      try {
        releaseUnsent(localStorage, sceneUnsentKey(storyPostId), unsentId.current);
      } catch {
        /* egal */
      }
    }
    if (result) setFailures((n) => n + 1);
    return result;
  };
  const [error, formAction, pending] = useActionState(action, null);
  const [resetKey, setResetKey] = useState(0);
  // Inhalt, mit dem der Editor nach einem Zurücksetzen startet (leer; bei einem Fehler der gesendete Text).
  const [restoreText, setRestoreText] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const latestHtml = useRef("");
  const sentHtml = useRef("");
  const wasPending = useRef(false);
  const [bundling, setBundling] = useState(false);
  // Erzähler-Modus: auf Wunsch („Als NPC speichern“) mit Name und Bild, dann wird der Beitrag als (neuer oder eigener, gleichnamiger) NPC gespeichert
  const npc = useDraft(`draft:npc:${storyPostId}`, { name: "", avatar: "", on: "" });
  const npcOn = npc.draft.on === "1";
  // Nur wenn „Als NPC speichern“ an ist, zählt der Name; sonst bleibt es reine Erzählung
  const npcName = npcOn ? npc.draft.name : "";
  const npcAvatar = npc.draft.avatar;
  const [npcKey, setNpcKey] = useState(0);
  const [bundleKey, setBundleKey] = useState(0);
  // Text, der beim Einschalten von „Bündeln“ schon im Schreibfeld stand: wandert in den ersten Abschnitt
  // Aktueller Stand der Abschnitte (für Zurückschalten und für den Fall, dass das Senden fehlschlägt)
  const bundleSegs = useRef<BundleSegment[]>([]);
  const sentSegs = useRef<BundleSegment[]>([]);
  const [bundleRestore, setBundleRestore] = useState<BundleSegment[] | null>(null);
  const [carryOver, setCarryOver] = useState("");
  // Muss vor den Entwürfen stehen: Effekte laufen in dieser Reihenfolge, so liest useDraft schon den zusammengeführten Stand
  const [recoveredUnsent, setRecoveredUnsent] = useState(false);
  useEffect(() => {
    try {
      mergeSceneDrafts(localStorage, storyPostId);
      // Nie bestätigte Nachricht (Seite beim Senden neu geladen, Server hing): kommt vor den Entwurf zurück
      // eslint-disable-next-line react-hooks/set-state-in-effect -- einmaliger Hinweis nach dem Laden
      if (recoverUnsentScene(localStorage, storyPostId)) setRecoveredUnsent(true);
    } catch {
      /* egal */
    }
  }, [storyPostId]);
  // Kennung der gerade gesendeten Nachricht, bis der Server geantwortet hat
  // Das Leeren des Schreibfelds kurz nach dem Absenden; scheitert das Senden schneller, wird es abgebrochen
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Ein Schreibfeld je Szene: Der Text bleibt stehen, wenn man den Charakter wechselt oder als Erzähler:in schreibt
  const { draft, restored, update, clear } = useDraft(`draft:entry:${storyPostId}`, { content: "" });
  // Gebündelte Abschnitte werden wie das einfache Schreibfeld als Entwurf im Browser gesichert (je Szene) und nach dem Neuladen wiederhergestellt
  const bundleDraft = useDraft(`draft:bundle:${storyPostId}`, { segments: "" });
  const bundleRestored = useRef(false);
  useEffect(() => {
    if (!bundleDraft.restored || bundleRestored.current) return;
    bundleRestored.current = true;
    if (ownCharacters.length === 0 || !bundleDraft.draft.segments) return;
    try {
      const parsed = JSON.parse(bundleDraft.draft.segments) as { characterId?: unknown; html?: unknown; narrator?: unknown; npc?: unknown; npcName?: unknown; npcAvatarUrl?: unknown }[];
      const known = new Set(ownCharacters.map((c) => c.id));
      const segs: BundleSegment[] = (Array.isArray(parsed) ? parsed : [])
        .filter((sg) => typeof sg?.html === "string")
        .map((sg) => ({
          characterId: typeof sg.characterId === "string" && known.has(sg.characterId) ? sg.characterId : writerId,
          html: sg.html as string,
          ...(sg.narrator ? { narrator: true, npc: sg.npc === true, npcName: typeof sg.npcName === "string" ? sg.npcName : "", npcAvatarUrl: typeof sg.npcAvatarUrl === "string" ? sg.npcAvatarUrl : "" } : {}),
        }));
      if (!segs.some((sg) => sg.html.replace(/<[^>]*>/g, "").trim())) return;
      bundleSegs.current = segs;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- gesicherten Entwurf einmalig nach dem Laden einsetzen
      setBundleRestore(segs);
      setBundling(true);
      setBundleKey((k) => k + 1);
    } catch {
      /* kaputter Entwurf: ignorieren */
    }
  }, [bundleDraft.restored, bundleDraft.draft.segments, ownCharacters, writerId]);
  const saveBundleDraft = bundleDraft.update;
  function stashBundle(segs: BundleSegment[]) {
    bundleSegs.current = segs;
    const hasText = segs.some((sg) => sg.html.replace(/<[^>]*>/g, "").trim());
    saveBundleDraft({ segments: hasText ? JSON.stringify(segs) : "" });
  }

  // Startabschnitte beim Einschalten: im Erzähler-Modus Erzählung/Rolle, sonst der gewählte und ein weiterer Charakter
  // (bei nur einem Charakter ist der zweite Abschnitt eine Erzählung)
  function startSegments(carried: string): BundleSegment[] {
    if (narrator) {
      return [
        { characterId: writerId, html: carried, narrator: true, npc: npcOn, npcName: npc.draft.name, npcAvatarUrl: npcAvatar },
        { characterId: writerId, html: "", narrator: true },
      ];
    }
    const second = suggestBundleCharacter(ownCharacters, [writerId], recentCharacterIds);
    return [
      { characterId: writerId, html: carried },
      second && second !== writerId ? { characterId: second, html: "" } : { characterId: writerId, html: "", narrator: true },
    ];
  }

  // Wie im Chat: Nach dem Senden bleibt das Schreibfeld an derselben Stelle auf dem Bildschirm (die neue Nachricht schiebt sich darüber),
  // die Seite springt nicht nach oben, und man kann gleich weiterschreiben. Sobald man selbst scrollt, hört das auf.
  const stopKeeping = useRef<(() => void) | null>(null);
  function keepInPlace() {
    const form = formRef.current;
    if (!form) return;
    const startTop = form.getBoundingClientRect().top;
    if (startTop < 0 || startTop > window.innerHeight) return;
    stopKeeping.current?.();
    const started = performance.now();
    let raf = 0;
    // Die Höhe der Seite ändert sich, wenn die neue Nachricht erscheint: gleich vor dem Zeichnen nachziehen, damit nichts flackert.
    const observer = new ResizeObserver(() => correct());
    const stop = () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
      stopKeeping.current = null;
    };
    stopKeeping.current = stop;
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchmove", stop, { passive: true });
    function correct() {
      const el = formRef.current;
      if (!el) return;
      const diff = el.getBoundingClientRect().top - startTop;
      if (Math.abs(diff) > 1) window.scrollBy(0, diff);
    }
    observer.observe(document.body);
    const tick = () => {
      if (!formRef.current || performance.now() - started > 4000) return stop();
      correct();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  useEffect(() => () => stopKeeping.current?.(), []);

  // Sicherheitsnetz: Springt die Seite nach dem Senden trotzdem weg (z. B. wenn die Szene neu aufgebaut wird und das Formular neu entsteht),
  // holt dieser Schritt das Schreibfeld wieder ins Bild und setzt den Cursor hinein. Wer währenddessen selbst scrollt, wird nicht gestört.
  const sentKey = `wortwinkel:sent:${storyPostId}`;
  const ensureVisible = useCallback(() => {
    let userScrolled = false;
    const stop = () => {
      userScrolled = true;
    };
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchmove", stop, { passive: true });
    const timers = [0, 250, 700, 1400].map((ms) =>
      window.setTimeout(() => {
        if (userScrolled) return;
        const form = formRef.current;
        if (!form) return;
        form.scrollIntoView({ block: "nearest", behavior: "instant" as ScrollBehavior });
        if (ms >= 250) form.querySelector<HTMLElement>(".ProseMirror")?.focus({ preventScroll: true });
      }, ms),
    );
    window.setTimeout(() => {
      timers.forEach((t) => window.clearTimeout(t));
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
    }, 1600);
  }, []);
  useEffect(() => {
    try {
      const at = Number(sessionStorage.getItem(sentKey));
      if (at && Date.now() - at < 10_000) {
        sessionStorage.removeItem(sentKey);
        ensureVisible();
      }
    } catch {
      /* egal */
    }
  }, [sentKey, ensureVisible]);

  // Senden fehlgeschlagen (Server meldet einen Fehler oder ist nicht erreichbar): Der Text kommt ins Schreibfeld zurück
  useEffect(() => {
    if (failures === 0) return;
    if (clearTimer.current) {
      clearTimeout(clearTimer.current);
      clearTimer.current = null;
    }
    try {
      releaseUnsent(localStorage, sceneUnsentKey(storyPostId), unsentId.current);
    } catch {
      /* egal */
    }
    unsentId.current = "";
    setRestoreText(sentHtml.current);
    latestHtml.current = sentHtml.current;
    update({ content: sentHtml.current });
    npc.update({});
    setResetKey((k) => k + 1);
    if (sentSegs.current.length > 0) {
      setBundleRestore(sentSegs.current);
      setBundleKey((k) => k + 1);
      stashBundle(sentSegs.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failures]);

  // Nach dem Zurücksetzen steht der Cursor sofort wieder im Schreibfeld
  useEffect(() => {
    if (resetKey === 0) return;
    let tries = 0;
    let raf = 0;
    const focus = () => {
      const editor = formRef.current?.querySelector<HTMLElement>(".ProseMirror");
      if (editor) editor.focus({ preventScroll: true });
      else if (++tries < 30) raf = requestAnimationFrame(focus);
    };
    raf = requestAnimationFrame(focus);
    return () => cancelAnimationFrame(raf);
  }, [resetKey]);

  // Sofort beim Absenden leeren; schlägt das Senden fehl, kommt der Text zurück.
  function handleSubmit() {
    keepInPlace();
    try {
      sessionStorage.setItem(sentKey, String(Date.now()));
    } catch {
      /* egal */
    }
    // Der Text kommt aus dem Formular selbst: latestHtml kennt ihn nicht, solange nach dem Neuladen oder nach einem Fehler noch nichts getippt wurde
    // (sonst ginge der Text beim zweiten fehlgeschlagenen Senden verloren)
    let submitted = "";
    try {
      const value = formRef.current ? new FormData(formRef.current).get("content") : null;
      if (typeof value === "string") submitted = value;
    } catch {
      /* egal */
    }
    sentHtml.current = submitted || latestHtml.current;
    // Erst nach dem Absenden leeren: Das Formular hat seine Daten dann schon eingesammelt.
    // Der gespeicherte Entwurf wird sofort gelöscht: Sonst käme der gesendete Text nach einem Neuladen oder Neuaufbau der Seite zurück.
    // Schlägt das Senden fehl, holt der Fehlerfall den Text aus dem Speicher zurück.
    const wasBundling = bundling;
    sentSegs.current = bundleSegs.current;
    // Bis der Server geantwortet hat, bleibt der Text im Browser vorgemerkt (Neuladen, Server hängt)
    try {
      unsentId.current = holdUnsent(localStorage, sceneUnsentKey(storyPostId), sceneUnsentValue(sentHtml.current, sentSegs.current));
    } catch {
      unsentId.current = "";
    }
    clearTimer.current = setTimeout(() => {
      clearTimer.current = null;
      if (wasBundling) {
        // Wie beim einzelnen Schreibfeld: sofort leeren, bei einem Fehler kommt der Text zurück
        bundleSegs.current = [];
        setCarryOver("");
        setBundleRestore(null);
        setBundleKey((k) => k + 1);
      }
      clear();
      bundleDraft.clear();
      npc.clear();
      update({ content: "" });
      latestHtml.current = "";
      setRestoreText("");
      setResetKey((k) => k + 1);
    }, 30);
  }

  useEffect(() => {
    // Der Server hat geantwortet: bei Erfolg ist die Nachricht da, bei einem Fehler kommt der Text gleich ins Schreibfeld zurück
    if (wasPending.current && !pending) {
      try {
        releaseUnsent(localStorage, sceneUnsentKey(storyPostId), unsentId.current);
      } catch {
        /* egal */
      }
      unsentId.current = "";
    }
    if (wasPending.current && !pending && !failedNow.current) {
      sentSegs.current = [];
      setBundleRestore(null);
      // Rolle gespeichert: das nächste Erzähl-Stück startet wieder ohne Namen
      npc.clear();
      npc.update({ name: "", avatar: "", on: "" });
      setNpcKey((k) => k + 1);
      // Gesendet: Schreibfeld im Bild halten (das Sicherheitsnetz oben)
      try {
        sessionStorage.removeItem(sentKey);
      } catch {
        /* egal */
      }
      ensureVisible();
    }
    wasPending.current = pending;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, error]);

  return (
    <form ref={formRef} action={formAction} onSubmit={handleSubmit} className="flex flex-col gap-2">
      <input type="hidden" name="character_id" value={writerId} />
      <BranchField />
      {narrator && <input type="hidden" name="narrator" value="on" />}
      {narrator && !bundling && (
        <div className="flex flex-col gap-2 rounded-lg bg-surface-2 px-3 py-2">
          <label className="inline-flex w-fit cursor-pointer items-center gap-2 text-sm text-fg-soft">
            <input type="checkbox" checked={npcOn} onChange={(e) => npc.update({ on: e.target.checked ? "1" : "" })} className="h-4 w-4 accent-[var(--accent)]" />
            Als NPC speichern
          </label>
          {npcOn ? (
            <div className="flex items-center gap-3">
              <AvatarUpload key={`${npcKey}-${npc.restored}`} name="npc_avatar_url" displayName={npc.draft.name || "?"} initialUrl={npcAvatar || DEFAULT_AVATAR_URL} placeholderUrl={DEFAULT_AVATAR_URL} onChange={(url) => npc.update({ avatar: url })} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <input
                  type="text"
                  name="npc_name"
                  value={npc.draft.name}
                  onChange={(e) => npc.update({ name: e.target.value })}
                  maxLength={60}
                  placeholder="Name der Rolle, z. B. Wirt Harald"
                  aria-label="Name oder Bezeichnung der Rolle"
                  className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-fg outline-none focus:border-accent"
                />
                <p className="text-xs text-muted">{npcName.trim() ? "Wird als NPC gespeichert und ist danach unter deinen Charakteren wählbar." : "Ohne Namen schreibst du als Erzähler:in."}</p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted">Aus: Du schreibst als Erzähler:in, ohne dass ein NPC angelegt wird.</p>
          )}
        </div>
      )}
      {ownCharacters.length > 0 && (
        <button
          type="button"
          onClick={() => {
            if (!bundling) {
              const carried = latestHtml.current || (resetKey > 0 ? restoreText : draft.content);
              setCarryOver(carried);
              setBundleRestore(null);
              bundleSegs.current = startSegments(carried);
            } else {
              // Zurück zum normalen Schreibfeld: die Texte der Abschnitte wandern zusammen hinein
              const merged = bundleSegs.current.map((sg) => sg.html).filter((h) => h.replace(/<[^>]*>/g, "").trim()).join("");
              latestHtml.current = merged;
              setRestoreText(merged);
              update({ content: merged });
              bundleDraft.clear();
              setResetKey((k) => k + 1);
            }
            setBundling((v) => !v);
          }}
          aria-pressed={bundling}
          className={`inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1 text-sm transition ${
            bundling ? "bg-accent-strong text-on-accent-strong" : "bg-surface-2 text-fg-soft hover:text-fg"
          }`}
        >
          <Layers className="h-3.5 w-3.5" strokeWidth={2} />
          Bündeln
        </button>
      )}
      {bundling && ownCharacters.length > 0 ? (
        <BundleBuilder
          key={bundleKey}
          ownCharacters={ownCharacters}
          recentCharacterIds={recentCharacterIds}
          mentionCharacters={characters}
          maskStoryId={storyPostId}
          narratorDefault={narrator}
          initial={bundleRestore ?? startSegments(carryOver)}
          showToolbar={showToolbar}
          onTyping={onTyping}
          onChange={stashBundle}
        />
      ) : (
      restored && (
      <RichTextEditor
        key={resetKey}
        name="content"
        // Nach dem Absenden startet der Editor leer; der (noch nicht aktualisierte) Entwurf darf nicht zurückkehren.
        initialContent={resetKey > 0 ? restoreText : draft.content}
        onChange={(html) => {
          latestHtml.current = html;
          update({ content: html });
          if (hasContent(html)) onTyping?.();
        }}
        mentionCharacters={characters}
        onSubmitKey={() => formRef.current?.requestSubmit()}
        minHeight={100}
        showToolbar={showToolbar}
        allowFontSelection
        placeholder={
          narrator
            ? "Erzähle, was geschieht – als Erzähler:in, ohne Charakter..."
            : `Schreib die Geschichte weiter als ${characterName}... (@ um Charaktere zu markieren)`
        }
      />
      ))}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <UnsentNote show={recoveredUnsent} />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-accent-strong px-4 py-1.5 text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50"
        >
          {pending ? "Sende..." : bundling ? "Gebündelt senden" : !narrator ? "Weiterschreiben" : npcName.trim() ? `Als ${npcName.trim()} senden` : "Als Erzähler:in senden"}
        </button>
        {selectable.length + foreignMasks.length > 0 && (
          <label className="flex items-center gap-1.5 text-xs text-muted">
            Danach dran:
            <SearchSelect
              name="next_character_id"
              ariaLabel="Danach dran"
              placeholder="Charakter suchen …"
              emptyOption="automatisch (zuletzt Schreibende:r)"
              className="rounded-md border border-line bg-surface px-2 py-1 text-xs text-fg-soft outline-none focus:border-accent"
              options={[
                ...involved.map((c) => ({ value: c.id, label: c.name, group: others.length > 0 ? "In der Szene" : undefined })),
                ...foreignMasks.map((c) => ({ value: c.id, label: c.name, group: "Verborgen" })),
                ...others.map((c) => ({ value: c.id, label: c.name, group: "Weitere" })),
                { value: "__none__", label: "niemand bestimmtes" },
              ]}
            />
          </label>
        )}
        {/* Beim Bündeln wird je Abschnitt verborgen */}
        {!bundling && actions}
        <BranchPicker />
      </div>
    </form>
  );
}
