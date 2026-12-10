import { describe, expect, it } from "vitest";
import { rollModifier } from "./dice-conditions";
import { cravingModifier, stagedNature } from "./nature-stages";
import { HYBRID_NATURE } from "./natures";

const sum = (b: Record<string, number | undefined>) => Object.values(b).reduce<number>((s, v) => s + (v ?? 0), 0);
const hybrid = { race: "hybrid", status: "jung", rank: "frei" };

describe("Hybrid (Pinewood)", () => {
  it("ist stärker als Werwolf (+14) und Vampir (+16)", () => {
    expect(sum(HYBRID_NATURE.bonuses)).toBe(21);
    expect(HYBRID_NATURE.bonuses.SB).toBe(-6);
  });

  it("Vollmond und Blutdurst wirken beide", () => {
    expect(cravingModifier("vollmond", 4, hybrid)).toBe(-9);
    expect(cravingModifier("blutdurst", 1, hybrid)).toBe(-5);
    expect(cravingModifier("betrunken", 1, hybrid)).toBeNull();
    expect(cravingModifier("vollmond", 2, { ...hybrid, rank: "gebunden" })).toBe(-7);
    expect(stagedNature("hybrid")?.defaultStatus).toBe("jung");
  });

  it("beide zugleich: der stärkere zählt und −2 dazu", () => {
    const sb = ["Selbstbeherrschung"];
    expect(rollModifier([{ condition_id: "vollmond", level: "sehr_stark" }], sb, hybrid)).toBe(-9);
    expect(rollModifier([{ condition_id: "vollmond", level: "sehr_stark" }, { condition_id: "blutdurst", level: "leicht" }], sb, hybrid)).toBe(-11);
  });

  it("Werwolf rechnet wie bisher", () => {
    const wolf = { race: "werwolf", status: "jungwolf", rank: "beta" };
    expect(rollModifier([{ condition_id: "vollmond", level: "mittel" }], ["Selbstbeherrschung"], wolf)).toBe(-5);
  });
});
