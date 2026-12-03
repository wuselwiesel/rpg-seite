// Schicksalswiege: Zufallswurf, ob aus einer Nacht eine Schwangerschaft wird. Er wird wie ein Ja/Nein-Wurf gespeichert
// (roll_kind "yesno", roll_success = schwanger); erkannt wird er an seiner festen Beschriftung.
const NAME = "Schicksalswiege";
// Würfe unter dem früheren Namen bleiben erkennbar
const OLD_NAMES = ["Wiegenorakel"];

// Chance in Prozent, je Wurf zufällig innerhalb der Spanne
export const CRADLE_ODDS = { protected: [1, 3], unprotected: [20, 30] } as const;

export function cradleLabel(isProtected: boolean, name: string = NAME): string {
  return `${name} · ${isProtected ? "mit" : "ohne"} Verhütung`;
}

export function isCradleLabel(label: string | null | undefined): boolean {
  return [NAME, ...OLD_NAMES].some((name) => label === cradleLabel(true, name) || label === cradleLabel(false, name));
}

export function cradleAnswer(pregnant: boolean | null | undefined): string {
  return pregnant ? "Schwanger" : "Nicht schwanger";
}

// Antwort eines Ja/Nein-Wurfs in Worten
export function yesNoAnswer(label: string | null | undefined, success: boolean | null | undefined): string {
  if (isCradleLabel(label)) return cradleAnswer(success);
  return success ? "Ja" : "Nein";
}

export function rollCradle(isProtected: boolean, random: () => number = Math.random): boolean {
  const [min, max] = isProtected ? CRADLE_ODDS.protected : CRADLE_ODDS.unprotected;
  const percent = min + random() * (max - min);
  return random() * 100 < percent;
}
