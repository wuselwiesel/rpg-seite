// Zustände eines Charakters (z. B. „Betrunken“). Sie bleiben am Charakter, bis man sie entfernt; mehrere gleichzeitig sind möglich.
// Jeder Zustand wirkt gezielt auf Attribute: manche werden schwerer, manche leichter. Talente ergeben sich als
// Durchschnitt ihrer beiden Attribute. Alle Regeln stehen nur hier.

import { ATTR_TABLE } from "@/lib/charakterbogen-stats";
import type { TalentDef } from "@/lib/talents";
import { BOTH_CRAVINGS, cravingModifier, type NatureState } from "@/lib/nature-stages";

export const CONDITION_LEVELS = [
  { id: "leicht", label: "Leicht" },
  { id: "mittel", label: "Mittel" },
  { id: "stark", label: "Stark" },
  { id: "sehr_stark", label: "Sehr stark" },
];

// Je Stufe: so viel schwerer bzw. leichter wird die Probe auf ein betroffenes Attribut
const HARDER = 2;
const EASIER = 1;
// Ohne Attribut oder Talent (frei eingetippter Wert) zählt jeder Zustand pauschal so viel je Stufe
const FREE = 2;

export type DiceCondition = {
  id: string;
  label: string;
  group: string;
  // Attribute, die schwerer bzw. leichter werden
  harder: string[];
  easier: string[];
  // Vorteil: ohne Attribut zählt er dazu statt abzuziehen
  advantage: boolean;
  // Ohne Stufen (gespeichert als „leicht“, angezeigt nur mit Namen), z. B. Kampfunfähig
  single?: boolean;
  // Zusätzlicher Hinweis in der Auswahl
  note?: string;
  // Nur für diese Naturen wählbar (Bloodlines-Kampf); fehlt es, für alle
  natures?: string[];
  // Kann man nicht selbst setzen (setzt z. B. der Meister)
  auto?: boolean;
};

const ALL_ATTRS = ATTR_TABLE.map((a) => a.name);
const SELF_CONTROL = "Selbstbeherrschung";

const condition = (group: string, id: string, label: string, harder: string[], easier: string[] = [], advantage = false): DiceCondition => ({ id, label, group, harder, easier, advantage });

