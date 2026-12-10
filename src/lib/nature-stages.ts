// Status und Rang für die Naturen Werwolf, Vampir und Hybrid (nur Pinewood), Erfahrung (Status) für die Hexe. Der Status bestimmt die Selbstbeherrschung,
// dauerhaft (steht als Bonus im ChaBo) und beim passenden Zustand (Vollmond bzw. Blutdurst); der Rang gibt kleine Zusätze.
// Bei der Hexe gibt der Status zusätzlich Magiekraft und eine Zugabe auf Zauberwürfe.
// Eigene Naturen einer Welt haben das nicht. Alle Zahlen stehen nur hier.
import type { NatureAttr } from "@/lib/natures";

export type NatureStatus = {
  id: string;
  label: string;
  // Dauerhafter Bonus auf Selbstbeherrschung
  permanent: number;
  // Selbstbeherrschung beim Zustand der Natur, je Stufe (leicht, mittel, stark, sehr stark)
  craving: [number, number, number, number];
  // Nur Hexe: Zuschlag auf die höchste Magiekraft und auf jeden Zauberwurf (negativ = schwerer)
  power?: number;
  spell?: number;
};

export type NatureRank = {
  id: string;
  label: string;
  // Dauerhafte Boni auf Attribute
  bonuses: Partial<Record<NatureAttr, number>>;
  // So viel schwerer wird die Selbstbeherrschung beim Zustand der Natur zusätzlich
  extra: number;
};

export type StagedNature = {
  // Zustände, bei denen die Natur durchschlägt (Vollmond, Blutdurst, beim Hybrid beide); die Hexe hat keinen
  conditionIds?: string[];
  conditionLabel?: string;
  // Bezeichnung der Auswahl im Bogen (sonst „Status“ bzw. „Rang“)
  statusLabel?: string;
  rankLabel?: string;
  // Gilt, solange kein Status gewählt ist, und wird bei neu gewählter Natur eingetragen
  defaultStatus: string;
  statuses: NatureStatus[];
  ranks: NatureRank[];
};

