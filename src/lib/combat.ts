// Kampf (Bloodlines, docs/vorschlag-bloodlines.md): Angriff mit einem Kampftalent gegen einen Charakter. Nur wer angreift, würfelt
// (W100 + Angriff gegen die feste Abwehr des Ziels, abzüglich seiner Härte); der Treffer steht sofort fest. Schaden über den Zustand
// „Verletzt“ (keine Lebenspunkte), Rückzug beendet den Kampf. Gilt in jeder Welt, deren Talentliste die Kampftalente enthält.
// Alle Zahlen stehen nur hier; der Server rechnet, die Oberfläche zeigt nur an.
import { STAGED_NATURES } from "@/lib/nature-stages";
import type { TalentDef } from "@/lib/talents";

// Die vier Talente, die eine Welt für den Kampf in ihre Talentliste aufnimmt
export const COMBAT_TALENTS: TalentDef[] = [
  { name: "Nahkampf", attrs: ["KK", "MU"] },
  { name: "Waffenkampf", attrs: ["GE", "FF"] },
  { name: "Ausweichen", attrs: ["GE", "IN"] },
  { name: "Biss", attrs: ["KK", "GE"] },
];

export const isCombatTalent = (name: string): boolean => COMBAT_TALENTS.some((t) => t.name === name);
export const DODGE_TALENT = "Ausweichen";

// Mit diesen Talenten greift man an (Ausweichen ist nur Abwehr)
export const ATTACK_TALENTS = ["Nahkampf", "Waffenkampf", "Biss"];
export const isAttackTalent = (statName: string | null | undefined): boolean => !!statName && ATTACK_TALENTS.includes(statName);

// Übernatürliche Wesen: dürfen beißen und richten gegen Menschen und Halbsterbliche mehr an
const SUPERNATURAL = new Set(["blungeb", "blgeb", "bladel", "bllyk", "blhybrid", "werwolf", "vampir", "hybrid"]);
// Vampire (für Pflock und Feuer, Hybridgift) und wer beim Biss trinkt (Vampire und Hybride)
const VAMPIRES = new Set(["blungeb", "blgeb", "bladel", "vampir"]);
export const isVampire = (race: string | null | undefined): boolean => VAMPIRES.has(race ?? "");
export const drinksBlood = (race: string | null | undefined): boolean => isVampire(race) || race === "blhybrid" || race === "hybrid";
export const canBite = (race: string | null | undefined): boolean => SUPERNATURAL.has(race ?? "");

// ---- Kampfwerte (Angriff, Abwehr, Härte) ----
// Angriff = 2 × Talent + Stärke + Wesen + Rang + Alter + Bindung; Abwehr = 50 + 2 × Ausweichen + Wesen + Rang + Alter + Bindung.
// Härte wird vom Überschuss über der Abwehr abgezogen. Blutadel ist sehr mächtig, Hybride noch mächtiger.
export type Fighter = {
  race: string;
  status: string;
  // Bei Gebundenen die Macht des Meisters: haupt, patron, adel oder abtruennig
  rank: string;
  // Körperkraft aus dem Bogen (null = noch nicht eingetragen)
  strength: number | null;
  // So viele Gebundene haben diesen Charakter als Meister
  bound: number;
};
export type CombatPart = { label: string; value: number };
export type CombatValue = { total: number; parts: CombatPart[] };

const BEINGS: Record<string, { bonus: number; hardness: number }> = {
  blmensch: { bonus: 0, hardness: 0 },
  blhalb: { bonus: 10, hardness: 5 },
  blungeb: { bonus: 25, hardness: 10 },
  blgeb: { bonus: 30, hardness: 25 },
  bllyk: { bonus: 40, hardness: 20 },
  bladel: { bonus: 60, hardness: 30 },
  blhybrid: { bonus: 90, hardness: 40 },
  // Naturen aus Pinewood, falls eine Welt sie mit Kampftalenten führt
  vampir: { bonus: 25, hardness: 10 },
  werwolf: { bonus: 40, hardness: 20 },
  hybrid: { bonus: 90, hardness: 40 },
};
const RANK_BONUS: Record<string, Record<string, number>> = {
  bladel: { haupt: 15, patron: 10, zeremonie: 5 },
  blgeb: { haupt: 15, patron: 10, adel: 5 },
  bllyk: { fuehrer: 10, rudel: 5 },
  blungeb: { soeldner: 5 },
  werwolf: { alpha: 10, beta: 5 },
  vampir: { oberhaupt: 10, mitglied: 5 },
  hybrid: { erschaffer: 10 },
};
// Ein Haupt des Hauses steckt noch etwas mehr weg
const HEAD_HARDNESS = 5;
export const DEFENSE_BASE = 50;
export const BOUND_PER = 3;
export const BOUND_MAX = 9;
export const boundBonus = (bound: number): number => Math.min(BOUND_MAX, Math.max(0, bound) * BOUND_PER);
// Die Macht des Meisters folgt aus seinem Rang im Blutadel
export const masterPower = (masterRank: string | null | undefined): "haupt" | "patron" | "adel" => (masterRank === "haupt" || masterRank === "patron" ? masterRank : "adel");

