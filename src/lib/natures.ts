// Besondere Naturen des Charakterbogens: die frei anpassbare Liste je Welt (worlds.nature_config); ohne Liste hat eine Welt keine.
// Jede Natur setzt feste Boni bei den Attributen. Eigenständig (ohne Import von sheet-rules), damit beide Dateien sie benutzen können.
export const NATURE_ATTR_CODES = ["MU", "IG", "GE", "KO", "IN", "KK", "FF", "CH", "SB"] as const;
export type NatureAttr = (typeof NATURE_ATTR_CODES)[number];

// `magic`: Charaktere mit dieser Natur bekommen im Bogen den Bereich „Magie“ (magic.ts), zum Beispiel Hexen
export type NatureDef = { id: string; name: string; bonuses: Partial<Record<NatureAttr, number>>; magic?: boolean };

// Werwolf und Vampir (Pinewood; auch Grundlage für Würfel-Zufall und Tests)
export const CLASSIC_NATURES: NatureDef[] = [
  { id: "werwolf", name: "Werwolf", bonuses: { MU: 3, GE: 5, KO: 5, KK: 5, CH: 1, SB: -5 } },
  { id: "vampir", name: "Vampir", bonuses: { GE: 5, KO: 5, IN: 3, KK: 3, CH: 5, SB: -5 } },
];

// Welten ohne eigene Liste (nature_config null) haben keine besondere Natur: die Wesen aus Pinewood gehören nur nach Pinewood
export const DEFAULT_NATURES: NatureDef[] = [];

// Hybrid aus Werwolf und Vampir: nur für Pinewood (steht dort in der Naturliste, kein Knopf im Editor). Regeln zu Status, Rang und Zuständen
// hängen an der festen Id „hybrid“ (lib/nature-stages.ts); Naturen aus dem Editor bekommen zufällige Ids und erben sie nie.
export const HYBRID_NATURE: NatureDef = { id: "hybrid", name: "Hybrid", bonuses: { MU: 3, GE: 6, KO: 6, KK: 6, IN: 3, CH: 3, SB: -6 } };
// Hexe: nur für Pinewood (steht dort in der Naturliste; kein Knopf im Editor, die Wesen aus Pinewood gehören nur nach Pinewood)
export const HEXE_NATURE: NatureDef = { id: "hexe", name: "Hexe", magic: true, bonuses: { IG: 3, IN: 4, CH: 1, KO: -1, KK: -2 } };

// Wesen aus Bloodlines (nur dort, stehen in der Naturliste der Welt). Feste Ids mit „bl“, damit Status, Rang und Zustände
// (lib/nature-stages.ts) nur für diese Welt gelten und nichts mit Pinewood vermischt wird.
export const BLOODLINES_NATURES: NatureDef[] = [
  { id: "blmensch", name: "Mensch", bonuses: {} },
  { id: "blhalb", name: "Halbsterblich", bonuses: { GE: 1, KO: 3, KK: 2, IN: 2, CH: 2 } },
  { id: "blungeb", name: "Ungebundener Vampir", bonuses: { GE: 4, KO: 4, KK: 3, IN: 3, CH: 3, SB: -5 } },
  { id: "blgeb", name: "Gebundener Vampir", bonuses: { GE: 5, KO: 5, KK: 3, IN: 3, CH: 2, SB: -4 } },
  { id: "bladel", name: "Blutadel", bonuses: { IG: 1, GE: 5, KO: 5, KK: 3, IN: 3, CH: 5, SB: -2 } },
  { id: "bllyk", name: "Lykanthrop", bonuses: { MU: 3, GE: 4, KO: 5, KK: 6, IN: 2, SB: -5 } },
  { id: "blhybrid", name: "Hybrid", bonuses: { MU: 3, GE: 6, KO: 6, KK: 6, IN: 3, CH: 3, SB: -6 } },
];

// Alle eingebauten Naturen: Rückfall, wenn ein Bogen ohne die Naturliste seiner Welt geprüft wird (damit dabei keine Natur verloren geht)
export const KNOWN_NATURES: NatureDef[] = [...CLASSIC_NATURES, HEXE_NATURE, HYBRID_NATURE, ...BLOODLINES_NATURES];

export const MAX_NATURES = 12;
export const MAX_NATURE_NAME = 30;
export const NATURE_BONUS_MIN = -19;
export const NATURE_BONUS_MAX = 19;

// Neue Natur-Id: kurz, nur Kleinbuchstaben und Ziffern (steht im gespeicherten Bogen)
export function newNatureId(): string {
  return "n" + Math.random().toString(36).slice(2, 8);
}

const isAttr = (v: string): v is NatureAttr => (NATURE_ATTR_CODES as readonly string[]).includes(v);

// Macht aus beliebigen Daten (Datenbank, Formular) eine gültige Liste. Ein leeres Feld (null) gilt als Standard;
// eine bewusst leere Liste („keine besondere Natur in dieser Welt“) bleibt leer.
export function parseNatureConfig(raw: unknown): NatureDef[] {
  if (!Array.isArray(raw)) return DEFAULT_NATURES;
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const out: NatureDef[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const name = String(r.name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NATURE_NAME);
    if (!name || seenNames.has(name.toLowerCase())) continue;
    let id = typeof r.id === "string" && /^[a-z0-9]{2,12}$/.test(r.id) && r.id !== "none" ? r.id : "";
    if (!id || seenIds.has(id)) id = newNatureId();
    const bonuses: Partial<Record<NatureAttr, number>> = {};
    const src = r.bonuses && typeof r.bonuses === "object" ? (r.bonuses as Record<string, unknown>) : {};
    for (const [code, v] of Object.entries(src)) {
      const n = Number(v);
      if (isAttr(code) && Number.isInteger(n) && n !== 0 && n >= NATURE_BONUS_MIN && n <= NATURE_BONUS_MAX) bonuses[code] = n;
    }
    seenIds.add(id);
    seenNames.add(name.toLowerCase());
    out.push({ id, name, bonuses, ...(r.magic === true ? { magic: true } : {}) });
    if (out.length >= MAX_NATURES) break;
  }
  return out;
}

export function isDefaultNatures(list: NatureDef[]): boolean {
  return (
    list.length === DEFAULT_NATURES.length &&
    list.every((n, i) => {
      const d = DEFAULT_NATURES[i];
      const keys = new Set([...Object.keys(n.bonuses), ...Object.keys(d.bonuses)]);
      return n.id === d.id && n.name === d.name && !n.magic && [...keys].every((k) => (n.bonuses as Record<string, number>)[k] === (d.bonuses as Record<string, number>)[k]);
    })
  );
}

// Hat die Natur (Id) in dieser Welt Magie? „none“ und unbekannte Naturen: nein.
export function natureHasMagic(defs: NatureDef[] | undefined, race: string | null | undefined): boolean {
  if (!race || race === "none") return false;
  return (defs ?? KNOWN_NATURES).find((n) => n.id === race)?.magic === true;
}
