import { describe, expect, it } from "vitest";
import { rollModifier } from "./dice-conditions";
import { cravingModifier, natureRank, stagedNature } from "./nature-stages";
import { BLOODLINES_NATURES, KNOWN_NATURES, parseNatureConfig } from "./natures";

const sum = (b: Record<string, number | undefined>) => Object.values(b).reduce<number>((s, v) => s + (v ?? 0), 0);
const total = (id: string) => sum(BLOODLINES_NATURES.find((n) => n.id === id)!.bonuses);
const sb = ["Selbstbeherrschung"];

describe("Wesen in Bloodlines", () => {
  it("Summen: Mensch 0 bis Hybrid, Hybrid ein Tick über Blutadel", () => {
    expect(total("blmensch")).toBe(0);
    expect(total("blhalb")).toBe(10);
    expect(total("blungeb")).toBe(12);
    expect(total("blgeb")).toBe(14);
    expect(total("bladel")).toBe(20);
    expect(total("bllyk")).toBe(15);
    expect(total("blhybrid")).toBe(21);
  });

  it("Gebundene liegen mit der Macht des Meisters über Ungebundenen", () => {
    const power = (rank: string) => sum(natureRank("blgeb", rank)!.bonuses);
    expect(power("haupt")).toBe(3);
    expect(power("adel")).toBe(1);
    expect(total("blgeb") + power("adel")).toBeGreaterThan(total("blungeb"));
    expect(natureRank("blgeb", "abtruennig")?.extra).toBe(1);
  });

  it("die Liste übersteht das Speichern in der Welt (Ids bleiben, Mensch ohne Boni)", () => {
    const parsed = parseNatureConfig(BLOODLINES_NATURES);
    expect(parsed.map((n) => n.id)).toEqual(BLOODLINES_NATURES.map((n) => n.id));
    expect(parsed[0].bonuses).toEqual({});
    expect(KNOWN_NATURES.some((n) => n.id === "bladel")).toBe(true);
  });

  it("Lykanthrop: Wut, Erregung und Vollmond lassen die Natur durchschlagen", () => {
    const wolf = { race: "bllyk", status: "erfahren", rank: "rudel" };
    expect(cravingModifier("wut", 2, wolf)).toBe(-4);
    expect(cravingModifier("erregung", 1, wolf)).toBe(-3);
    expect(cravingModifier("vollmond", 4, wolf)).toBe(-6);
    expect(cravingModifier("blutdurst", 1, wolf)).toBeNull();
    expect(rollModifier([{ condition_id: "wut", level: "mittel" }, { condition_id: "vollmond", level: "leicht" }], sb, wolf)).toBe(-6);
  });

  it("Hybrid: alle vier, Blutadel nur Blutdurst, Mensch und Halbsterblich nichts", () => {
    const hy = { race: "blhybrid", status: "gefestigt", rank: "" };
    for (const id of ["blutdurst", "wut", "erregung", "vollmond"]) expect(cravingModifier(id, 1, hy)).toBe(-2);
    expect(cravingModifier("blutdurst", 4, { race: "bladel", status: "alt", rank: "" })).toBe(-2);
    expect(cravingModifier("wut", 4, { race: "bladel", status: "alt", rank: "" })).toBeNull();
    expect(stagedNature("blmensch")).toBeNull();
    expect(stagedNature("blhalb")).toBeNull();
  });
});