export const STAGED_NATURES: Record<string, StagedNature> = {
  werwolf: {
    conditionIds: ["vollmond"],
    conditionLabel: "Vollmond",
    defaultStatus: "jungwolf",
    statuses: [
      { id: "welpe", label: "Welpe", permanent: -4, craving: [-6, -8, -10, -12] },
      { id: "jungwolf", label: "Jungwolf", permanent: -2, craving: [-4, -5, -6, -8] },
      { id: "erfahren", label: "Erfahren", permanent: -1, craving: [-1, -2, -3, -4] },
      { id: "altwolf", label: "Altwolf", permanent: 0, craving: [0, -1, -2, -3] },
      { id: "geboren", label: "Geborener Werwolf", permanent: -1, craving: [-2, -3, -4, -6] },
    ],
    ranks: [
      { id: "alpha", label: "Alpha", bonuses: { MU: 1, CH: 1 }, extra: 0 },
      { id: "beta", label: "Beta", bonuses: {}, extra: 0 },
      { id: "omega", label: "Omega", bonuses: { IN: 1 }, extra: 1 },
    ],
  },
  vampir: {
    conditionIds: ["blutdurst"],
    conditionLabel: "Blutdurst",
    defaultStatus: "jung",
    statuses: [
      { id: "neugeboren", label: "Neugeboren", permanent: -4, craving: [-6, -8, -10, -12] },
      { id: "jung", label: "Jung", permanent: -2, craving: [-4, -5, -6, -8] },
      { id: "gereift", label: "Gereift", permanent: -1, craving: [-1, -2, -3, -4] },
      { id: "uralt", label: "Uralt", permanent: 0, craving: [0, -1, -2, -3] },
      { id: "geboren", label: "Geborener Vampir", permanent: -1, craving: [-2, -3, -4, -6] },
    ],
    ranks: [
      { id: "oberhaupt", label: "Clanoberhaupt", bonuses: { CH: 1, SB: 1 }, extra: 0 },
      { id: "mitglied", label: "Clanmitglied", bonuses: {}, extra: 0 },
      { id: "abtruennig", label: "Abtrünnig", bonuses: { IN: 1 }, extra: 1 },
    ],
  },
  // Hybrid aus Werwolf und Vampir (nur Pinewood, feste Id „hybrid“): stärker als beide, dafür schlagen Vollmond und Blutdurst durch
  // und jeder Status ist eine Stufe schlechter. Erschaffen, nie geboren.
  hybrid: {
    conditionIds: ["vollmond", "blutdurst"],
    conditionLabel: "Vollmond und Blutdurst",
    defaultStatus: "jung",
    statuses: [
      { id: "frisch", label: "Frisch verwandelt", permanent: -5, craving: [-7, -9, -11, -13] },
      { id: "jung", label: "Jung", permanent: -3, craving: [-5, -6, -7, -9] },
      { id: "gefestigt", label: "Gefestigt", permanent: -2, craving: [-2, -3, -4, -5] },
      { id: "urhybrid", label: "Ur-Hybrid", permanent: -1, craving: [-1, -2, -3, -4] },
    ],
    ranks: [
      { id: "erschaffer", label: "Erschaffer:in", bonuses: { MU: 1, CH: 1 }, extra: 0 },
      { id: "frei", label: "Frei", bonuses: {}, extra: 0 },
      { id: "gebunden", label: "Gebunden", bonuses: {}, extra: 1 },
    ],
  },
  // ---- Bloodlines (feste Ids mit „bl“, nur dort in der Naturliste). Mensch und Halbsterblich haben weder Status noch Rang. ----
  bladel: {
    conditionIds: ["blutdurst"],
    conditionLabel: "Blutdurst",
    defaultStatus: "erwachsen",
    statuses: [
      { id: "jung", label: "Jung", permanent: -1, craving: [-2, -3, -4, -5] },
      { id: "erwachsen", label: "Erwachsen", permanent: 0, craving: [-1, -2, -2, -3] },
      { id: "alt", label: "Alt", permanent: 0, craving: [0, -1, -1, -2] },
    ],
    ranks: [
      { id: "haupt", label: "Haupt des Hauses", bonuses: { MU: 1, CH: 1 }, extra: 0 },
      { id: "zeremonie", label: "Zeremonienmeister:in", bonuses: { IG: 1, CH: 1 }, extra: 0 },
      { id: "patron", label: "Patron", bonuses: { CH: 1 }, extra: 0 },
      { id: "mitglied", label: "Mitglied des Hauses", bonuses: {}, extra: 0 },
    ],
  },
  // Gebundene bekommen über den Rang die Macht ihres Meisters; abtrünnig verlieren sie sie
  blgeb: {
    conditionIds: ["blutdurst"],
    conditionLabel: "Blutdurst",
    rankLabel: "Macht des Meisters",
    defaultStatus: "jung",
    statuses: [
      { id: "frisch", label: "Frisch verwandelt", permanent: -4, craving: [-6, -8, -10, -12] },
      { id: "jung", label: "Jung", permanent: -2, craving: [-4, -5, -6, -8] },
      { id: "gereift", label: "Gereift", permanent: -1, craving: [-1, -2, -3, -4] },
    ],
    ranks: [
      { id: "haupt", label: "Meister ist Haupt eines Hauses", bonuses: { KK: 1, GE: 1, MU: 1 }, extra: 0 },
      { id: "patron", label: "Meister ist Patron", bonuses: { KK: 1, GE: 1 }, extra: 0 },
      { id: "adel", label: "Meister ist Blutadel", bonuses: { KK: 1 }, extra: 0 },
      { id: "abtruennig", label: "Abtrünnig", bonuses: {}, extra: 1 },
    ],
  },
  blungeb: {
    conditionIds: ["blutdurst"],
    conditionLabel: "Blutdurst",
    defaultStatus: "jung",
    statuses: [
      { id: "frisch", label: "Frisch verwandelt", permanent: -4, craving: [-6, -8, -10, -12] },
      { id: "jung", label: "Jung", permanent: -2, craving: [-4, -5, -6, -8] },
      { id: "gereift", label: "Gereift", permanent: -1, craving: [-1, -2, -3, -4] },
    ],
    ranks: [
      { id: "schutz", label: "Unter dem Schutz eines Hauses", bonuses: {}, extra: 0 },
      { id: "soeldner", label: "Söldner:in", bonuses: { KK: 1 }, extra: 0 },
      { id: "allein", label: "Auf sich gestellt", bonuses: { IN: 1 }, extra: 1 },
    ],
  },
  bllyk: {
    conditionIds: ["wut", "erregung", "vollmond"],
    conditionLabel: "Wut, Erregung oder Vollmond",
    defaultStatus: "erfahren",
    statuses: [
      { id: "erste", label: "Erste Verwandlungen", permanent: -4, craving: [-6, -8, -10, -12] },
      { id: "erfahren", label: "Erfahren", permanent: -2, craving: [-3, -4, -5, -6] },
      { id: "alt", label: "Alt", permanent: -1, craving: [-1, -2, -3, -4] },
    ],
    ranks: [
      { id: "fuehrer", label: "Rudelführer:in", bonuses: { MU: 1, CH: 1 }, extra: 0 },
      { id: "rudel", label: "Im Rudel", bonuses: {}, extra: 0 },
      { id: "einzel", label: "Einzelgänger:in", bonuses: { IN: 1 }, extra: 1 },
    ],
  },
  // Hybrid in Bloodlines: alles von Vampir und Lykanthrop schlägt durch; die Blutbindung wirkt kaum, daher kein „Gebunden“
  blhybrid: {
    conditionIds: ["blutdurst", "wut", "erregung", "vollmond"],
    conditionLabel: "Blutdurst, Wut, Erregung oder Vollmond",
    defaultStatus: "jung",
    statuses: [
      { id: "jung", label: "Jung", permanent: -3, craving: [-5, -6, -7, -9] },
      { id: "gefestigt", label: "Gefestigt", permanent: -2, craving: [-2, -3, -4, -5] },
      { id: "alt", label: "Alt", permanent: -1, craving: [-1, -2, -3, -4] },
    ],
    ranks: [
      { id: "verborgen", label: "Verborgen", bonuses: {}, extra: 0 },
      { id: "enttarnt", label: "Enttarnt", bonuses: { MU: 1 }, extra: 0 },
    ],
  },
  hexe: {
    statusLabel: "Erfahrung",
    defaultStatus: "lehrling",
    statuses: [
      { id: "novizin", label: "Novizin", permanent: -3, craving: [0, 0, 0, 0], power: 0, spell: -2 },
      { id: "lehrling", label: "Lehrling", permanent: -2, craving: [0, 0, 0, 0], power: 0, spell: -1 },
      { id: "geuebt", label: "Geübte Hexe", permanent: -1, craving: [0, 0, 0, 0], power: 1, spell: 0 },
      { id: "meisterin", label: "Meisterhexe", permanent: 0, craving: [0, 0, 0, 0], power: 1, spell: 1 },
      { id: "gross", label: "Großhexe", permanent: 0, craving: [0, 0, 0, 0], power: 2, spell: 2 },
    ],
    ranks: [],
  },
};

