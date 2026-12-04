"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { CharacterAvatar } from "@/components/character-avatar";
import type { NatureState } from "@/lib/nature-stages";
import { activeConditions, applyConditionChanges, isCondition, CONDITION_GROUPS, CONDITION_LEVELS, CONDITIONS_EVENT, DICE_CONDITIONS, effectLines, type ActiveCondition, type StoredCondition } from "@/lib/dice-conditions";
import { createClient } from "@/lib/supabase/client";

export type ConditionCharacter = { id: string; name: string; avatarUrl: string | null; own: boolean; conditions: StoredCondition[]; nature: NatureState | null };

const selectClass = "rounded-md border border-line bg-app px-3 py-2 text-fg outline-none focus:border-accent";

// Über dem Schreibfeld: wer in der Szene gerade welche Zustände hat. Bei eigenen Charakteren kann man sie setzen, ändern und entfernen.
// Direkt aus dem Browser speichern (wer was darf, regelt die Datenbank): so baut sich nicht erst die ganze Szene neu auf
async function saveCondition(characterId: string, conditionId: string, level: string | null): Promise<string | null> {
  const denied = "Den Zustand kannst du bei diesem Charakter nicht ändern.";
  const table = createClient().from("character_conditions");
  try {
    if (level === null) {
      const { error, count } = await table.delete({ count: "exact" }).eq("character_id", characterId).eq("condition_id", conditionId);
      if (error) return "Zustand konnte nicht entfernt werden.";
      return count ? null : denied;
    }
    if (!isCondition(conditionId, level)) return "Unbekannter Zustand.";
    const { error } = await table.upsert({ character_id: characterId, condition_id: conditionId, level }, { onConflict: "character_id,condition_id" });
    if (!error) return null;
    return error.code === "42501" ? denied : "Zustand konnte nicht gespeichert werden.";
  } catch {
    return "Zustand konnte nicht gespeichert werden.";
  }
}