export const hardnessOf = (f: Pick<Fighter, "race" | "rank">): number => (BEINGS[f.race]?.hardness ?? 0) + (f.race === "bladel" && f.rank === "haupt" ? HEAD_HARDNESS : 0);

// Alter bzw. Erfahrung: 0 bis 10, je nachdem, an welcher Stelle der Status in der Liste der Natur steht
export function ageBonus(race: string, status: string): number {
  const list = BEINGS[race] ? (STAGED_NATURES[race]?.statuses ?? []) : [];
  const at = list.findIndex((s) => s.id === status);
  return at <= 0 ? 0 : Math.round((at * 10) / (list.length - 1));
}

function combatValue(f: Fighter, base: CombatPart[], beingShare: number): CombatValue {
  const rank = RANK_BONUS[f.race]?.[f.rank] ?? 0;
  const parts = [
    ...base,
    { label: "Wesen", value: Math.round((BEINGS[f.race]?.bonus ?? 0) * beingShare) },
    { label: f.race === "blgeb" ? "Meister" : "Rang", value: rank },
    { label: "Alter", value: ageBonus(f.race, f.status) },
    { label: "Gebundene", value: boundBonus(f.bound) },
  ].filter((p, i) => i === 0 || p.value !== 0);
  return { total: parts.reduce((sum, p) => sum + p.value, 0), parts };
}

// Stärke zählt bei übernatürlichen Wesen zusätzlich, beim Schlagen und Beißen. Bei Waffen zählt das Wesen nur halb.
const STRENGTH_TALENTS = ["Nahkampf", "Biss"];
export function attackValue(stat: string, talent: number, f: Fighter): CombatValue {
  const strength = SUPERNATURAL.has(f.race) && STRENGTH_TALENTS.includes(stat) ? (f.strength ?? 0) : 0;
  return combatValue(f, [{ label: "Können", value: 2 * talent }, { label: "Stärke", value: strength }], stat === "Waffenkampf" ? 0.5 : 1);
}
export function defenseValue(dodge: number, f: Fighter): CombatValue {
  return combatValue(f, [{ label: "Grundwert", value: DEFENSE_BASE }, { label: "Ausweichen", value: 2 * dodge }], 1);
}

// Zustände, Jagdgesicht und Rune zählen im Kampf fünffach (W100 statt W20)
export const COMBAT_FACTOR = 5;
export const LUCKY_ROLL = 96;

// So viele Stufen „Verletzt“ richtet ein Angriff an (0 = abgewehrt oder ganz weggesteckt, höchstens 4).
// ignoreHardness: Pflock oder Feuer gegen Vampire; extra: Wolfsgestalt; sure: das Ziel kann nicht abwehren
export function attackStages(p: { roll: number; value: number; defense: number; hardness: number; ignoreHardness?: boolean; extra?: number; sure?: boolean }): number {
  const margin = p.roll + p.value - p.defense - (p.ignoreHardness ? 0 : p.hardness);
  let stages = margin <= 0 ? 0 : margin <= 30 ? 1 : margin <= 60 ? 2 : 3;
  // Glückstreffer und wehrlose Ziele: mindestens eine Stufe
  if (stages === 0 && (p.roll >= LUCKY_ROLL || p.sure)) stages = 1;
  return stages === 0 ? 0 : Math.min(4, stages + (p.extra ?? 0));
}
// Chance in Prozent, dass der Angriff verletzt
export function hitChance(p: Omit<Parameters<typeof attackStages>[0], "roll">): number {
  let hits = 0;
  for (let roll = 1; roll <= 100; roll++) if (attackStages({ ...p, roll }) > 0) hits++;
  return hits;
}

// Stufen des Zustands „Verletzt“ (wie CONDITION_LEVELS); darüber hinaus ist man kampfunfähig
export const WOUND_LEVELS = ["leicht", "mittel", "stark", "sehr_stark"] as const;
export const WOUND_LABELS: Record<string, string> = { leicht: "Leicht", mittel: "Mittel", stark: "Stark", sehr_stark: "Sehr stark" };
export const WOUNDED = "verletzt";
export const KNOCKED_OUT = "kampfunfaehig";

