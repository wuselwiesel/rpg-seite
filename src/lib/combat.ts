// Kampf (Bloodlines, docs/vorschlag-bloodlines.md): Angriff mit einem Kampftalent „Gegen wen?“, Abwehr durch das Ziel,
// Schaden über den Zustand „Verletzt“ (keine Lebenspunkte), Rückzug beendet den Kampf. Gilt in jeder Welt, deren Talentliste
// die Kampftalente enthält. Alle Zahlen stehen nur hier; der Server rechnet, die Oberfläche zeigt nur an.
import type { TalentDef } from "@/lib/talents";

// Die vier Talente, die eine Welt für den Kampf in ihre Talentliste aufnimmt
export const COMBAT_TALENTS: TalentDef[] = [
  { name: "Nahkampf", attrs: ["KK", "MU"] },
  { name: "Waffenkampf", attrs: ["GE", "FF"] },
  { name: "Ausweichen", attrs: ["GE", "IN"] },
  { name: "Biss", attrs: ["KK", "GE"] },
];

// Mit diesen Talenten greift man an (Ausweichen ist nur Abwehr)
export const ATTACK_TALENTS = ["Nahkampf", "Waffenkampf", "Biss"];
export const isAttackTalent = (statName: string | null | undefined): boolean => !!statName && ATTACK_TALENTS.includes(statName);

// Übernatürliche Wesen: dürfen beißen und richten gegen Menschen und Halbsterbliche mehr an
const SUPERNATURAL = new Set(["blungeb", "blgeb", "bladel", "bllyk", "blhybrid", "werwolf", "vampir", "hybrid"]);
const FRAGILE = new Set(["", "none", "blmensch", "blhalb"]);
export const canBite = (race: string | null | undefined): boolean => SUPERNATURAL.has(race ?? "");

export type DefenseChoice = "ausweichen" | "parieren" | "einstecken";
// stat: Wert aus dem Bogen des Ziels; bonus: Erschwernis der Abwehrart
export const DEFENSES: { id: DefenseChoice; label: string; stat: string; bonus: number; hint: string }[] = [
  { id: "ausweichen", label: "Ausweichen", stat: "Ausweichen", bonus: 0, hint: "Gelingt es mindestens so gut wie der Angriff, geht er ins Leere." },
  { id: "parieren", label: "Parieren", stat: "Nahkampf", bonus: -2, hint: "Mit Nahkampf, um 2 schwerer. Gelingt es mindestens so gut wie der Angriff, geht er ins Leere." },
  { id: "einstecken", label: "Einstecken", stat: "Konstitution", bonus: 0, hint: "Der Treffer kommt durch, gelingt der Wurf, aber eine Stufe leichter." },
];
export const defenseOf = (id: string): (typeof DEFENSES)[number] | null => DEFENSES.find((d) => d.id === id) ?? null;

// Abstand zwischen Wert und Wurf (wie gut die Probe gelungen ist); bei Misserfolg 0
export const rollMargin = (result: number, effectiveValue: number): number => Math.max(0, effectiveValue - result);

// So viele Stufen „Verletzt“ richtet ein gelungener Angriff an, wenn er nicht abgewehrt wird (1 bis 3)
export function attackStages(p: { margin: number; result: number; attackerRace: string; targetRace: string }): number {
  const strong = p.margin >= 5 || p.result === 1 ? 2 : 1;
  return strong + (SUPERNATURAL.has(p.attackerRace) && FRAGILE.has(p.targetRace) ? 1 : 0);
}

// Ergebnis der Abwehr: so viele Stufen kommen an (0 = abgewehrt oder weggesteckt)
export function defendedStages(p: { choice: DefenseChoice; success: boolean; margin: number; attackMargin: number; stages: number }): number {
  if (p.choice === "einstecken") return p.success ? Math.max(0, p.stages - 1) : p.stages;
  return p.success && p.margin >= p.attackMargin ? 0 : p.stages;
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
};

export const STATUS_LABELS: Record<AttackStatus, string> = { open: "wartet auf Abwehr", blocked: "abgewehrt", hit: "getroffen", void: "Kampf beendet" };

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
