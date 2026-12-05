// Regeln für Proben mit Wert. Beim W20 ist die 20 immer ein Misserfolg und die 1 immer ein Erfolg;
// der Zielwert kann deshalb nie über 19 steigen (auch nicht durch Bonus). Andere Würfel: wie bisher, Zielwert mindestens 1.
const D20 = 20;
const D20_MAX_TARGET = 19;

// Zielwert einer Probe: Wert plus Bonus/Zustände, mindestens 1, beim W20 höchstens 19
export function effectiveRollValue(value: number, modifier: number, die: number): number {
  const target = Math.max(1, value + modifier);
  return die === D20 ? Math.min(D20_MAX_TARGET, target) : target;
}

// Erfolg: Wurf höchstens so hoch wie der Zielwert; beim W20 zählt zuerst die 1 (immer Erfolg) und die 20 (immer Misserfolg)
export function rollSucceeds(result: number, target: number, die: number): boolean {
  if (die === D20) {
    if (result === 1) return true;
    if (result === D20) return false;
  }
  return result <= target;
}
