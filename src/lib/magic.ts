// Magie für Hexen (und jede Natur mit Flag `magic`, siehe natures.ts): fünf Zweige, Magiekraft, Zauberliste.
// Rein und ohne Import von sheet-rules (das benutzt diese Datei). Alle Zahlen stehen nur hier.
import type { NatureAttr } from "@/lib/natures";

export const MAGIC_BRANCHES = [
  { id: "natur", name: "Naturmagie", attrs: ["IN", "MU"], hint: "Elemente, Pflanzen, Feuer" },
  { id: "geist", name: "Geist und Verstand", attrs: ["IG", "SB"], hint: "Gedanken, Schmerz, Bann" },
  { id: "zauberei", name: "Zauberei und Siegel", attrs: ["IG", "FF"], hint: "Schutz, Ortung, Verzauberung" },
  { id: "geisterwelt", name: "Geisterwelt", attrs: ["IN", "CH"], hint: "Geister, Ahnen, die Andere Seite" },
  { id: "dunkel", name: "Dunkle Magie", attrs: ["MU", "SB"], hint: "Kostet immer einen Preis", dark: true },
] as const satisfies readonly { id: string; name: string; attrs: readonly [NatureAttr, NatureAttr]; hint: string; dark?: boolean }[];

export type BranchId = (typeof MAGIC_BRANCHES)[number]["id"];
export const branchOf = (id: string) => MAGIC_BRANCHES.find((b) => b.id === id);
const isBranch = (v: unknown): v is BranchId => MAGIC_BRANCHES.some((b) => b.id === v);

// Wie bei den Talenten: ein eigenes Budget für Bonuspunkte, und kein Zweig zählt mehr als 19.
export const MAGIC_BONUS_BUDGET = 12;
export const MAGIC_BONUS_MIN = -3;
export const MAGIC_BONUS_MAX = 19;
export const MAGIC_VALUE_MAX = 19;

export const MAX_SPELLS = 40;
export const MAX_SPELL_NAME = 40;
export const MAX_SPELL_NOTE = 200;

export type SpellLevel = 1 | 2 | 3 | 4;
export const SPELL_LEVELS: SpellLevel[] = [1, 2, 3, 4];
export const LEVEL_LABELS: Record<SpellLevel, string> = { 1: "leicht", 2: "mittel", 3: "stark", 4: "sehr stark" };

// Stufe 1 kostet 1 Kraft, Stufe 4 kostet 4
export const spellCost = (level: number): number => level;
// Erschwernis für den Wurf: 0, −2, −4, −6
export const spellPenalty = (level: number): number => (1 - Math.max(1, level)) * 2;
// Ab Stufe 3 verlangt die Natur ein Gleichgewicht (Nasenbluten, Schwäche, ein Zeichen); das beschreibt die Spielerin selbst
export const spellHasPrice = (level: number, branch?: string): boolean => level >= 3 || branch === "dunkel";
// Bei 0 Kraft sind alle Würfe um 2 schwerer
export const EXHAUSTED_PENALTY = -2;

// Höchste Magiekraft: Durchschnitt aus Intelligenz und Intuition geteilt durch 3, mindestens 1
export function maxPower(intelligence: number | null, intuition: number | null): number {
  const avg = ((intelligence ?? 0) + (intuition ?? 0)) / 2;
  return Math.max(1, Math.round(avg / 3));
}

export type Spell = { id: string; name: string; branch: BranchId; level: SpellLevel; note: string };
// bonus: Bonuspunkte je Zweig (Text wie bei den Talenten, leer = 0); used: verbrauchte Magiekraft
export type MagicData = { bonus: Record<string, string>; used: number; spells: Spell[] };

export function emptyMagic(): MagicData {
  return { bonus: {}, used: 0, spells: [] };
}

export function newSpellId(): string {
  return "z" + Math.random().toString(36).slice(2, 8);
}

export const isExhausted = (used: number, max: number): boolean => used >= max;
export const powerLeft = (used: number, max: number): number => Math.max(0, max - Math.max(0, used));

const numStr = (v: unknown) => {
  const s = String(v ?? "").trim();
  return /^-?\d{1,3}$/.test(s) ? s : "";
};

