// Status und Rang für die Naturen Werwolf und Vampir. Der Status bestimmt die Selbstbeherrschung, dauerhaft (steht als
// Bonus im ChaBo) und beim passenden Zustand (Vollmond bzw. Blutdurst); der Rang gibt kleine Zusätze.
// Eigene Naturen einer Welt haben das nicht. Alle Zahlen stehen nur hier.
import type { NatureAttr } from "@/lib/natures";

export type NatureStatus = {
  id: string;
  label: string;
  // Dauerhafter Bonus auf Selbstbeherrschung
  permanent: number;
  // Selbstbeherrschung beim Zustand der Natur, je Stufe (leicht, mittel, stark, sehr stark)
  craving: [number, number, number, number];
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
  conditionId: string;
  conditionLabel: string;
  // Gilt, solange kein Status gewählt ist, und wird bei neu gewählter Natur eingetragen
  defaultStatus: string;
  statuses: NatureStatus[];
  ranks: NatureRank[];
};

export const STAGED_NATURES: Record<string, StagedNature> = {
  werwolf: {
    conditionId: "vollmond",
    conditionLabel: "Vollmond",
    defaultStatus: "jungwolf",
    statuses: [
      { id: "welpe", label: "Welpe (neu verwandelt)", permanent: -4, craving: [-6, -8, -10, -12] },
      { id: "jungwolf", label: "Jungwolf (einige Monde)", permanent: -2, craving: [-4, -5, -6, -8] },
      { id: "geboren", label: "Geborener Werwolf", permanent: -1, craving: [-2, -3, -4, -6] },
      { id: "erfahren", label: "Erfahren", permanent: -1, craving: [-1, -2, -3, -4] },
      { id: "altwolf", label: "Altwolf", permanent: 0, craving: [0, -1, -2, -3] },
    ],
    ranks: [
      { id: "alpha", label: "Alpha", bonuses: { MU: 1, CH: 1 }, extra: 0 },
      { id: "beta", label: "Beta", bonuses: {}, extra: 0 },
      { id: "omega", label: "Omega", bonuses: { IN: 1 }, extra: 1 },
    ],
  },
  vampir: {
    conditionId: "blutdurst",
    conditionLabel: "Blutdurst",
    defaultStatus: "jung",
    statuses: [
      { id: "neugeboren", label: "Neugeboren (frisch verwandelt)", permanent: -4, craving: [-6, -8, -10, -12] },
      { id: "jung", label: "Jung (erste Jahre)", permanent: -2, craving: [-4, -5, -6, -8] },
      { id: "geboren", label: "Geborener Vampir", permanent: -1, craving: [-2, -3, -4, -6] },
      { id: "gereift", label: "Gereift", permanent: -1, craving: [-1, -2, -3, -4] },
      { id: "uralt", label: "Uralt", permanent: 0, craving: [0, -1, -2, -3] },
    ],
    ranks: [
      { id: "oberhaupt", label: "Clanoberhaupt", bonuses: { CH: 1, SB: 1 }, extra: 0 },
      { id: "mitglied", label: "Clanmitglied", bonuses: {}, extra: 0 },
      { id: "abtruennig", label: "Abtrünnig", bonuses: { IN: 1 }, extra: 1 },
    ],
  },
};

export const stagedNature = (race: string | null | undefined): StagedNature | null => (race && Object.hasOwn(STAGED_NATURES, race) ? STAGED_NATURES[race] : null);
export const natureStatus = (race: string, id: string): NatureStatus | null => stagedNature(race)?.statuses.find((s) => s.id === id) ?? null;
export const natureRank = (race: string, id: string): NatureRank | null => stagedNature(race)?.ranks.find((r) => r.id === id) ?? null;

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
  if (!nature || nature.conditionId !== conditionId) return null;
  const status = natureStatus(state.race, state.status) ?? natureStatus(state.race, nature.defaultStatus)!;
  const value = status.craving[step - 1];
  return value === undefined ? null : value - (natureRank(state.race, state.rank)?.extra ?? 0);
}
