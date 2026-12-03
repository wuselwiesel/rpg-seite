import { describe, expect, it } from "vitest";
import { cradleLabel, isCradleLabel, rollCradle, yesNoAnswer } from "./cradle";

const sequence = (...values: number[]) => () => values.shift() ?? 0;

describe("Schicksalswiege", () => {
  it("ohne Verhütung liegt die Chance zwischen 20 und 30 Prozent", () => {
    expect(rollCradle(false, sequence(0, 0.199))).toBe(true);
    expect(rollCradle(false, sequence(0, 0.2))).toBe(false);
    expect(rollCradle(false, sequence(0.999, 0.299))).toBe(true);
    expect(rollCradle(false, sequence(0.999, 0.3))).toBe(false);
  });

  it("mit Verhütung sinkt sie auf 1 bis 3 Prozent, bleibt aber möglich", () => {
    expect(rollCradle(true, sequence(0, 0.009))).toBe(true);
    expect(rollCradle(true, sequence(0, 0.01))).toBe(false);
    expect(rollCradle(true, sequence(0.999, 0.03))).toBe(false);
  });

  it("benennt nur eigene Würfe als Schwangerschaft", () => {
    expect(isCradleLabel(cradleLabel(true))).toBe(true);
    expect(yesNoAnswer(cradleLabel(false), true)).toBe("Schwanger");
    expect(yesNoAnswer(cradleLabel(false), false)).toBe("Nicht schwanger");
    expect(isCradleLabel("Wiegenorakel · mit Verhütung")).toBe(true);
    expect(yesNoAnswer("Folgt uns jemand?", true)).toBe("Ja");
  });
});