export const stagedNature = (race: string | null | undefined): StagedNature | null => (race && Object.hasOwn(STAGED_NATURES, race) ? STAGED_NATURES[race] : null);
export const natureStatus = (race: string, id: string): NatureStatus | null => stagedNature(race)?.statuses.find((s) => s.id === id) ?? null;
export const natureRank = (race: string, id: string): NatureRank | null => stagedNature(race)?.ranks.find((r) => r.id === id) ?? null;

// Erfahrung der Hexe für Magiekraft und Zauberwurf; ohne gewählte Erfahrung zählt die mittlere (wie beim Zustand von Werwolf und Vampir)
export function magicStatusBonus(state: { race: string; status: string } | null | undefined): { power: number; spell: number } {
  const nature = state ? stagedNature(state.race) : null;
  const status = nature && state ? (natureStatus(state.race, state.status) ?? natureStatus(state.race, nature.defaultStatus)) : null;
  return { power: status?.power ?? 0, spell: status?.spell ?? 0 };
}

// Was für die Würfel zählt (steht im offenen Teil des Bogens)
export type NatureState = { race: string; status: string; rank: string };

export function natureStateOf(raw: unknown): NatureState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return { race: text(r.race), status: text(r.natureStatus), rank: text(r.natureRank) };
}

// Selbstbeherrschung beim Zustand der eigenen Natur (step 1–4); null = der Zustand wirkt wie bei allen
export function cravingModifier(conditionId: string, step: number, state: NatureState | null | undefined): number | null {
  if (!state) return null;
  const nature = stagedNature(state.race);
  if (!nature || !nature.conditionIds?.includes(conditionId)) return null;
  const status = natureStatus(state.race, state.status) ?? natureStatus(state.race, nature.defaultStatus)!;
  const value = status.craving[step - 1];
  return value === undefined ? null : value - (natureRank(state.race, state.rank)?.extra ?? 0);
}

// Treffen mehrere Zustände der eigenen Natur zusammen (Hybrid bei Vollmond und Blutdurst, Lykanthrop bei Wut und Vollmond), zählt der stärkere und zusätzlich so viel
export const BOTH_CRAVINGS = 2;
