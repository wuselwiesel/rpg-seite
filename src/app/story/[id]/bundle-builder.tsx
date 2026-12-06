"use client";

import { useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { WriterSelect } from "@/components/writer-select";
import { RichTextEditor } from "@/components/rich-text-editor";
import { hasContent } from "@/lib/has-content";
import type { Character } from "@/lib/types";
import { suggestBundleCharacter } from "@/lib/bundle-suggest";
import { useSceneMasks } from "./scene-masks";
import { AvatarUpload } from "@/components/avatar-upload";
import { DEFAULT_AVATAR_URL } from "@/lib/default-avatar";

// npcName/npcAvatarUrl: nur im Erzähler-Modus (Abschnitt = Rolle, die als NPC gespeichert wird)
export type BundleSegment = { characterId: string; html: string; npcName?: string; npcAvatarUrl?: string };
type Row = BundleSegment & { key: number };

// Wie die Aktions-Symbole in den Nachrichten: mit Maus erst beim Darüberfahren, am Handy erst nach Antippen der Zeile
const REVEAL =
  "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/seg:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100 [@media(hover:none)]:pointer-events-none [@media(hover:none)]:opacity-0 [@media(hover:none)]:group-data-[tapped]/seg:pointer-events-auto [@media(hover:none)]:group-data-[tapped]/seg:opacity-100";

// „Bündeln“: mehrere eigene Charaktere schreiben in EINER Nachricht. Je Abschnitt wählt man den Charakter per Klick und schreibt seinen Text;
// abgeschickt wird eine einzige Nachricht, die wie mehrere Nachrichten (mit Bild und Namen) aussieht.
export function BundleBuilder({
  ownCharacters,
  mentionCharacters,
  recentCharacterIds = [],
  initial,
  showToolbar,
  onTyping,
  onChange,
  showHidden = false,
  npc = false,
}: {
  ownCharacters: Character[];
  mentionCharacters: Character[];
  // Zuletzt benutzte eigene Charaktere (neueste zuerst): daraus kommt der Vorschlag für den nächsten Abschnitt
  recentCharacterIds?: string[];
  initial: BundleSegment[];
  showToolbar: boolean;
  onTyping?: () => void;
  onChange?: (segments: BundleSegment[]) => void;
  // Beim Neuschreiben: bei verborgenen Charakteren anzeigen, unter welcher Bezeichnung der Abschnitt erscheint
  showHidden?: boolean;
  // Erzähler-Modus: je Abschnitt Name und Bild einer Rolle statt eines eigenen Charakters
  npc?: boolean;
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
    onChange?.(next.map(({ characterId, html, npcName, npcAvatarUrl }) => ({ characterId, html, ...(npc ? { npcName, npcAvatarUrl } : {}) })));
  }

  function addRow() {
    // Als Nächstes einen der zuletzt benutzten Charaktere vorschlagen (einen, der noch nicht in der Nachricht steht)
    const current = rowsRef.current;
    if (npc) {
      counter.current += 1;
      commit([...current, { key: counter.current, characterId: "", html: "", npcName: "" }]);
      return;
    }
    const next = suggestBundleCharacter(ownCharacters, current.map((r) => r.characterId), recentCharacterIds) ?? ownCharacters[0].id;
    counter.current += 1;
    commit([...current, { key: counter.current, characterId: next, html: "" }]);
  }

  return (
    <div className="flex flex-col gap-3">
      <input type="hidden" name="segments" value={JSON.stringify(rows.map((r) => ({ character_id: r.characterId, html: r.html, ...(npc ? { npc_name: r.npcName ?? "", npc_avatar_url: r.npcAvatarUrl ?? "" } : {}) })))} />
      {rows.map((row) => {
        const character = npc ? undefined : (ownCharacters.find((c) => c.id === row.characterId) ?? ownCharacters[0]);
        const hidden = showHidden && character ? ownMasks.find((m) => m.characterId === character.id) : undefined;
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
            <div className="mb-2 flex items-center gap-2">
              <div className="min-w-0 flex-1">
                {npc ? (
                  <div className="flex items-center gap-3">
                    <AvatarUpload
                      key={`${row.key}-${row.npcAvatarUrl ?? ""}`}
                      name={`bundle-avatar-${row.key}`}
                      displayName={row.npcName || "?"}
                      initialUrl={row.npcAvatarUrl || DEFAULT_AVATAR_URL}
                      placeholderUrl={DEFAULT_AVATAR_URL}
                      onChange={(url) => commit(rowsRef.current.map((r) => (r.key === row.key ? { ...r, npcAvatarUrl: url } : r)))}
                    />
                    <input
                      type="text"
                      list="eigene-npcs"
                      value={row.npcName ?? ""}
                      onChange={(e) => commit(rowsRef.current.map((r) => (r.key === row.key ? { ...r, npcName: e.target.value } : r)))}
                      maxLength={60}
                      placeholder="Name der Rolle"
                      aria-label="Name oder Bezeichnung der Rolle"
                      className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-fg outline-none focus:border-accent"
                    />
                  </div>
                ) : (
                  <WriterSelect
                    label=""
                    characters={ownCharacters}
                    value={row.characterId}
                    onChange={(id) => commit(rowsRef.current.map((r) => (r.key === row.key ? { ...r, characterId: id } : r)))}
                  />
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
            </div>
            {hidden && (
              <p className="-mt-1 mb-2 text-xs text-muted">
                erscheint als <span className="font-semibold" style={{ color: hidden.color }}>{hidden.label}</span>
              </p>
            )}
            <RichTextEditor
              name={`bundle-${row.key}`}
              initialContent={row.html}
              onChange={(html) => {
                commit(rowsRef.current.map((r) => (r.key === row.key ? { ...r, html } : r)));
                if (hasContent(html)) onTyping?.();
              }}
              mentionCharacters={mentionCharacters}
              minHeight={70}
              showToolbar={showToolbar}
              allowFontSelection
              placeholder={`${character ? character.name : row.npcName?.trim() || "Rolle"} …`}
            />
          </div>
        );
      })}
      {npc && (
        <datalist id="eigene-npcs">
          {ownCharacters.filter((c) => c.is_npc).map((c) => (
            <option key={c.id} value={c.name} />
          ))}
        </datalist>
      )}
      {rows.length < 8 && (
        <button
          type="button"
          onClick={addRow}
          className="inline-flex w-fit items-center gap-1 rounded-full border border-dashed border-line px-3 py-1.5 text-sm text-muted transition hover:border-accent hover:text-accent"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.25} />
          {npc ? "Weitere Rolle" : "Weitere Figur"}
        </button>
      )}
    </div>
  );
}
