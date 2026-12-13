"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { BedDouble, Check, Lock, MapPin, Plus, Search, Sparkles, X } from "lucide-react";
import { startRest } from "../actions";
import { activateRune } from "../actions";
import { canTakeWolfForm, HEALTH_MAX, healthOf, isLockedCondition, lockedHint, WOLF_FORM, WOLF_FORM_HINT } from "@/lib/combat";
import { CharacterAvatar } from "@/components/character-avatar";
import { SearchSelect } from "@/components/search-select";
import type { NatureState } from "@/lib/nature-stages";
import { activeConditions, applyConditionChanges, isCondition, CONDITION_GROUPS, CONDITION_LEVELS, CONDITIONS_EVENT, DICE_CONDITIONS, effectLines, type ActiveCondition, type StoredCondition } from "@/lib/dice-conditions";
import { createClient } from "@/lib/supabase/client";
import { HealthMeter, HealthRing } from "@/components/health-meter";
import { ConditionIcon, LevelDots } from "@/components/condition-icon";
import { useSceneTable } from "./scene-table";
import { Whereabouts } from "./steckbrief";
import type { Availability } from "@/lib/availability";
import { EmojiText } from "@/components/custom-emoji-provider";

// rest: laufende Erholung (Kampf) mit den noch fehlenden Nachrichten; here = in dieser Szene
export type ConditionCharacter = {
  id: string;
  name: string;
  avatarUrl: string | null;
  own: boolean;
  conditions: StoredCondition[];
  nature: NatureState | null;
  rest?: { left: number; here: boolean } | null;
  // Fürs Personenverzeichnis am Buchrand: in dieser Szene dabei, Aufenthalt, Verfügbarkeit und Status-Zeile aus dem Profil
  inScene?: boolean;
  location?: string | null;
  availability?: Availability | null;
  status?: string | null;
  banner?: string | null;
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
  sceneLocation = null,
}: {
  characters: ConditionCharacter[];
  activeId: string | null;
  diceEnabled: boolean;
  storyPostId?: string;
  runes?: RuneChoice[];
  // Welt mit Kampf: Lebenskraft neben dem Namen, der eigene aktive Charakter steht immer da
  combat?: boolean;
  sceneLocation?: string | null;
}) {
  const router = useRouter();
  // Eigene Änderungen erscheinen sofort; gespeichert wird im Hintergrund, nacheinander in der Reihenfolge der Klicks
  const [changes, setChanges] = useState<Record<string, Record<string, string | null>>>({});
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const characters = loaded.map((c) => (changes[c.id] ? { ...c, conditions: applyConditionChanges(c.conditions, changes[c.id]) } : c));
  const own = characters.filter((c) => c.own);
  const showHealth = combat && diceEnabled;
  // Am Spieltisch steht der eigene Charakter immer da (auch ohne Kampf), sonst bliebe die Spalte leer
  const atTable = useSceneTable() !== null;
  const alwaysId = showHealth || atTable ? ((own.find((c) => c.id === activeId) ?? own[0])?.id ?? null) : null;
  const affected = characters.map((c) => ({ ...c, active: activeConditions(c.conditions) })).filter((c) => c.active.length > 0 || c.id === alwaysId);
  const [open, setOpen] = useState(false);
  const [characterId, setCharacterId] = useState("");
  const [conditionId, setConditionId] = useState("");
  const [level, setLevel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState(CONDITION_GROUPS[0]);
  const [resting, setResting] = useState<string | null>(null);
  // Angetippter Charakter am Tisch: darunter steht alles zu ihm
  const [selected, setSelected] = useState<string | null>(null);
  // Ort und Verfügbarkeit setzen: für welchen eigenen Charakter das Feld offen ist
  const [placeFor, setPlaceFor] = useState<string | null>(null);
  const placeChar = own.find((c) => c.id === placeFor) ?? null;
  // Computer: Liste mit Bildern und ausgeschriebenen Zuständen; Handy: Bilder nebeneinander mit Zeichen. Steckbrief jeweils erst beim Antippen
  const wide = useSyncExternalStore(subscribeWide, readWide, () => false);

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

  // Ab sieben Charakteren nebeneinander statt untereinander, damit links nichts gescrollt werden muss
  const compact = affected.length > 6;
  // Personenverzeichnis: alle in der Szene und dein schreibender Charakter; bei vielen ohne Status-Zeilen
  const cast = characters.map((c) => ({ ...c, active: activeConditions(c.conditions) })).filter((c) => c.inScene || c.id === alwaysId);
  // Der Steckbrief öffnet sich erst beim Antippen eines Bildes
  const shownId = cast.some((c) => c.id === selected) ? selected : null;
  if (!affected.length && !own.length && !runes.length && !(atTable && cast.length)) return null;

  return (
    <section aria-label="Zustände" className="@container mb-3 flex flex-col gap-2 [aside_&]:mb-0">
      {/* Spieltisch am Handy: wer einen Zustand hat, als Bild mit Zeichen; antippen öffnet darunter den Steckbrief */}
      {atTable && !wide && !open && cast.some((c) => c.active.length > 0 || c.rest) && (
        <ul className="flex flex-wrap gap-1">
          {cast.filter((c) => c.active.length > 0 || c.rest).map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setSelected((now) => (now === c.id ? null : c.id))}
                aria-expanded={shownId === c.id}
                aria-label={`${c.active.length ? `${c.name}: ${c.active.map((a) => a.label).join(", ")}` : c.name}${c.rest ? ", erholt sich" : ""}. Steckbrief ${shownId === c.id ? "schließen" : "öffnen"}`}
                className={`flex w-[4.5rem] flex-col items-center gap-1 rounded-xl p-1 transition ${shownId === c.id ? "bg-surface-2" : ""}`}
              >
                <span className={`flex rounded-full ${shownId === c.id ? "ring-2 ring-accent ring-offset-2 ring-offset-app" : ""}`}>
                  <HealthRing conditions={showHealth ? c.conditions : null}>
                    <CharacterAvatar name={c.name} avatarUrl={c.avatarUrl} size={40} />
                  </HealthRing>
                </span>
                <span className="w-full truncate text-center text-xs text-fg">{c.name.split(" ")[0]}</span>
                <span className="flex h-3.5 items-center gap-1">
                  {c.active.slice(0, 3).map((a) => (
                    <ConditionIcon key={a.id} id={a.id} className="h-3.5 w-3.5" />
                  ))}
                  {c.active.length > 3 && <span className="text-[11px] leading-none text-muted">+{c.active.length - 3}</span>}
                  {c.rest && <BedDouble className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" strokeWidth={2} aria-hidden />}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Spieltisch am Computer: Liste mit Bild und ausgeschriebenen Zuständen */}
      {atTable && wide && !open && cast.some((c) => c.active.length > 0 || c.rest) && (
        <ul className="flex flex-col gap-1">
          {cast.filter((c) => c.active.length > 0 || c.rest).map((c) => {
            const label = c.active.length ? `${c.name}: ${c.active.map((a) => a.label).join(", ")}` : c.name;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setSelected((now) => (now === c.id ? null : c.id))}
                  aria-expanded={shownId === c.id}
                  aria-label={`${label}. Steckbrief ${shownId === c.id ? "schließen" : "öffnen"}`}
                  data-tip={c.name}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1 text-left transition hover:bg-surface-2 ${shownId === c.id ? "bg-surface-2" : ""}`}
                >
                  <span className={`flex shrink-0 rounded-full ${shownId === c.id ? "ring-2 ring-accent ring-offset-2 ring-offset-app" : ""}`}>
                    {showHealth ? (
                      <HealthRing conditions={c.conditions}>
                        <CharacterAvatar name={c.name} avatarUrl={c.avatarUrl} size={34} />
                      </HealthRing>
                    ) : (
                      <CharacterAvatar name={c.name} avatarUrl={c.avatarUrl} size={36} />
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-fg-soft">
                    {c.active.map((a) => (
                      <span key={a.id} className="inline-flex items-center gap-1" data-tip={a.single ? a.label : `${a.label} (${a.levelLabel.toLowerCase()})`}>
                        <ConditionIcon id={a.id} className="h-3 w-3" />
                        {a.label}
                        {!a.single && <LevelDots step={a.step} />}
                      </span>
                    ))}
                    {c.rest && (
                      <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-300">
                        <BedDouble className="h-3 w-3" strokeWidth={2} aria-hidden />
                        erholt sich
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {!atTable && affected.length > 0 && (
        <ul className={`flex flex-wrap gap-1 ${compact ? "" : "lg:flex-col"}`}>
          {affected.map((c) => {
            const icons = c.active.slice(0, 3);
            const names = c.active.map((a) => (a.single ? a.label : `${a.label} ${a.levelLabel.toLowerCase()}`)).join(", ");
            return (
              <li key={c.id} className={`min-w-0 ${compact ? "" : "lg:w-full"}`}>
                <button
                  type="button"
                  onClick={() => setSelected((now) => (now === c.id ? null : c.id))}
                  aria-expanded={selected === c.id}
                  aria-label={`${c.name}${showHealth ? `, Lebenskraft ${healthOf(c.conditions)} von ${HEALTH_MAX}` : ""}, ${names || "keine Zustände"}`}
                  className={`flex w-16 flex-col items-center gap-1 rounded-xl p-1 text-left transition hover:bg-surface-2 ${compact ? "" : "lg:w-full lg:flex-row lg:gap-2.5 lg:px-2"} ${selected === c.id ? "bg-surface-2" : ""}`}
                >
                  <HealthRing conditions={showHealth ? c.conditions : null}>
                    <CharacterAvatar name={c.name} avatarUrl={c.avatarUrl} size={32} />
                  </HealthRing>
                  <span className={`flex w-full min-w-0 flex-col items-center gap-0.5 ${compact ? "" : "lg:flex-1 lg:items-start"}`}>
                    <span className={`w-full truncate text-center text-xs text-fg ${compact ? "" : "lg:text-left lg:text-sm"}`}>{c.name.split(" ")[0]}</span>
                    <span className="flex h-3.5 items-center gap-1">
                      {icons.map((a) => (
                        <span key={a.id} data-tip={a.single ? a.label : `${a.label} (${a.levelLabel.toLowerCase()})`} className="flex">
                          <ConditionIcon id={a.id} className="h-3.5 w-3.5" />
                        </span>
                      ))}
                      {c.active.length > icons.length && <span className="text-[11px] leading-none text-muted">+{c.active.length - icons.length}</span>}
                      {c.rest && <BedDouble className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" strokeWidth={2} aria-hidden />}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {(atTable ? cast.filter((c) => c.id === shownId) : affected.filter((c) => c.id === selected))
        .filter(() => !open)
        .map((c) => (
          <div key={c.id} className={`relative flex flex-col gap-2 rounded-xl border border-line bg-surface ${atTable ? "overflow-hidden pb-3" : "p-2.5 animate-[pop-in_0.14s_ease-out]"}`}>
            {atTable ? (
              <div className="-mb-1">
                {/* Banner wie im Profil; ohne Banner ein ruhiger Streifen */}
                <div className={`${wide ? "h-12" : "h-16"} bg-surface-2 bg-cover bg-center`} style={c.banner ? { backgroundImage: `url(${JSON.stringify(c.banner)})` } : undefined} />
                <div className="-mt-7 flex items-end gap-2 px-3">
                  <span className="rounded-full border-[3px] border-surface">
                    <CharacterAvatar name={c.name} avatarUrl={c.avatarUrl} size={52} />
                  </span>
                </div>
                <div className="px-3 pt-1.5">
                  <a href={`/characters/${c.id}`} className="font-serif text-lg leading-tight text-fg hover:text-accent">{c.name}</a>
                  <Whereabouts characterId={c.id} own={c.own} availability={c.availability ?? null} location={c.location ?? null} sceneLocation={sceneLocation} />
                  {c.status && (
                    <p className="mt-1.5 font-serif text-sm italic leading-snug text-fg-soft">
                      »<EmojiText text={c.status} />«
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm font-medium text-fg">{c.name}</p>
            )}
            {showHealth && !(atTable && wide) && <div className={atTable ? "px-3" : ""}><HealthMeter conditions={c.conditions} /></div>}
            <div className={`flex flex-wrap items-center gap-1.5 ${atTable ? "px-3" : ""}`}>
          {c.active.length === 0 && <span className="text-xs text-muted">keine Zustände</span>}
          {c.active.map((a) => {
            const name = a.single ? a.label : `${a.label} (${a.levelLabel.toLowerCase()})`;
            const effect = diceEnabled ? effectLines(a.id, a.levelId, c.nature) : [];
            const tip = [name, ...effect, c.own && isLockedCondition(a.id) ? lockedHint(a.id) : ""].filter(Boolean).join("\n");
            const icon = (
              <>
                <ConditionIcon id={a.id} />
                {atTable && <span className="text-xs text-fg">{a.label}</span>}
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
            </div>
          {c.rest ? (
            <span className="inline-flex items-center gap-1.5 self-start rounded-full border border-sky-600/40 bg-sky-500/10 px-2.5 py-1 text-xs text-fg [aside_&]:mx-3" title="Kann solange weder angreifen noch abwehren.">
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
                className="inline-flex items-center gap-1.5 self-start rounded-full border border-line px-2.5 py-1 text-xs font-medium text-fg transition hover:border-accent hover:text-accent disabled:opacity-50 [aside_&]:mx-3"
              >
                <BedDouble className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                Erholen
              </button>
            )
          )}
          </div>
        ))}

      {diceEnabled && runes.length > 0 && (
        <div className={`flex flex-wrap items-center gap-1.5 ${atTable ? "lg:justify-end" : ""}`}>
          {runes.map((r) => (
            <button
              key={r.boundId}
              type="button"
              onClick={() => rune(r.boundId)}
              disabled={r.active || resting === r.boundId}
              title={r.active ? "Die Rune wirkt schon." : `${r.masterName} macht alle Würfe von ${r.boundName} um 2 schwerer, bis ${r.boundName} wieder schreibt.`}
              className={atTable
                ? "inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-serif text-sm italic text-rose-500 transition hover:bg-surface-2 disabled:opacity-70 dark:text-rose-400"
                : "inline-flex items-center gap-1.5 rounded-full border border-rose-600/40 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-fg transition hover:border-rose-600 disabled:opacity-50"}
            >
              <Sparkles className="h-3 w-3" strokeWidth={2.25} aria-hidden />
              {r.active ? `Rune von ${r.boundName} wirkt` : `Rune von ${r.boundName} aktivieren`}
            </button>
          ))}
        </div>
      )}

      {/* Ort und Verfügbarkeit für jeden eigenen Charakter, auch ohne Zustand */}
      {atTable && !open && placeFor && placeChar && (
        <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-3 animate-[pop-in_0.14s_ease-out]">
          <div className="flex items-center gap-2">
            {own.length > 1 ? (
              <SearchSelect
                ariaLabel="Für wen"
                value={placeChar.id}
                placeholder="Charakter suchen …"
                className="min-w-0 flex-1 rounded-lg border border-line bg-app px-2.5 py-2 text-sm text-fg outline-none transition hover:border-accent focus-visible:border-accent"
                options={own.map((c) => ({ value: c.id, label: c.name, avatar: true, avatarUrl: c.avatarUrl }))}
                onChange={(id) => setPlaceFor(id)}
              />
            ) : (
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">{placeChar.name}</span>
            )}
            <button type="button" onClick={() => setPlaceFor(null)} aria-label="Schließen" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg">
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
          <Whereabouts
            key={placeChar.id}
            characterId={placeChar.id}
            own
            startOpen
            availability={placeChar.availability ?? null}
            location={placeChar.location ?? null}
            sceneLocation={sceneLocation}
          />
        </div>
      )}

      {!open && fallback && (
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${atTable ? "self-start lg:self-end" : "self-start"}`}>
          {atTable && !placeFor && (
            <button
              type="button"
              onClick={() => setPlaceFor(own.find((c) => c.id === selected)?.id ?? fallback.id)}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-serif text-sm italic text-muted transition hover:text-accent"
            >
              <MapPin className="h-3 w-3" strokeWidth={2.25} />
              Ort und Status
            </button>
          )}
          <button
            type="button"
            onClick={() => openFor(own.find((c) => c.id === selected)?.id ?? fallback.id)}
            className={atTable
              ? "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-serif text-sm italic text-muted transition hover:text-accent"
              : "inline-flex items-center gap-1 rounded-full border border-dashed border-line px-2.5 py-1 text-xs text-muted transition hover:border-accent hover:text-accent"}
          >
            <Plus className="h-3 w-3" strokeWidth={2.25} />
            Zustand
          </button>
        </div>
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
                <div role="tablist" aria-label="Art des Zustands" className="flex flex-wrap gap-1 rounded-lg bg-surface-2 p-1">
                  {CONDITION_GROUPS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      role="tab"
                      aria-selected={tab === g}
                      onClick={() => setTab(g)}
                      className={`shrink-0 rounded-md px-2 py-1 text-sm transition @min-[22rem]:px-3 @min-[22rem]:py-1.5 ${tab === g ? "bg-surface font-medium text-fg shadow-sm" : "text-muted hover:text-fg"}`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              )}
              {shown.length === 0 ? (
                <p className="px-2 py-3 text-center text-sm text-muted">Nichts gefunden.</p>
              ) : (
                <ul className="grid grid-cols-1 gap-0.5 @min-[19rem]:grid-cols-2">
                  {shown.map((c) => {
                    const has = chosen.conditions.find((x) => x.condition_id === c.id);
                    const locked = !!has && isLockedCondition(c.id);
                    // Wolfsgestalt: Lykanthropen erst ab Wut, Erregung oder Vollmond „Mittel“
                    const notYet = !has && c.id === WOLF_FORM && !canTakeWolfForm(chosen.nature?.race, chosen.conditions);
                    const hasLabel = has
                      ? locked
                        ? <Lock className="h-3.5 w-3.5" strokeWidth={2} aria-label={c.id === "rune" ? "Rune wirkt" : "nur Erholen"} />
                        : c.single
                          ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-label="aktiv" />
                          : <LevelDots step={CONDITION_LEVELS.findIndex((l) => l.id === has.level) + 1} />
                      : notYet
                        ? <Lock className="h-3.5 w-3.5" strokeWidth={2} aria-label="noch nicht" />
                        : null;
                    return (
                      <li key={c.id} className="min-w-0">
                        <button
                          type="button"
                          onClick={() => pickCondition(c.id)}
                          disabled={locked || notYet}
                          title={locked ? lockedHint(c.id) : notYet ? WOLF_FORM_HINT : undefined}
                          className="flex min-h-9 disabled:cursor-not-allowed disabled:opacity-60 w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-fg transition hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                        >
                          <ConditionIcon id={c.id} />
                          <span className="min-w-0 flex-1">
                            <span className="block">{c.label}</span>
                            {q && <span className="block truncate text-xs text-muted">{c.group}</span>}
                          </span>
                          {hasLabel && <span className="flex shrink-0 items-center text-fg-soft">{hasLabel}</span>}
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

// Ab der Computerbreite (lg) sieht der Spieltisch anders aus als in der Handy-Schublade
const WIDE = "(min-width: 1024px)";
function subscribeWide(onChange: () => void) {
  const m = window.matchMedia(WIDE);
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
}
function readWide() {
  return window.matchMedia(WIDE).matches;
}

