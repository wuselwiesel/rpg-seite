"use client";

import { useRef, useState } from "react";
import { Feather, Plus, X } from "lucide-react";
import { WriterSelect } from "@/components/writer-select";
import { RichTextEditor } from "@/components/rich-text-editor";
import { hasContent } from "@/lib/has-content";
import type { Character } from "@/lib/types";
import { suggestBundleCharacter } from "@/lib/bundle-suggest";
import { useSceneMasks } from "./scene-masks";
import { AvatarUpload } from "@/components/avatar-upload";
import { DEFAULT_AVATAR_URL } from "@/lib/default-avatar";
import { NarratorAvatar } from "@/components/narrator-avatar";
import { MaskControl } from "./mask-control";

// narrator: Abschnitt „als Erzähler:in“; ist npc eingeschaltet und gibt es einen Namen, ist es eine Rolle (wird als NPC gespeichert), sonst reine Erzählung.
// characterId bleibt dabei erhalten, damit Zurückschalten wieder beim selben Charakter landet.
export type BundleSegment = { characterId: string; html: string; narrator?: boolean; npc?: boolean; npcName?: string; npcAvatarUrl?: string };
type Row = BundleSegment & { key: number };

// Wie die Aktions-Symbole in den Nachrichten: mit Maus erst beim Darüberfahren, am Handy erst nach Antippen der Zeile
const REVEAL =
  "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/seg:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100 [@media(hover:none)]:pointer-events-none [@media(hover:none)]:opacity-0 [@media(hover:none)]:group-data-[tapped]/seg:pointer-events-auto [@media(hover:none)]:group-data-[tapped]/seg:opacity-100";