export function ConditionStrip({
  characters: loaded,
  activeId,
  diceEnabled,
}: {
  characters: ConditionCharacter[];
  activeId: string | null;
  diceEnabled: boolean;
}) {
  const router = useRouter();
  // Eigene Änderungen erscheinen sofort; gespeichert wird im Hintergrund, nacheinander in der Reihenfolge der Klicks
  const [changes, setChanges] = useState<Record<string, Record<string, string | null>>>({});
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const characters = loaded.map((c) => (changes[c.id] ? { ...c, conditions: applyConditionChanges(c.conditions, changes[c.id]) } : c));
  const own = characters.filter((c) => c.own);
  const affected = characters.map((c) => ({ ...c, active: activeConditions(c.conditions) })).filter((c) => c.active.length > 0);
  const [open, setOpen] = useState(false);
  const [characterId, setCharacterId] = useState("");
  const [conditionId, setConditionId] = useState("");
  const [level, setLevel] = useState("");
  const [error, setError] = useState<string | null>(null);

  const fallback = own.find((c) => c.id === activeId) ?? own[0];
  const chosen = own.find((c) => c.id === characterId) ?? fallback;
  const condition = DICE_CONDITIONS.find((c) => c.id === conditionId);
  const current = chosen?.conditions.find((c) => c.condition_id === conditionId);

  function change(targetId: string, id: string, next: string | null) {
    const before = changes[targetId]?.[id];
    const put = (value: string | null | undefined) =>
      setChanges((all) => {
        const mine = { ...all[targetId] };
        if (value === undefined) delete mine[id];
        else mine[id] = value;
        return { ...all, [targetId]: mine };
      });
    put(next);
    setError(null);
    setOpen(false);
    queue.current = queue.current.then(async () => {
      const err = await saveCondition(targetId, id, next);
      if (err) {
        put(before);
        setError(err);
        return;
      }
      window.dispatchEvent(new Event(CONDITIONS_EVENT));
      // Im Hintergrund auffrischen, damit „Zurück“ nicht den alten Stand zeigt
      router.refresh();
    });
  }

  function openFor(id: string, condition?: ActiveCondition) {
    setCharacterId(id);
    setConditionId(condition?.id ?? "");
    setLevel(condition?.levelId ?? "");
    setError(null);
    setOpen(true);
  }

  if (!affected.length && !own.length) return null;

  return (
    <section aria-label="Zustände" className="mb-3 flex flex-col gap-2">
      {affected.map((c) => (
        <div key={c.id} className="flex flex-wrap items-center gap-1.5">
          <span className="flex items-center gap-1.5 pr-1 text-sm text-fg-soft">
            <CharacterAvatar name={c.name} avatarUrl={c.avatarUrl} size={22} />
            {c.name}
          </span>
          {c.active.map((a) => {
            const text = (
              <>
                <span className="font-medium">{a.label}</span>
                <span className="text-muted">{a.levelLabel.toLowerCase()}</span>
              </>
            );
            const effect = diceEnabled ? effectLines(a.id, a.levelId, c.nature).join(" · ") : "";
            const tone = a.advantage ? "border-emerald-600/40 bg-emerald-500/10" : "border-line bg-surface-2";
            return c.own ? (
              <span key={a.id} className={`inline-flex items-center rounded-full border text-xs text-fg ${tone}`}>
                <button type="button" onClick={() => openFor(c.id, a)} title={effect ? `${effect} (zum Ändern antippen)` : "Stärke ändern"} className="inline-flex items-center gap-1.5 py-1 pl-2.5 pr-1">
                  {text}
                </button>
                <button
                  type="button"
                  onClick={() => change(c.id, a.id, null)}
                  aria-label={`${a.label} bei ${c.name} entfernen`}
                  title="Entfernen"
                  className="mr-0.5 rounded-full p-1 text-muted transition hover:bg-surface-3 hover:text-fg"
                >
                  <X className="h-3 w-3" strokeWidth={2.5} />
                </button>
              </span>
            ) : (
              <span key={a.id} title={effect || undefined} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs text-fg ${tone}`}>
                {text}
              </span>
            );
          })}
        </div>
      ))}

      {!open && fallback && (
        <button
          type="button"
          onClick={() => openFor(fallback.id)}
          className="inline-flex items-center gap-1 self-start rounded-full border border-dashed border-line px-2.5 py-1 text-xs text-muted transition hover:border-accent hover:text-accent"
        >
          <Plus className="h-3 w-3" strokeWidth={2.25} />
          Zustand
        </button>
      )}

      {open && chosen && (
        <div className="flex flex-col gap-3 rounded-xl bg-surface-2 p-3">
          <div className="flex flex-wrap gap-3">
            {own.length > 1 && (
              <label className="flex min-w-40 flex-1 flex-col gap-1 text-sm text-fg-soft">
                Für
                <select
                  value={chosen.id}
                  onChange={(e) => {
                    setCharacterId(e.target.value);
                    const row = own.find((c) => c.id === e.target.value)?.conditions.find((c) => c.condition_id === conditionId);
                    if (row) setLevel(row.level);
                  }}
                  className={selectClass}
                >
                  {own.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm text-fg-soft">
              Zustand
              <select
                value={conditionId}
                onChange={(e) => {
                  setConditionId(e.target.value);
                  const row = chosen.conditions.find((c) => c.condition_id === e.target.value);
                  setLevel(row?.level ?? CONDITION_LEVELS[0].id);
                }}
                className={selectClass}
              >
                <option value="" disabled>
                  Wählen …
                </option>
                {CONDITION_GROUPS.map((g) => (
                  <optgroup key={g} label={g}>
                    {DICE_CONDITIONS.filter((c) => c.group === g).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          </div>
          {condition && (
            <div role="radiogroup" aria-label="Stärke" className="flex flex-wrap gap-1.5">
              {CONDITION_LEVELS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  role="radio"
                  aria-checked={level === l.id}
                  onClick={() => setLevel(l.id)}
                  className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition ${level === l.id ? "border-accent bg-surface text-fg" : "border-line text-fg-soft hover:border-accent/50"}`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          )}
          {diceEnabled && condition && level && (
            <ul className="text-xs text-fg-soft">
              {effectLines(conditionId, level, chosen.nature).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted">Bleibt bei {chosen.name}, bis du ihn entfernst. Alle in der Welt können ihn sehen.</p>
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!condition || !level}
              onClick={() => change(chosen.id, conditionId, level)}
              className="rounded-md bg-accent-strong px-3 py-1.5 text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50"
            >
              {current ? "Ändern" : "Hinzufügen"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-md px-3 py-1.5 text-sm text-muted transition hover:text-fg">
              Abbrechen
            </button>
          </div>
        </div>
      )}
      {!open && error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </section>
  );
}