// Neuer Stand nach einem Treffer mit `stages` Stufen; current null = bisher unverletzt
export function applyWound(current: string | null | undefined, stages: number): { level: string | null; knockedOut: boolean } {
  const now = current ? WOUND_LEVELS.indexOf(current as (typeof WOUND_LEVELS)[number]) + 1 : 0;
  if (stages <= 0) return { level: now > 0 ? WOUND_LEVELS[now - 1] : null, knockedOut: false };
  const next = now + stages;
  return { level: WOUND_LEVELS[Math.min(next, WOUND_LEVELS.length) - 1], knockedOut: next > WOUND_LEVELS.length };
}

// Antwortet das Ziel nicht, darf der Angreifer den Angriff treffen lassen: nach so vielen Stunden oder so vielen geschriebenen Beiträgen danach
export const FORCE_HIT_HOURS = 12;
export const FORCE_HIT_ENTRIES = 3;
export const canForceHit = (createdAt: string, laterEntries: number, now = Date.now()): boolean =>
  laterEntries >= FORCE_HIT_ENTRIES || now - new Date(createdAt).getTime() >= FORCE_HIT_HOURS * 3600_000;

export type AttackStatus = "open" | "blocked" | "hit" | "void";
// Was die Oberfläche zu einem Angriff braucht
export type CombatAttack = {
  entryId: string;
  attackerId: string;
  targetId: string;
  talent: string;
  status: AttackStatus;
  createdAt: string;
  // geschriebene Beiträge seither (für „Treffen lassen“)
  laterEntries: number;
  // seither hat sich ein Beteiligter zurückgezogen
  over: boolean;
  // Treffer, den das Ziel noch mit einem Glückspunkt neu würfeln lassen kann
  luckOpen: boolean;
};

export const STATUS_LABELS: Record<AttackStatus, string> = { open: "noch offen", blocked: "abgewehrt", hit: "getroffen", void: "Kampf beendet" };

// ---- Erholen (docs/vorschlag-bloodlines.md 4.3) ----
// Wer verletzt ist, kann sich erholen: Für `needed` geschriebene Nachrichten in der Szene (von allen, Würfe zählen nicht) greift er nicht an
// und wehrt nicht ab. Danach würfelt der Server auf Konstitution (+ bonus): gelungen = „Verletzt“ weg, misslungen = eine Stufe weniger.
// „Kampfunfähig“ endet in beiden Fällen. Wird er währenddessen angegriffen, trifft der Angriff, und die Erholung bricht ab.
export type RestRule = { needed: number; bonus: number; thirst: boolean };
const REST_FAST: RestRule = { needed: 1, bonus: 2, thirst: false };
const REST_VAMPIRE: RestRule = { needed: 2, bonus: 0, thirst: true };
const REST_MIDDLE: RestRule = { needed: 3, bonus: 0, thirst: false };
const REST_HUMAN: RestRule = { needed: 4, bonus: -2, thirst: false };
const REST_RULES: Record<string, RestRule> = {
  bladel: REST_FAST,
  blhybrid: REST_FAST,
  hybrid: REST_FAST,
  blungeb: REST_VAMPIRE,
  blgeb: REST_VAMPIRE,
  vampir: REST_VAMPIRE,
  blhalb: REST_MIDDLE,
  bllyk: REST_MIDDLE,
  werwolf: REST_MIDDLE,
};
export const restRule = (race: string | null | undefined): RestRule => REST_RULES[race ?? ""] ?? REST_HUMAN;
// Bei Vampiren macht Blutdurst ab „Stark“ die Erholung schwerer
export const REST_THIRST_PENALTY = -2;
export const restBonus = (race: string | null | undefined, thirstLevel: string | null | undefined): number => {
  const rule = restRule(race);
  return rule.bonus + (rule.thirst && (thirstLevel === "stark" || thirstLevel === "sehr_stark") ? REST_THIRST_PENALTY : 0);
};
// Wie viele Nachrichten noch fehlen
export const restLeft = (needed: number, written: number): number => Math.max(0, needed - written);

// Diese Zustände kommen aus dem Kampf und gehen nur durch Erholen weg: selbst entfernen oder abschwächen geht nicht
export const REST_ONLY_CONDITIONS: readonly string[] = [WOUNDED, KNOCKED_OUT];
export const isRestOnly = (conditionId: string): boolean => REST_ONLY_CONDITIONS.includes(conditionId);
// Die Rune setzt nur der Meister; sie geht mit dem nächsten eigenen Beitrag weg
export const isLockedCondition = (conditionId: string): boolean => isRestOnly(conditionId) || conditionId === "rune";
export const lockedHint = (conditionId: string): string => (conditionId === "rune" ? "Geht mit dem nächsten eigenen Beitrag weg." : "Geht nur durch Erholen weg.");

// ---- Besonderheiten der Wesen (docs/vorschlag-bloodlines.md 4.4) ----

