"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BedDouble, Plus, Search, Sparkles, X } from "lucide-react";
import { startRest } from "../actions";
import { activateRune } from "../actions";
import { canTakeWolfForm, isLockedCondition, lockedHint, WOLF_FORM, WOLF_FORM_HINT } from "@/lib/combat";
import { CharacterAvatar } from "@/components/character-avatar";
import { SearchSelect } from "@/components/search-select";
import type { NatureState } from "@/lib/nature-stages";
import { activeConditions, applyConditionChanges, isCondition, CONDITION_GROUPS, CONDITION_LEVELS, CONDITIONS_EVENT, DICE_CONDITIONS, effectLines, type ActiveCondition, type StoredCondition } from "@/lib/dice-conditions";
import { createClient } from "@/lib/supabase/client";
import { HealthMeter } from "@/components/health-meter";
import { ConditionIcon, LevelDots } from "@/components/condition-icon";

// rest: laufende Erholung (Kampf) mit den noch fehlenden Nachrichten; here = in dieser Szene
export type ConditionCharacter = {
  id: string;
  name: string;
  avatarUrl: string | null;
  own: boolean;
  conditions: StoredCondition[];
  nature: NatureState | null;
  rest?: { left: number; here: boolean } | null;
};
// Rune: eigener Meister und sein Gebundener in dieser Szene
export type RuneChoice = { boundId: string; boundName: string; masterName: string; active: boolean };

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
  storyPostId,
  runes = [],
  combat = false,
}: {
  characters: ConditionCharacter[];
  activeId: string | null;
  diceEnabled: boolean;
  storyPostId?: string;
  runes?: RuneChoice[];
  // Welt mit Kampf: Lebenskraft neben dem Namen, der eigene aktive Charakter steht immer da
  combat?: boolean;
}) {
  const router = useRouter();
  // Eigene Änderungen erscheinen sofort; gespeichert wird im Hintergrund, nacheinander in der Reihenfolge der Klicks
  const [changes, setChanges] = useState<Record<string, Record<string, string | null>>>({});
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const characters = loaded.map((c) => (changes[c.id] ? { ...c, conditions: applyConditionChanges(c.conditions, changes[c.id]) } : c));
  const own = characters.filter((c) => c.own);
  const showHealth = combat && diceEnabled;
  const alwaysId = showHealth ? ((own.find((c) => c.id === activeId) ?? own[0])?.id ?? null) : null;
  const affected = characters.map((c) => ({ ...c, active: activeConditions(c.conditions) })).filter((c) => c.active.length > 0 || c.id === alwaysId);
  const [open, setOpen] = useState(false);
  const [characterId, setCharacterId] = useState("");
  const [conditionId, setConditionId] = useState("");
  const [level, setLevel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState(CONDITION_GROUPS[0]);
  const [resting, setResting] = useState<string | null>(null);

  // Kampf: Rune des Gebundenen aktivieren (nur der Meister)
  async function rune(boundId: string) {
    if (!storyPostId) return;
    setResting(boundId);
    setError(null);
    const res = await activateRune(storyPostId, boundId);
    setResting(null);
    if (res.error) setError(res.error);
    else {
      window.dispatchEvent(new Event(CONDITIONS_EVENT));
      router.refresh();
    }
  }

  // Kampf: Erholen starten (der Server rechnet Dauer und Erholungswurf nach der Natur)
  async function rest(characterId: string) {
    if (!storyPostId) return;
    setResting(characterId);
    setError(null);
    const res = await startRest(storyPostId, characterId);
    setResting(null);
    if (res.error) setError(res.error);
    else router.refresh();
  }

  const fallback = own.find((c) => c.id === activeId) ?? own[0];
  const chosen = own.find((c) => c.id === characterId) ?? fallback;
  const condition = DICE_CONDITIONS.find((c) => c.id === conditionId);
  const current = chosen?.conditions.find((c) => c.condition_id === conditionId);
  const q = query.trim().toLowerCase();
  // Bloodlines-Zustände nur für passende Naturen; selbst nicht setzbare nur, wenn der Charakter sie schon hat
  const offered = DICE_CONDITIONS.filter(
    (c) => (!c.natures || c.natures.includes(chosen?.nature?.race ?? "")) && (!c.auto || chosen?.conditions.some((x) => x.condition_id === c.id)),
  );
  const shown = q ? offered.filter((c) => c.label.toLowerCase().includes(q)) : offered.filter((c) => c.group === tab);

  function pickCondition(id: string) {
    if (isLockedCondition(id) && chosen?.conditions.some((x) => x.condition_id === id)) return;
    if (id === WOLF_FORM && chosen && !canTakeWolfForm(chosen.nature?.race, chosen.conditions)) return;
    setConditionId(id);
    setLevel(chosen?.conditions.find((c) => c.condition_id === id)?.level ?? CONDITION_LEVELS[0].id);
    setQuery("");
  }

  function change(targetId: string, id: string, next: string | null) {
    // Verletzt und Kampfunfähig: nur Erholen nimmt sie weg (hinzufügen geht, ändern nicht)
    if (isLockedCondition(id) && characters.find((c) => c.id === targetId)?.conditions.some((x) => x.condition_id === id)) {
      setError(id === "rune" ? "Die Rune geht mit dem nächsten eigenen Beitrag weg." : "Das geht nur durch Erholen weg.");
      setOpen(false);
      return;
    }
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
    setQuery("");
    setError(null);
    setOpen(true);
  }

  if (!affected.length && !own.length && !runes.length) return null;

  return (
    <section aria-label="Zustände" className="mb-3 flex flex-col gap-2">
      {affected.map((c) => (
        <div key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="flex items-center gap-1.5 text-sm text-fg-soft">
            <CharacterAvatar name={c.name} avatarUrl={c.avatarUrl} size={22} />
            {c.name}
            {showHealth && <HealthMeter conditions={c.conditions} label={false} />}
          </span>
          <span className="flex min-w-[11rem] flex-1 flex-wrap items-center gap-1.5">
          {c.active.length === 0 && <span className="text-xs text-muted">keine Zustände</span>}
          {c.active.map((a) => {
            const name = a.single ? a.label : `${a.label} (${a.levelLabel.toLowerCase()})`;
            const effect = diceEnabled ? effectLines(a.id, a.levelId, c.nature) : [];
            const tip = [name, ...effect, c.own && isLockedCondition(a.id) ? lockedHint(a.id) : ""].filter(Boolean).join("\n");
            const icon = (
              <>
                <ConditionIcon id={a.id} />
                {!a.single && <LevelDots step={a.step} />}
              </>
            );
            const tone = a.advantage ? "border-emerald-600/40 bg-emerald-500/10" : "border-line bg-surface-2";
            return c.own && !isLockedCondition(a.id) ? (
              <span key={a.id} className={`inline-flex items-center rounded-full border ${tone}`}>
                <button type="button" onClick={() => openFor(c.id, a)} aria-label={`${name} bei ${c.name} ändern`} data-tip={tip} className="inline-flex items-center gap-1.5 py-1.5 pl-2.5 pr-1">
                  {icon}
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
              <span key={a.id} role="img" aria-label={name} data-tip={tip} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 ${tone}`}>
                {icon}
              </span>
            );
          })}
          </span>
          {c.rest ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-600/40 bg-sky-500/10 px-2.5 py-1 text-xs text-fg" title="Kann solange weder angreifen noch abwehren.">
              <BedDouble className="h-3 w-3" strokeWidth={2.25} aria-hidden />
              {c.rest.here ? (c.rest.left > 0 ? `erholt sich, noch ${c.rest.left} ${c.rest.left === 1 ? "Nachricht" : "Nachrichten"}` : "erholt sich, Wurf beim nächsten Beitrag") : "erholt sich in einer anderen Szene"}
            </span>
          ) : (
            c.own &&
            diceEnabled &&
            storyPostId &&
            c.active.some((a) => a.id === "verletzt" || a.id === "kampfunfaehig") && (
              <button
                type="button"
                onClick={() => rest(c.id)}
                disabled={resting === c.id}
                title="Ein paar Nachrichten aussetzen, danach Erholungswurf auf Konstitution"
                className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs font-medium text-fg transition hover:border-accent hover:text-accent disabled:opacity-50"
              >
                <BedDouble className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                Erholen
              </button>
            )
          )}
        </div>
      ))}

      {diceEnabled && runes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {runes.map((r) => (
            <button
              key={r.boundId}
              type="button"
              onClick={() => rune(r.boundId)}
              disabled={r.active || resting === r.boundId}
              title={r.active ? "Die Rune wirkt schon." : `${r.masterName} macht alle Würfe von ${r.boundName} um 2 schwerer, bis ${r.boundName} wieder schreibt.`}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-600/40 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-fg transition hover:border-rose-600 disabled:opacity-50"
            >
              <Sparkles className="h-3 w-3" strokeWidth={2.25} aria-hidden />
              {r.active ? `Rune von ${r.boundName} wirkt` : `Rune von ${r.boundName} aktivieren`}
            </button>
          ))}
        </div>
      )}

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
        <div
          className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-3 animate-[pop-in_0.14s_ease-out]"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          {own.length > 1 && (
            <SearchSelect
              ariaLabel="Für wen"
              value={chosen.id}
              placeholder="Charakter suchen …"
              className="rounded-lg border border-line bg-app px-2.5 py-2 text-sm text-fg outline-none transition hover:border-accent focus-visible:border-accent"
              options={own.map((c) => ({ value: c.id, label: c.name, avatar: true, avatarUrl: c.avatarUrl }))}
              onChange={(id) => {
                setCharacterId(id);
                const row = own.find((c) => c.id === id)?.conditions.find((x) => x.condition_id === conditionId);
                if (row) setLevel(row.level);
              }}
            />
          )}

          {condition ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-accent/50 bg-accent/10 py-1.5 pl-3 pr-1.5">
              <span className="flex min-w-0 items-center gap-2 font-medium text-fg">
                <ConditionIcon id={condition.id} />
                <span className="truncate">{condition.label}</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="text-xs text-muted">{condition.group}</span>
                <button
                  type="button"
                  onClick={() => {
                    setConditionId("");
                    setLevel("");
                  }}
                  aria-label={`${condition.label} abwählen`}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-muted transition hover:bg-surface hover:text-fg"
                >
                  <X className="h-4 w-4" strokeWidth={2} />
                </button>
              </span>
            </div>
          ) : (
            <>
              <label className="relative block">
                <span className="sr-only">Zustand suchen</span>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" strokeWidth={2} />
                <input
                  autoFocus
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (shown[0]) pickCondition(shown[0].id);
                    }
                  }}
                  placeholder="Zustand suchen …"
                  className="w-full rounded-lg border border-line bg-app py-2 pl-8 pr-3 text-base text-fg outline-none focus:border-accent"
                />
              </label>
              {!q && (
                <div role="tablist" aria-label="Art des Zustands" className="flex gap-1 overflow-x-auto rounded-lg bg-surface-2 p-1">
                  {CONDITION_GROUPS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      role="tab"
                      aria-selected={tab === g}
                      onClick={() => setTab(g)}
                      className={`shrink-0 rounded-md px-3 py-1.5 text-sm transition ${tab === g ? "bg-surface font-medium text-fg shadow-sm" : "text-muted hover:text-fg"}`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              )}
              {shown.length === 0 ? (
                <p className="px-2 py-3 text-center text-sm text-muted">Nichts gefunden.</p>
              ) : (
                <ul className="grid grid-cols-1 gap-0.5 min-[340px]:grid-cols-2">
                  {shown.map((c) => {
                    const has = chosen.conditions.find((x) => x.condition_id === c.id);
                    const locked = !!has && isLockedCondition(c.id);
                    // Wolfsgestalt: Lykanthropen erst ab Wut, Erregung oder Vollmond „Mittel“
                    const notYet = !has && c.id === WOLF_FORM && !canTakeWolfForm(chosen.nature?.race, chosen.conditions);
                    const hasLabel = has ? (locked ? (c.id === "rune" ? "Rune" : "nur Erholen") : c.single ? "aktiv" : CONDITION_LEVELS.find((l) => l.id === has.level)?.label) : notYet ? "noch nicht" : null;
                    return (
                      <li key={c.id} className="min-w-0">
                        <button
                          type="button"
                          onClick={() => pickCondition(c.id)}
                          disabled={locked || notYet}
                          title={locked ? lockedHint(c.id) : notYet ? WOLF_FORM_HINT : undefined}
                          className="flex min-h-10 disabled:cursor-not-allowed disabled:opacity-60 w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-fg transition hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                        >
                          <ConditionIcon id={c.id} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{c.label}</span>
                            {q && <span className="block truncate text-xs text-muted">{c.group}</span>}
                          </span>
                          {hasLabel && <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-xs text-fg-soft">{hasLabel}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}

          {condition && !condition.single && (
            <div role="radiogroup" aria-label="Stärke" className="grid grid-cols-4 gap-1 rounded-lg bg-surface-2 p-1">
              {CONDITION_LEVELS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  role="radio"
                  aria-checked={level === l.id}
                  onClick={() => setLevel(l.id)}
                  className={`rounded-md px-1 py-1.5 text-sm transition ${level === l.id ? "bg-surface font-medium text-fg shadow-sm" : "text-muted hover:text-fg"}`}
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
          {condition && (
            <p className="text-xs text-muted">
              {isLockedCondition(condition.id) && condition.id !== "rune" ? `Bleibt bei ${chosen.name}, bis Erholen ihn wegnimmt (selbst entfernen geht nicht).` : `Bleibt bei ${chosen.name}, bis du ihn entfernst.`} Alle in der Welt können ihn
              sehen.
            </p>
          )}
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <div className="flex gap-2">
            {condition && (
              <button
                type="button"
                disabled={!level}
                onClick={() => change(chosen.id, conditionId, level)}
                className="rounded-md bg-accent-strong px-3 py-1.5 text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50"
              >
                {current ? "Ändern" : "Hinzufügen"}
              </button>
            )}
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