export const DICE_CONDITIONS: DiceCondition[] = [
  condition("Rausch", "betrunken", "Betrunken", ["Gewandtheit", "Fingerfertigkeit", "Intuition", "Selbstbeherrschung", "Intelligenz"], ["Mut"]),
  condition("Rausch", "high", "High", ["Intelligenz", "Fingerfertigkeit", "Selbstbeherrschung"], ["Intuition"]),
  condition("Körper", "verletzt", "Verletzt", ["Gewandtheit", "Körperkraft", "Konstitution"]),
  condition("Körper", "erschoepft", "Erschöpft", ["Konstitution", "Intelligenz", "Gewandtheit"]),
  condition("Körper", "krank", "Krank", ["Konstitution", "Körperkraft", "Intelligenz"]),
  condition("Körper", "verkatert", "Verkatert", ["Intelligenz", "Konstitution", "Selbstbeherrschung"]),
  condition("Körper", "vergiftet", "Vergiftet", ["Konstitution", "Körperkraft", "Gewandtheit", "Fingerfertigkeit"]),
  // Kampfunfähig (Kampf, lib/combat.ts): am Boden; Würfe außer Selbstbeherrschung gehen nicht (prüft der Server)
  { ...condition("Körper", "kampfunfaehig", "Kampfunfähig", []), single: true, note: "Am Boden: Würfe gehen nur noch auf Selbstbeherrschung." },
  condition("Körper", "unterkuehlt", "Unterkühlt", ["Fingerfertigkeit", "Gewandtheit", "Körperkraft"]),
  condition("Kopf und Gefühle", "ausnahmezustand", "Emotionaler Ausnahmezustand", ["Selbstbeherrschung", "Intelligenz"], ["Mut"]),
  condition("Kopf und Gefühle", "panik", "Panik", ["Selbstbeherrschung", "Intelligenz", "Mut", "Fingerfertigkeit"], ["Gewandtheit"]),
  condition("Kopf und Gefühle", "wut", "Wut", ["Selbstbeherrschung", "Intelligenz", "Charisma"], ["Körperkraft", "Mut"]),
  condition("Kopf und Gefühle", "schock", "Unter Schock", ["Intelligenz", "Intuition", "Gewandtheit", "Charisma"]),
  condition("Kopf und Gefühle", "erregung", "Erregung", ["Selbstbeherrschung", "Intelligenz"], ["Mut"]),
  condition("Kopf und Gefühle", "verliebt", "Abgelenkt", ["Intelligenz", "Selbstbeherrschung"], ["Charisma", "Mut"]),
  condition("Übernatürlich", "blutdurst", "Blutdurst", ["Selbstbeherrschung", "Intelligenz", "Charisma"], ["Körperkraft", "Gewandtheit"]),
  condition("Übernatürlich", "vollmond", "Vollmond", ["Selbstbeherrschung", "Intelligenz"], ["Körperkraft", "Intuition"]),
  condition("Übernatürlich", "verflucht", "Verflucht", ["Glück", "Intuition", "Mut"]),
  condition("Übernatürlich", "manipuliert", "Manipuliert", ["Selbstbeherrschung", "Intuition", "Intelligenz"]),
  condition("Übernatürlich", "geschwaecht", "Geschwächt", ["Körperkraft", "Konstitution", "Gewandtheit"]),
  // Bloodlines-Kampf (lib/combat.ts): Wolfsgestalt wirkt nur im Kampf; die Rune setzt der Meister eines Gebundenen
  { ...condition("Übernatürlich", "wolfsgestalt", "Wolfsgestalt", []), single: true, natures: ["bllyk", "blhybrid"], note: "Nahkampf und Biss +2, Treffer eine Stufe mehr; kein Sprechen, keine Waffen." },
  { ...condition("Übernatürlich", "rune", "Rune", ALL_ATTRS), single: true, natures: ["blgeb"], auto: true, note: "Vom Meister aktiviert: alle Würfe um 2 schwerer, bis zum nächsten eigenen Beitrag." },
  condition("Vorteil", "adrenalin", "Adrenalin", ["Fingerfertigkeit", "Intelligenz"], ["Mut", "Körperkraft", "Gewandtheit"], true),
  condition("Vorteil", "ausgeruht", "Ausgeruht", [], ALL_ATTRS, true),
];

export const CONDITION_GROUPS: string[] = [...new Set(DICE_CONDITIONS.map((c) => c.group))];

// Gespeicherter Zustand eines Charakters (Zeile in character_conditions)
export type StoredCondition = { condition_id: string; level: string };

export type ActiveCondition = DiceCondition & { levelId: string; levelLabel: string; step: number };

// Noch nicht neu geladene eigene Änderungen auf die geladenen Zeilen legen (Stufe null = entfernt)
export function applyConditionChanges(rows: StoredCondition[], changes: Record<string, string | null>): StoredCondition[] {
  const out = rows.filter((r) => !Object.hasOwn(changes, r.condition_id));
  for (const [condition_id, level] of Object.entries(changes)) if (level !== null) out.push({ condition_id, level });
  return out;
}

// Gespeicherte Zeilen zu lesbaren Zuständen, in der Reihenfolge der Liste oben; Unbekanntes fällt weg.
export function activeConditions(rows: StoredCondition[]): ActiveCondition[] {
  return DICE_CONDITIONS.flatMap((c) => {
    const row = rows.find((r) => r.condition_id === c.id);
    const index = row ? CONDITION_LEVELS.findIndex((l) => l.id === row.level) : -1;
    return index < 0 ? [] : [{ ...c, levelId: CONDITION_LEVELS[index].id, levelLabel: CONDITION_LEVELS[index].label, step: index + 1 }];
  });
}

