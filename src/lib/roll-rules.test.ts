import { describe, expect, it } from "vitest";
import { effectiveRollValue, rollSucceeds } from "./roll-rules";

describe("effectiveRollValue", () => {
  it("rechnet Bonus und Malus auf den Wert, mindestens 1", () => {
    expect(effectiveRollValue(13, -3, 20)).toBe(10);
    expect(effectiveRollValue(5, -9, 20)).toBe(1);
    expect(effectiveRollValue(5, -9, 6)).toBe(1);
  });

  it("deckelt den Zielwert beim W20 auf 19, auch mit Bonus", () => {
    expect(effectiveRollValue(19, 3, 20)).toBe(19);
    expect(effectiveRollValue(18, 5, 20)).toBe(19);
    expect(effectiveRollValue(25, 0, 20)).toBe(19);
    expect(effectiveRollValue(19, 0, 20)).toBe(19);
  });

  it("lässt andere Würfel unbegrenzt", () => {
    expect(effectiveRollValue(60, 10, 100)).toBe(70);
    expect(effectiveRollValue(6, 2, 6)).toBe(8);
  });
});

describe("rollSucceeds", () => {
  it("W20: die 20 ist immer ein Misserfolg", () => {
    expect(rollSucceeds(20, 19, 20)).toBe(false);
    expect(rollSucceeds(20, 25, 20)).toBe(false);
  });

  it("W20: die 1 ist immer ein Erfolg, auch bei Zielwert unter 1", () => {
    expect(rollSucceeds(1, 1, 20)).toBe(true);
    expect(rollSucceeds(1, 0, 20)).toBe(true);
    expect(rollSucceeds(1, -4, 20)).toBe(true);
  });

  it("W20: dazwischen zählt kleiner oder gleich", () => {
    expect(rollSucceeds(19, 19, 20)).toBe(true);
    expect(rollSucceeds(15, 13, 20)).toBe(false);
    expect(rollSucceeds(9, 13, 20)).toBe(true);
  });

  it("andere Würfel: nur kleiner oder gleich", () => {
    expect(rollSucceeds(6, 6, 6)).toBe(true);
    expect(rollSucceeds(100, 100, 100)).toBe(true);
    expect(rollSucceeds(7, 6, 8)).toBe(false);
  });
});