// „Bündeln“: mehrere Abschnitte in EINER Nachricht, beliebig gemischt: eigene Charaktere (auch verborgene), Rollen und Erzählung.
// Abgeschickt wird eine einzige Nachricht, die wie mehrere Nachrichten (mit Bild und Namen) aussieht.
export function BundleBuilder({
  ownCharacters,
  mentionCharacters,
  recentCharacterIds = [],
  initial,
  showToolbar,
  onTyping,
  onChange,
  maskStoryId,
  narratorDefault = false,
}: {
  ownCharacters: Character[];
  mentionCharacters: Character[];
  // Zuletzt benutzte eigene Charaktere (neueste zuerst): daraus kommt der Vorschlag für den nächsten Abschnitt
  recentCharacterIds?: string[];
  initial: BundleSegment[];
  showToolbar: boolean;
  onTyping?: () => void;
  onChange?: (segments: BundleSegment[]) => void;
  // Beim Neuschreiben: Szene, in der sich der Charakter eines Abschnitts verbergen lässt
  maskStoryId?: string;
  // Neue Abschnitte beginnen „als Erzähler:in“ (Erzähler-Modus der Szene)
  narratorDefault?: boolean;
}) {
  const { own: ownMasks } = useSceneMasks();
  const counter = useRef(initial.length);
  const [rows, setRows] = useState<Row[]>(() => initial.map((s, i) => ({ ...s, key: i })));
  // Aktueller Stand für schnelle Eingaben nacheinander (state-Updates kämen sonst veraltet an)
  const rowsRef = useRef<Row[]>(rows);
  const [tapped, setTapped] = useState<number | null>(null);

  function commit(next: Row[]) {
    rowsRef.current = next;
    setRows(next);
    onChange?.(next.map(({ characterId, html, narrator, npc, npcName, npcAvatarUrl }) => ({ characterId, html, ...(narrator ? { narrator, npc, npcName, npcAvatarUrl } : {}) })));
  }

  const patch = (key: number, change: Partial<BundleSegment>) => commit(rowsRef.current.map((r) => (r.key === key ? { ...r, ...change } : r)));

  function addRow() {
    // Als Nächstes einen der zuletzt benutzten Charaktere vorschlagen (einen, der noch nicht in der Nachricht steht)
    const current = rowsRef.current;
    const next = suggestBundleCharacter(ownCharacters, current.filter((r) => !r.narrator).map((r) => r.characterId), recentCharacterIds) ?? ownCharacters[0].id;
    counter.current += 1;
    commit([...current, { key: counter.current, characterId: next, html: "", ...(narratorDefault ? { narrator: true } : {}) }]);
  }

  const characterOf = (row: Row) => ownCharacters.find((c) => c.id === row.characterId) ?? ownCharacters[0];
  // Verborgen und offen in derselben Nachricht: dann sehen alle, dass beides von derselben Person kommt
  const hiddenRows = maskStoryId ? rows.filter((r) => !r.narrator && ownMasks.some((m) => m.characterId === characterOf(r).id)).length : 0;
  const openRows = rows.filter((r) => (r.narrator ? !!r.npc && !!r.npcName?.trim() : !ownMasks.some((m) => m.characterId === characterOf(r).id))).length;

  return (
    <div className="flex flex-col gap-3">
      <input
        type="hidden"
        name="segments"
        value={JSON.stringify(rows.map((r) => (r.narrator ? { character_id: "", narrator: true, html: r.html, npc_name: r.npc ? (r.npcName ?? "") : "", npc_avatar_url: r.npc ? (r.npcAvatarUrl ?? "") : "" } : { character_id: r.characterId, html: r.html })))}
      />
      {rows.map((row) => {
        const character = row.narrator ? undefined : characterOf(row);
        const mask = character ? (ownMasks.find((m) => m.characterId === character.id) ?? null) : null;
        const roleName = row.npc ? (row.npcName?.trim() ?? "") : "";
        return (
          <div
            key={row.key}
            data-tapped={tapped === row.key ? "" : undefined}
            onClick={(e) => {
              if (!window.matchMedia("(hover: none)").matches) return;
              if ((e.target as HTMLElement).closest("button, input, textarea, select, [contenteditable]")) return;
              setTapped((v) => (v === row.key ? null : row.key));
            }}
            className="group/seg rounded-xl border border-line bg-surface p-2.5"
          >
            <div className="mb-2 flex flex-wrap items-center gap-x-1 gap-y-2">
              <div className="min-w-0 flex-1">
                {row.narrator ? (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-3">
                      {row.npc ? (
                        <AvatarUpload
                          key={`${row.key}-${row.npcAvatarUrl ?? ""}`}
                          name={`bundle-avatar-${row.key}`}
                          displayName={roleName || "?"}
                          initialUrl={row.npcAvatarUrl || DEFAULT_AVATAR_URL}
                          placeholderUrl={DEFAULT_AVATAR_URL}
                          onChange={(url) => patch(row.key, { npcAvatarUrl: url })}
                        />
                      ) : (
                        <NarratorAvatar size={32} />
                      )}
                      {row.npc ? (
                        <input
                          type="text"
                          list="eigene-npcs"
                          value={row.npcName ?? ""}
                          onChange={(e) => patch(row.key, { npcName: e.target.value })}
                          maxLength={60}
                          placeholder="Name der Rolle"
                          aria-label="Name oder Bezeichnung der Rolle"
                          className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-fg outline-none focus:border-accent"
                        />
                      ) : (
                        <span className="text-sm text-muted">Erzähler:in</span>
                      )}
                    </div>
                    <label className="inline-flex w-fit cursor-pointer items-center gap-2 text-xs text-muted">
                      <input type="checkbox" checked={!!row.npc} onChange={(e) => patch(row.key, { npc: e.target.checked })} className="h-3.5 w-3.5 accent-[var(--accent)]" />
                      Als NPC speichern (mit Name und Bild)
                    </label>
                  </div>
                ) : (
                  <WriterSelect label="" characters={ownCharacters} value={row.characterId} onChange={(id) => patch(row.key, { characterId: id })} />
                )}
              </div>
              {rows.length > 1 && (
                <button
                  type="button"
                  onClick={() => commit(rowsRef.current.filter((r) => r.key !== row.key))}
                  aria-label="Abschnitt entfernen"
                  title="Entfernen"
                  className={`shrink-0 rounded-full p-1.5 text-muted transition hover:bg-surface-2 hover:text-red-500 ${REVEAL}`}
                >
                  <X className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
              <button
                type="button"
                onClick={() => patch(row.key, { narrator: !row.narrator })}
                aria-pressed={!!row.narrator}
                aria-label="Abschnitt als Erzähler:in"
                title={row.narrator ? "Wieder als Charakter schreiben" : "Als Erzähler:in oder Rolle schreiben"}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition ${row.narrator ? "bg-surface-2 text-accent" : "text-muted hover:bg-surface-2 hover:text-fg"}`}
              >
                <Feather className="h-4 w-4" strokeWidth={2} />
              </button>
              {maskStoryId && character && <MaskControl key={character.id} storyPostId={maskStoryId} characterId={character.id} characterName={character.name} mask={mask} />}
            </div>
            <RichTextEditor
              name={`bundle-${row.key}`}
              initialContent={row.html}
              onChange={(html) => {
                patch(row.key, { html });
                if (hasContent(html)) onTyping?.();
              }}
              mentionCharacters={mentionCharacters}
              minHeight={70}
              showToolbar={showToolbar}
              allowFontSelection
              placeholder={character ? `${character.name} …` : roleName ? `${roleName} …` : "Erzähle, was geschieht …"}
            />
          </div>
        );
      })}
      <datalist id="eigene-npcs">
        {ownCharacters.filter((c) => c.is_npc).map((c) => (
          <option key={c.id} value={c.name} />
        ))}
      </datalist>
      {hiddenRows > 0 && openRows > 0 && <p className="text-xs text-muted">In einer gemeinsamen Nachricht sehen alle, dass die verborgenen und die offenen Abschnitte von dir kommen.</p>}
      {rows.length < 8 && (
        <button
          type="button"
          onClick={addRow}
          className="inline-flex w-fit items-center gap-1 rounded-full border border-dashed border-line px-3 py-1.5 text-sm text-muted transition hover:border-accent hover:text-accent"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.25} />
          Weiterer Abschnitt
        </button>
      )}
    </div>
  );
}
