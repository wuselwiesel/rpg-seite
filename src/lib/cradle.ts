// Schicksalswiege: Zufallswurf, ob aus einer Nacht eine Schwangerschaft wird. Er wird wie ein Ja/Nein-Wurf gespeichert
// (roll_kind "yesno", roll_success = schwanger); erkannt wird er an seiner festen Beschriftung.
const NAME = "Schicksalswiege";
// Würfe unter dem früheren Namen bleiben erkennbar
const OLD_NAMES = ["Wiegenorakel"];

// Chance in Prozent, je Wurf zufällig innerhalb der Spanne
export const CRADLE_ODDS = { protected: [1, 3], unprotected: [20, 30] } as const;
// Bei Vampiren fest und deutlich seltener
export const VAMPIRE_ODDS = { protected: [0.5, 0.5], unprotected: [5, 5] } as const;
const VAMPIRE_SUFFIX = " · Vampir";

export function cradleLabel(isProtected: boolean, vampire = false, name: string = NAME): string {
  return `${name} · ${isProtected ? "mit" : "ohne"} Verhütung${vampire ? VAMPIRE_SUFFIX : ""}`;
}

export function isCradleLabel(label: string | null | undefined): boolean {
  return [NAME, ...OLD_NAMES].some((name) =>
    [true, false].some((isProtected) => [true, false].some((vampire) => label === cradleLabel(isProtected, vampire, name))),
  );
}

export function cradleAnswer(pregnant: boolean | null | undefined): string {
  return pregnant ? "Schwanger" : "Nicht schwanger";
}

// Antwort eines Ja/Nein-Wurfs in Worten
export function yesNoAnswer(label: string | null | undefined, success: boolean | null | undefined): string {
  if (isCradleLabel(label)) return cradleAnswer(success);
  return success ? "Ja" : "Nein";
}

export function rollCradle(isProtected: boolean, vampire = false, random: () => number = Math.random): boolean {
  const odds = vampire ? VAMPIRE_ODDS : CRADLE_ODDS;
  const [min, max] = isProtected ? odds.protected : odds.unprotected;
  const percent = min + random() * (max - min);
  return random() * 100 < percent;
}
