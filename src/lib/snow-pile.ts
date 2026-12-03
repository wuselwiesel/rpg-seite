// Schneedecke am unteren Rand: Höhe in Pixeln je schmaler Spalte. Hier das Wegwehen mit Maus oder Finger.

export type Blown = { x: number; amount: number };

// Rund um x Schnee aus der Decke nehmen: in der Mitte alles, zum Rand hin immer weniger.
// Gibt zurück, wo wie viel aufgewirbelt wurde.
export function blowAway(pile: Float32Array, x: number, colWidth: number, radius: number): Blown[] {
  const blown: Blown[] = [];
  const from = Math.max(0, Math.ceil((x - radius) / colWidth));
  const to = Math.min(pile.length - 1, Math.floor((x + radius) / colWidth));
  for (let i = from; i <= to; i++) {
    const d = Math.abs(i * colWidth - x) / radius;
    const amount = pile[i] * Math.min(1, 1.6 * (1 - d * d));
    if (amount <= 0) continue;
    pile[i] = pile[i] - amount < 0.2 ? 0 : pile[i] - amount;
    if (amount > 0.5) blown.push({ x: i * colWidth, amount });
  }
  return blown;
}

// Schnelle Bewegungen überspringen Spalten: Zwischenpunkte vom letzten bis zum neuen Punkt
export function wipePoints(fromX: number, toX: number, step: number): number[] {
  const n = Math.max(1, Math.ceil(Math.abs(toX - fromX) / step));
  return Array.from({ length: n }, (_, i) => fromX + ((toX - fromX) * (i + 1)) / n);
}