export const isCondition = (id: string, levelId: string): boolean => activeConditions([{ condition_id: id, level: levelId }]).length === 1;

// Text am Wurf: „Betrunken (stark), Verletzt (leicht)“; ohne Zustände null.
export function conditionText(rows: StoredCondition[]): string | null {
  return activeConditions(rows).map((c) => (c.single ? c.label : `${c.label} (${c.levelLabel.toLowerCase()})`)).join(", ") || null;
}

// Zu welchen Attributen gehört ein gewürfelter Wert? Attribut: es selbst; Talent: seine beiden; sonst null (frei).
export function attrsForStat(statName: string | null | undefined, talents: TalentDef[]): string[] | null {
  if (!statName) return null;
  if (ALL_ATTRS.includes(statName)) return [statName];
  const talent = talents.find((t) => t.name === statName);
  return talent ? talent.attrs.map((code) => ATTR_TABLE.find((a) => a.code === code)?.name ?? code) : null;
}

// Was alle Zustände zusammen an einer Probe ändern (positiv = leichter). attrs null: frei eingetippter Wert.
export function rollModifier(rows: StoredCondition[], attrs: string[] | null, nature?: NatureState | null): number {
  const active = activeConditions(rows);
  // Vollmond beim Werwolf, Blutdurst beim Vampir (beim Hybrid beide): die Selbstbeherrschung richtet sich nach Status und Rang.
  // Mehrere davon zugleich: der stärkere zählt, dazu BOTH_CRAVINGS
  const cravings = active.flatMap((c) => {
    const v = cravingModifier(c.id, c.step, nature);
    return v === null ? [] : [v];
  });
  const craving = cravings.length ? Math.min(...cravings) - (cravings.length > 1 ? BOTH_CRAVINGS : 0) : null;
  const total = active.reduce((sum, c) => {
    if (!attrs) return sum + (c.advantage ? FREE : -FREE) * c.step;
    const own = cravingModifier(c.id, c.step, nature) !== null;
    return sum + attrs.reduce((s, a) => s + (a === SELF_CONTROL && own ? 0 : c.harder.includes(a) ? -HARDER * c.step : c.easier.includes(a) ? EASIER * c.step : 0), 0);
  }, 0) + (attrs && craving !== null ? attrs.filter((a) => a === SELF_CONTROL).length * craving : 0);
  // Durchschnitt der Attribute, halbe Werte weg von null (nie „−0“)
  const average = total / (attrs?.length || 1);
  return Math.sign(average) * Math.round(Math.abs(average)) || 0;
}

// Beschreibung für die Auswahl: „Schwerer: Gewandtheit −2, … Leichter: Mut +1“
export function effectLines(id: string, levelId: string, nature?: NatureState | null): string[] {
  const [c] = activeConditions([{ condition_id: id, level: levelId }]);
  if (!c) return [];
  const lines: string[] = [];
  const craving = cravingModifier(c.id, c.step, nature);
  const harder = craving === null ? c.harder : c.harder.filter((a) => a !== SELF_CONTROL);
  if (craving !== null && craving < 0) lines.push(`Schwerer (${formatModifier(craving)}): ${SELF_CONTROL}`);
  if (harder.length) lines.push(`Schwerer (${formatModifier(-HARDER * c.step)}): ${harder.join(", ")}`);
  if (c.easier.length) lines.push(`Leichter (${formatModifier(EASIER * c.step)}): ${c.easier.length === ALL_ATTRS.length ? "alle Attribute" : c.easier.join(", ")}`);
  if (c.note) lines.push(c.note);
  return lines;
}

// +4, −6 (mit echtem Minuszeichen), ±0
export const formatModifier = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "±0");

// Wird im Browser ausgelöst, wenn sich Zustände geändert haben (das Würfelformular lädt dann neu)
export const CONDITIONS_EVENT = "wortwinkel:conditions-change";
