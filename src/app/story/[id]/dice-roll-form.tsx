"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Clover, Dices } from "lucide-react";
import { CombatStat, NumberBadge } from "@/components/combat-stat";
import { highlightEntries } from "@/lib/scene-quote";
import { createDiceRoll, type CombatPreview, type DiceRollState } from "../actions";
import { backgroundRead } from "@/lib/background-read";
import { parseSheetUrl, fetchPublicSheet } from "@/lib/charakterbogen";
import { DEFAULT_TALENTS, parseTalentConfig, type TalentDef } from "@/lib/talents";
import { getStatOptions, luckPointsFromGl, type StatOption } from "@/lib/charakterbogen-stats";
import { magicMax, normalizeSheet, type SheetData } from "@/lib/sheet-rules";
import { DEFAULT_NATURES, natureHasMagic, parseNatureConfig } from "@/lib/natures";
import { SPELL_PREFIX, exhaustedModifier, spellOptions, spellRoll } from "@/lib/spell-roll";
import { EXHAUSTED_PENALTY, powerLeft } from "@/lib/magic";
import { natureStateOf, type NatureState } from "@/lib/nature-stages";
import { canBite, hasCombat, isAttackTalent, rollSpecialFor } from "@/lib/combat";
import { isMaskKey } from "@/lib/scene-mask";
import { HealthMeter } from "@/components/health-meter";
import { attrsForStat, CONDITIONS_EVENT, conditionText, formatModifier, rollModifier, type StoredCondition } from "@/lib/dice-conditions";
import { createClient } from "@/lib/supabase/client";
import type { Character } from "@/lib/types";
import { SearchSelect } from "@/components/search-select";
import { BranchField } from "./scene-branches";
import { StatPicker, type PickerItem } from "./stat-picker";

const DICE_SIZES = [4, 6, 8, 10, 12, 20, 100];
const INITIAL_STATE: DiceRollState = { error: null, luckRemaining: null };

function CloverRow({ remaining }: { remaining: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" title={`${remaining} Glückspunkt${remaining === 1 ? "" : "e"} übrig`}>
      {Array.from({ length: remaining }, (_, i) => (
        <Clover key={i} className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={2} />
      ))}
      {remaining === 0 && <span className="text-xs text-muted">0</span>}
    </span>
  );
}