// Wolfsgestalt (Zustand): Lykanthropen ab Wut, Erregung oder Vollmond „Mittel“, Hybride jederzeit. Nahkampf und Biss +10, Treffer eine Stufe mehr,
// keine Waffen. Bei „Erste Verwandlungen“ geht der erste Angriff erst nach einer geschriebenen Nachricht.
export const WOLF_FORM = "wolfsgestalt";
export const WOLF_ATTACK_BONUS = 10;
export const WOLF_TALENTS = ["Nahkampf", "Biss"];
const WOLF_TRIGGERS = ["wut", "erregung", "vollmond"];
const STRONG_ENOUGH = new Set(["mittel", "stark", "sehr_stark"]);
export function canTakeWolfForm(race: string | null | undefined, conditions: { condition_id: string; level: string }[]): boolean {
  if (race === "blhybrid") return true;
  if (race !== "bllyk") return false;
  return conditions.some((c) => WOLF_TRIGGERS.includes(c.condition_id) && STRONG_ENOUGH.has(c.level));
}
export const WOLF_FORM_HINT = "Nur Lykanthropen (ab Wut, Erregung oder Vollmond „Mittel“) und Hybride.";
// So viele geschriebene Nachrichten nach der Verwandlung, bevor angegriffen werden kann
export const wolfPause = (race: string | null | undefined, status: string | null | undefined): number => (race === "bllyk" && status === "erste" ? 1 : 0);

// Trinken: Biss-Treffer eines Vampirs oder Hybriden heilt eine Stufe „Verletzt“ (Halbsterbliche zwei) und senkt den Blutdurst um eine
export const drinkHeal = (targetRace: string | null | undefined): number => (targetRace === "blhalb" ? 2 : 1);

// Jagdgesicht (Blutadel): Charisma gegen jemanden; gelingt es, greift der Bedrohte den Blutadeligen mit −10 an,
// bis er selbst wieder einen Beitrag schreibt
export const THREAT_PENALTY = -10;
export const canThreaten = (race: string | null | undefined): boolean => race === "bladel";
export const THREAT_STAT = "Charisma";

// Pflock oder Feuer: Waffenkampf gegen einen Vampir bekommt +40, und dessen Härte zählt nicht
export const STAKE_TALENT = "Waffenkampf";
export const STAKE_BONUS = 40;

// Rune (Gebundene): der Meister aktiviert sie; alle Würfe des Gebundenen um 2 schwerer, bis er selbst wieder einen Beitrag schreibt
export const RUNE = "rune";
export const isBound = (race: string | null | undefined): boolean => race === "blgeb";

// Besonderheit beim Würfeln (Häkchen im Formular)
export type RollSpecial = "pflock" | "jagdgesicht";
export const rollSpecialFor = (statName: string | null | undefined, race: string | null | undefined): RollSpecial | null =>
  statName === STAKE_TALENT ? "pflock" : statName === THREAT_STAT && canThreaten(race) ? "jagdgesicht" : null;

// ---- Lebenskraft (Anzeige wie die Magiekraft) ----
// Keine eigenen Lebenspunkte: die Lebenskraft folgt aus „Verletzt“. Unverletzt 5, je Stufe einer weniger, kampfunfähig 0.
export const HEALTH_MAX = 5;
export function healthOf(conditions: { condition_id: string; level: string }[]): number {
  if (conditions.some((c) => c.condition_id === KNOCKED_OUT)) return 0;
  const wound = conditions.find((c) => c.condition_id === WOUNDED)?.level;
  const step = wound ? WOUND_LEVELS.indexOf(wound as (typeof WOUND_LEVELS)[number]) + 1 : 0;
  return HEALTH_MAX - Math.max(0, step);
}
// Kampf gibt es in Welten, deren Talentliste ein Angriffstalent enthält
export const hasCombat = (talents: { name: string }[]): boolean => talents.some((t) => ATTACK_TALENTS.includes(t.name));

// Würfeleintrag im Kampf: „Zustände → Ergebnis“ (ältere Einträge haben nur das Ergebnis samt Zuständen)
export const COMBAT_OUTCOME_SEP = " → ";
export function splitCombatCondition(text: string | null, kind: string | null): { conditions: string | null; outcome: string | null } {
  if (!text) return { conditions: null, outcome: null };
  if (kind !== "attack" && kind !== "defense" && kind !== "recover") return { conditions: text, outcome: null };
  const at = text.lastIndexOf(COMBAT_OUTCOME_SEP);
  // Ältere Angriffe ohne „→“ tragen nur ihre Zustände
  if (at < 0) return kind === "attack" ? { conditions: text, outcome: null } : { conditions: null, outcome: text };
  return { conditions: text.slice(0, at), outcome: text.slice(at + COMBAT_OUTCOME_SEP.length) };
}

// Ein Gebundener, der den eigenen Meister angreift, tut sich schwer: die Bindung hält die Hand zurück.
export const AGAINST_MASTER = -20;
