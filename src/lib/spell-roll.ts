// Zauberwurf: welcher Wert, welche Erschwernis, was kostet er. Server und Formular rechnen mit denselben Zahlen.
import { ATTR_TABLE } from "@/lib/charakterbogen-stats";
import { EXHAUSTED_PENALTY, branchOf, isExhausted, powerLeft, spellCost, spellHasPrice, spellPenalty, type Spell } from "@/lib/magic";
import { magicStatusBonus } from "@/lib/nature-stages";
import { magicBranchValue, magicMax, type SheetData } from "@/lib/sheet-rules";

// Zauber stehen in der Werte-Auswahl als „Zauber: Name“
export const SPELL_PREFIX = "Zauber: ";
export const isSpellStat = (statName: string | null | undefined): statName is string => Boolean(statName?.startsWith(SPELL_PREFIX));
export const spellStatName = (spell: Pick<Spell, "name">): string => SPELL_PREFIX + (spell.name.trim() || "Zauber");

export type SpellRoll = {
  spell: Spell;
  // Wert des Zweigs (höchstens 19)
  value: number;
  // Erschwernis aus der Stufe plus Zugabe der Erfahrung (negativ = schwerer)
  penalty: number;
  cost: number;
  left: number;
  max: number;
  price: boolean;
  // Attribute des Zweigs, auf die Zustände wie „Betrunken“ wirken
  attrs: string[];
};

const attrName = (code: string) => ATTR_TABLE.find((a) => a.code === code)?.name ?? code;

// Der Zauber zu „Zauber: Name“ (bei gleichen Namen der erste), samt Zahlen; null, wenn es ihn nicht gibt oder der Zweig noch keinen Wert hat
export function spellRoll(data: SheetData, statName: string): SpellRoll | null {
  if (!isSpellStat(statName)) return null;
  const spell = data.magic.spells.find((s) => spellStatName(s) === statName);
  const branch = spell ? branchOf(spell.branch) : null;
  if (!spell || !branch) return null;
  const value = magicBranchValue(data, spell.branch);
  if (value == null) return null;
  const max = magicMax(data);
  return {
    spell,
    value,
    penalty: spellPenalty(spell.level) + magicStatusBonus({ race: data.race, status: data.natureStatus }).spell,
    cost: spellCost(spell.level),
    left: powerLeft(data.magic.used, max),
    max,
    price: spellHasPrice(spell.level, spell.branch),
    attrs: branch.attrs.map(attrName),
  };
}

// Alle Zauber des Bogens als wählbare Werte (gleiche Namen nur einmal)
export function spellOptions(data: SheetData): { name: string; value: number; level: number; cost: number }[] {
  const seen = new Set<string>();
  return data.magic.spells.flatMap((s) => {
    const name = spellStatName(s);
    if (seen.has(name)) return [];
    seen.add(name);
    const r = spellRoll(data, name);
    return r ? [{ name, value: r.value, level: s.level, cost: r.cost }] : [];
  });
}

// Bei 0 Kraft sind alle anderen Würfe schwerer
export const exhaustedModifier = (data: SheetData): number => (isExhausted(data.magic.used, magicMax(data)) ? EXHAUSTED_PENALTY : 0);