export function DiceRollForm({
  storyPostId,
  worldId,
  sheetUrl,
  targets,
  writerId,
  onTyping,
  luck,
  luckKey,
}: {
  storyPostId: string;
  worldId: string;
  sheetUrl?: string | null;
  targets: Character[];
  writerId: string;
  onTyping?: () => void;
  // Offene Glückspunkte (unter dem Würfeln-Knopf); luckKey ändert sich, wenn einer eingesetzt wurde
  luck?: React.ReactNode;
  luckKey?: string;
}) {
  const action = createDiceRoll.bind(null, storyPostId, worldId);
  const [state, formAction, pending] = useActionState(action, INITIAL_STATE);
  const [label, setLabel] = useState("");
  const [statName, setStatName] = useState("");
  const [value, setValue] = useState("");
  // Zustände des Charakters und die Talente der Welt: nur zum Anzeigen, gerechnet wird auf dem Server
  const [conditions, setConditions] = useState<StoredCondition[]>([]);
  const [talents, setTalents] = useState<TalentDef[]>(DEFAULT_TALENTS);
  const [nature, setNature] = useState<NatureState | null>(null);
  const [die, setDie] = useState(20);
  const [target, setTarget] = useState("");
  // Kampf-Besonderheit als Häkchen: Pflock oder Feuer (Waffenkampf), Jagdgesicht (Charisma des Blutadels); nur mit Ziel
  const [specialOn, setSpecialOn] = useState(false);
  const [statOptions, setStatOptions] = useState<StatOption[]>([]);
  // Bogen einer Hexe (sonst null): für die Zauber in der Auswahl; sheetVersion lädt ihn nach einem Wurf neu (die Kraft sinkt)
  const [magicSheet, setMagicSheet] = useState<SheetData | null>(null);
  // Kampf: Angriffswerte und, mit Ziel, Abwehr, Härte und Trefferchance (rechnet der Server)
  const [combat, setCombat] = useState<CombatPreview | null>(null);
  const [sheetVersion, setSheetVersion] = useState(0);
  const wasPending = useRef(false);

  const [luckRemaining, setLuckRemaining] = useState<number | null>(null);
  const spellList = magicSheet ? spellOptions(magicSheet) : [];
  const pickerItems: PickerItem[] = [
    // Angriffstalente stehen unter „Kampf“ (mit Hinweis, dass ein Ziel dazugehört)
    ...statOptions.filter((o) => o.name !== "Biss" || canBite(nature?.race)).map((o): PickerItem =>
      o.category === "Talent" && isAttackTalent(o.name)
        ? { name: o.name, label: o.name, value: combat?.values[o.name] ?? o.value, kind: "Kampf", sub: "Angriffswert + W100, unten das Ziel wählen" }
        : { name: o.name, label: o.name, value: o.value, kind: o.category },
    ),
    ...spellList.map((o): PickerItem => ({ name: o.name, label: o.name.replace(SPELL_PREFIX, ""), value: o.value, kind: "Zauber", sub: `Stufe ${o.level} · ${o.cost} Kraft` })),
  ];
  const stateText = conditionText(conditions);
  const spellInfo = magicSheet && statName ? spellRoll(magicSheet, statName) : null;
  const specialKind = target ? rollSpecialFor(statName, nature?.race) : null;
  // Angriff: es muss immer ein Charakter gewählt sein, den er trifft
  const isAttack = value !== "" && isAttackTalent(statName);
  const missingTarget = isAttack && (!target || isMaskKey(target));
  const special = specialOn && specialKind ? specialKind : null;
  const stateModifier = rollModifier(conditions, spellInfo?.attrs ?? attrsForStat(statName, talents), nature);
  const exhausted = magicSheet !== null && !spellInfo && value !== "" && exhaustedModifier(magicSheet) !== 0;
  const tooLittlePower = spellInfo !== null && spellInfo.left < spellInfo.cost;
  // Verbleibende Magiekraft der Hexe (immer sichtbar, sinkt mit jedem Zauber)
  const powerMax = magicSheet ? magicMax(magicSheet) : 0;
  const powerNow = magicSheet ? powerLeft(magicSheet.magic.used, powerMax) : 0;
  const glueckOption = statOptions.find((o) => o.category === "Attribut" && o.name === "Glück");
  // Anzahl der Glückspunkte pro Szene (nicht der Glück-Wert selbst).
  const luckMax = glueckOption ? luckPointsFromGl(glueckOption.base ?? glueckOption.value) : 0;

  // Werte aus dem ChaBo des Charakters; gibt es keinen, aus dem alten Charakterbogen (öffentlicher Link).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await createClient().from("character_sheets").select("data").eq("character_id", writerId).maybeSingle<{ data: unknown }>();
        if (cancelled) return;
        if (data) {
          const { data: world } = await createClient().from("worlds").select("talent_config, nature_config").eq("id", worldId).maybeSingle<{ talent_config: unknown; nature_config: unknown }>();
          if (cancelled) return;
          const natures = world?.nature_config != null ? parseNatureConfig(world.nature_config) : DEFAULT_NATURES;
          const sheet = normalizeSheet(data.data, world?.talent_config ? parseTalentConfig(world.talent_config) : undefined, natures);
          setStatOptions(getStatOptions(sheet));
          setMagicSheet(natureHasMagic(natures, sheet.race) ? sheet : null);
          return;
        }
        const ref = sheetUrl ? parseSheetUrl(sheetUrl) : null;
        setMagicSheet(null);
        if (!ref) {
          setStatOptions([]);
          return;
        }
        const sheet = await fetchPublicSheet(ref);
        if (!cancelled) setStatOptions(sheet ? getStatOptions(sheet.data) : []);
      } catch {
        // Ohne Bogen kann man trotzdem würfeln (ohne Wert).
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sheetUrl, writerId, worldId, sheetVersion]);

  // Kampfwerte laden, neu bei anderem Ziel, Pflock oder geänderten Zuständen
  const fights = hasCombat(talents);
  useEffect(() => {
    if (!fights) return;
    let cancelled = false;
    const load = () =>
      backgroundRead("combatPreview", storyPostId, writerId, target || null, specialOn).then((preview) => {
        if (!cancelled) setCombat(preview);
      });
    void load();
    window.addEventListener(CONDITIONS_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(CONDITIONS_EVENT, load);
    };
  }, [fights, storyPostId, writerId, target, specialOn, state]);

  // Zustände laden, auch nach jeder Änderung über dem Schreibfeld
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const supabase = createClient();
      const [{ data: rows }, { data: world }, { data: sheet }] = await Promise.all([
        supabase.from("character_conditions").select("condition_id, level").eq("character_id", writerId).returns<StoredCondition[]>(),
        supabase.from("worlds").select("talent_config").eq("id", worldId).maybeSingle<{ talent_config: unknown }>(),
        supabase.from("character_sheets").select("data").eq("character_id", writerId).maybeSingle<{ data: unknown }>(),
      ]);
      if (cancelled) return;
      setConditions(rows ?? []);
      setNature(natureStateOf(sheet?.data));
      setTalents(world?.talent_config ? parseTalentConfig(world.talent_config) : DEFAULT_TALENTS);
    };
    void load();
    window.addEventListener(CONDITIONS_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(CONDITIONS_EVENT, load);
    };
  }, [writerId, worldId]);

  // Vor dem ersten Wurf schon anzeigen, wie viele Glückspunkte in dieser Szene noch übrig sind.
  useEffect(() => {
    if (!glueckOption || luckMax <= 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Rücksetzen, wenn die Glücks-Option entfällt; die Abfrage darunter ist asynchron
      setLuckRemaining(null);
      return;
    }
    let cancelled = false;
    backgroundRead("luckPoints", storyPostId, writerId, luckMax).then((remaining) => {
      if (!cancelled) setLuckRemaining(remaining);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyPostId, writerId, luckMax, luckKey]);

  // Nach dem Würfeln zum neuen Eintrag springen und ihn hervorheben
  useEffect(() => {
    if (state.entryId) highlightEntries([state.entryId]);
  }, [state.entryId]);

  useEffect(() => {
    if (wasPending.current && !pending && !state.error) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- gehört zum Abschluss der Server-Action (siehe oben)
      if (state.luckRemaining !== null) setLuckRemaining(state.luckRemaining);
      setLabel("");
      setStatName("");
      setValue("");
      setTarget("");
      setSpecialOn(false);
      // Nach einem Zauber ist die Magiekraft gesunken: Bogen neu laden
      if (spellInfo) setSheetVersion((v) => v + 1);
    }
    wasPending.current = pending;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, state]);

  return (
    <form action={formAction} className="flex flex-col gap-3 rounded-xl bg-surface-2 p-4">
      <input type="hidden" name="character_id" value={writerId} />
      <BranchField />
      {glueckOption && luckMax > 0 && <input type="hidden" name="luck_max" value={luckMax} />}

      {magicSheet && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted" role="group" aria-label={`Magiekraft ${powerNow} von ${powerMax}`}>
          Magiekraft:
          <span className="inline-flex items-center gap-1" aria-hidden>
            {Array.from({ length: powerMax }, (_, i) => (
              <span key={i} className={`h-3 w-3 rounded-full border-2 border-accent ${i < powerNow ? "bg-accent" : ""}`} />
            ))}
          </span>
          <span className={powerNow === 0 ? "font-medium text-red-600 dark:text-red-400" : "text-fg-soft"}>
            {powerNow} von {powerMax}
            {powerNow === 0 ? " · ausgelaugt" : ""}
          </span>
        </p>
      )}

      {hasCombat(talents) && (
        <p>
          <HealthMeter conditions={conditions} />
        </p>
      )}

      {luckRemaining !== null && (
        <p className="flex items-center gap-2 text-xs text-muted">
          Glückspunkte in dieser Szene: <CloverRow remaining={luckRemaining} />
        </p>
      )}

      <label className="flex flex-col gap-1 text-sm text-fg-soft">
        Worauf würfelst du?
        <input
          type="text"
          name="label"
          value={label}
          onChange={(e) => {
            setLabel(e.target.value);
            onTyping?.();
          }}
          required
          placeholder="z. B. Überzeugen, Klettern, Wahrnehmung..."
          className="rounded-md border border-line bg-app px-3 py-2 text-fg outline-none focus:border-accent"
        />
      </label>

      <StatPicker
        items={pickerItems}
        selected={statName}
        onPick={(item) => {
          setValue(String(item.value));
          setStatName(item.name);
          // Selbst Getipptes bleibt; ein vorher übernommener Name wird mitgewechselt
          setLabel((current) => (!current || pickerItems.some((i) => i.label === current) ? item.label : current));
        }}
        onClear={() => {
          setStatName("");
          setValue("");
        }}
      />

      {statName && (
        <input type="hidden" name="stat_name" value={statName} />
      )}
      {/* Der Wert kommt nur aus dem Charakterbogen; ohne Auswahl ist es ein einfacher Wurf ohne Erfolg/Misserfolg */}
      {value !== "" && <input type="hidden" name="value" value={value} />}
      {isAttack && <input type="hidden" name="die" value={100} />}
      {isAttack && combat && (
        <div className="-mt-1 flex flex-col gap-2 rounded-lg border border-line bg-surface px-3 py-2.5 text-sm text-fg-soft" role="status">
          <p className="flex flex-wrap items-center gap-1.5">
            <CombatStat kind="angriff" value={`W100 + ${combat.values[statName]}`} />
            {combat.target && (
              <>
                <span className="text-xs text-muted">gegen</span>
                <CombatStat kind="abwehr" value={combat.target.defense} />
                {combat.target.hardness > 0 && !(special === "pflock") && <CombatStat kind="haerte" value={combat.target.hardness} />}
              </>
            )}
          </p>
          {combat.target && (
            <>
              <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${combat.target.chance[statName]}%` }} />
              </div>
              <p className="text-xs">
                Chance zu verletzen: <NumberBadge>{combat.target.chance[statName]} %</NumberBadge>
                {stateText ? ` (Zustände eingerechnet: ${stateText})` : ""}
              </p>
            </>
          )}
        </div>
      )}
      <div className={isAttack ? "hidden" : "flex gap-3"}>
        <label className="flex w-24 flex-col gap-1 text-sm text-fg-soft">
          Würfel
          <select
            name={isAttack ? undefined : "die"}
            value={die}
            onChange={(e) => setDie(Number(e.target.value))}
            className="rounded-md border border-line bg-app px-3 py-2 text-fg outline-none focus:border-accent"
          >
            {DICE_SIZES.map((d) => (
              <option key={d} value={d}>
                W{d}
              </option>
            ))}
          </select>
        </label>
      </div>
      {spellInfo && (
        <p className={`-mt-1 rounded-lg border px-3 py-2 text-xs ${tooLittlePower ? "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300" : "border-line bg-surface text-fg-soft"}`}>
          Magiekraft: {spellInfo.left} von {spellInfo.max}. „{spellInfo.spell.name}“ kostet {spellInfo.cost}.
          <span className="mt-0.5 block font-medium text-fg">{tooLittlePower ? "Zu wenig Kraft für diesen Zauber." : `${spellInfo.penalty === 0 ? "Keine Erschwernis aus Stufe und Erfahrung." : `${formatModifier(spellInfo.penalty)} auf diese Probe (Stufe und Erfahrung).`}`}</span>
          {spellInfo.price && <span className="mt-0.5 block">Dieser Zauber verlangt einen Preis. Welcher, wird beim Wurf zufällig bestimmt und steht im Eintrag (bei Misserfolg etwas härter).</span>}
        </p>
      )}
      {exhausted && !isAttack && (
        <p className="-mt-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-fg-soft">
          Ausgelaugt (keine Magiekraft mehr): <span className="font-medium text-fg">{formatModifier(EXHAUSTED_PENALTY)} auf diese Probe</span>
        </p>
      )}
      {value !== "" && !isAttack && stateText && (
        <p className="-mt-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-fg-soft">
          Zustände: {stateText}
          <span className="mt-0.5 block font-medium text-fg">{stateModifier === 0 ? "Ändert an dieser Probe nichts." : `${formatModifier(stateModifier)} auf diese Probe`}</span>
        </p>
      )}

      {targets.length > 0 && (
        <label className="flex flex-col gap-1 text-sm text-fg-soft">
          {isAttack ? "Wen trifft der Angriff?" : "Gegen wen? (optional)"}
          <SearchSelect
            name="target_character_id"
            value={target}
            onChange={setTarget}
            ariaLabel="Gegen wen"
            placeholder="Charakter suchen …"
            emptyOption={isAttack ? "Charakter wählen …" : "Niemanden – nur für dich"}
            className="rounded-md border border-line bg-app px-3 py-2 text-fg outline-none focus:border-accent"
            options={targets.map((c) => ({ value: c.id, label: c.name, avatar: true, avatarUrl: c.avatar_url }))}
          />
        </label>
      )}

      {specialKind && (
        <label className="-mt-1 flex items-start gap-2 text-sm text-fg-soft">
          <input type="checkbox" checked={specialOn} onChange={(e) => setSpecialOn(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" />
          <span>
            {specialKind === "pflock" ? "Mit Pflock oder Feuer" : "Jagdgesicht zeigen (Drohung)"}
            <span className="block text-xs text-muted">
              {specialKind === "pflock" ? "Gegen Vampire: +40 auf den Angriff, und ihre Härte zählt nicht." : "Gelingt es, greift dich das Ziel mit −10 an, bis es selbst wieder schreibt."}
            </span>
          </span>
        </label>
      )}
      {special && <input type="hidden" name="combat_special" value={special} />}

      {missingTarget && (
        <p className="-mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">
          {targets.length > 0 ? "Ein Angriff trifft immer jemanden: Wähle oben einen Charakter." : "Ein Angriff braucht ein Ziel, aber in dieser Szene ist noch kein anderer Charakter."}
        </p>
      )}

      {state.error && <p className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}

      <button
        type="submit"
        disabled={pending || tooLittlePower || missingTarget}
        className="flex items-center gap-2 self-start rounded-md bg-accent-strong px-4 py-1.5 text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50"
      >
        <Dices className="h-4 w-4" strokeWidth={2} />
        {pending ? "Würfle..." : "Würfeln"}
      </button>

      {luck}
    </form>
  );
}