// Macht aus beliebigen Daten (Formular, Datenbank) gültige Magie-Daten. Unabhängig von der Natur, damit nichts verloren geht,
// wenn eine Stelle den Bogen ohne die Naturen der Welt liest.
export function normalizeMagic(raw: unknown): MagicData {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const stored = (r.bonus && typeof r.bonus === "object" ? r.bonus : {}) as Record<string, unknown>;
  const bonus: Record<string, string> = {};
  for (const b of MAGIC_BRANCHES) bonus[b.id] = numStr(stored[b.id]);
  const used = Number(r.used);
  const seen = new Set<string>();
  const spells: Spell[] = [];
  for (const item of Array.isArray(r.spells) ? r.spells : []) {
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    const name = String(s.name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_SPELL_NAME);
    if (!name) continue;
    let id = typeof s.id === "string" && /^[a-z0-9]{2,12}$/.test(s.id) ? s.id : "";
    if (!id || seen.has(id)) id = newSpellId();
    seen.add(id);
    const level = Number(s.level);
    spells.push({
      id,
      name,
      branch: isBranch(s.branch) ? s.branch : "zauberei",
      level: (Number.isInteger(level) && level >= 1 && level <= 4 ? level : 1) as SpellLevel,
      note: String(s.note ?? "").slice(0, MAX_SPELL_NOTE),
    });
    if (spells.length >= MAX_SPELLS) break;
  }
  return { bonus, used: Number.isInteger(used) && used >= 0 && used <= 99 ? used : 0, spells };
}

export type SpellTemplate = { name: string; branch: BranchId; level: SpellLevel };

// Bekannte Zauber im Stil von Vampire Diaries (Vorlagen; jede Welt kann ihre Liste später ändern)
export const DEFAULT_SPELL_TEMPLATES: SpellTemplate[] = [
  { name: "Ortungszauber", branch: "zauberei", level: 1 },
  { name: "Tarnzauber", branch: "zauberei", level: 2 },
  { name: "Vertreibungszauber", branch: "zauberei", level: 2 },
  { name: "Grenzzauber", branch: "zauberei", level: 3 },
  { name: "Verbindungszauber", branch: "zauberei", level: 3 },
  { name: "Tageslichtring verzaubern", branch: "zauberei", level: 3 },
  { name: "Feuer entfachen", branch: "natur", level: 2 },
  { name: "Telekinese", branch: "natur", level: 2 },
  { name: "Schmerzen zufügen", branch: "geist", level: 3 },
  { name: "Austrocknen", branch: "geist", level: 3 },
  { name: "Aneurysma", branch: "geist", level: 4 },
  { name: "Geister rufen", branch: "geisterwelt", level: 2 },
  { name: "Kontakt zur Anderen Seite", branch: "geisterwelt", level: 3 },
  { name: "Totenbeschwörung", branch: "dunkel", level: 4 },
];

export const MAX_SPELL_TEMPLATES = 60;

// Zauber-Vorlagen einer Welt (worlds.spell_config): ungültige Einträge entfallen, gleiche Namen zählen einmal.
// Eine leere Liste ist erlaubt (die Welt will keine Vorlagen); nur ein fehlender oder kaputter Wert gilt als „Standardliste“.
export function parseSpellConfig(raw: unknown): SpellTemplate[] {
  if (!Array.isArray(raw)) return DEFAULT_SPELL_TEMPLATES;
  const seen = new Set<string>();
  const out: SpellTemplate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const name = String(r.name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_SPELL_NAME);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    const level = Number(r.level);
    out.push({
      name,
      branch: isBranch(r.branch) ? r.branch : "zauberei",
      level: (Number.isInteger(level) && level >= 1 && level <= 4 ? level : 1) as SpellLevel,
    });
    if (out.length >= MAX_SPELL_TEMPLATES) break;
  }
  return out;
}

export function isDefaultSpells(list: SpellTemplate[]): boolean {
  return list.length === DEFAULT_SPELL_TEMPLATES.length && list.every((s, i) => s.name === DEFAULT_SPELL_TEMPLATES[i].name && s.branch === DEFAULT_SPELL_TEMPLATES[i].branch && s.level === DEFAULT_SPELL_TEMPLATES[i].level);
}
