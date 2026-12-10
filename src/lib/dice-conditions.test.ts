import { describe, expect, it } from "vitest";
import { applyConditionChanges, activeConditions, attrsForStat, conditionText, DICE_CONDITIONS, effectLines, formatModifier, isCondition, rollModifier } from "./dice-conditions";
import { ATTR_TABLE } from "./charakterbogen-stats";
import { DEFAULT_TALENTS } from "./talents";

const one = (id: string, level: string) => [{ condition_id: id, level }];

describe("Zustände", () => {
  it("kennt alle vierundzwanzig mit eigener Kennung und nur echten Attributen", () => {
    expect(DICE_CONDITIONS).toHaveLength(24);
    expect(new Set(DICE_CONDITIONS.map((c) => c.id)).size).toBe(24);
    const attrs = ATTR_TABLE.map((a) => a.name);
    for (const c of DICE_CONDITIONS) {
      expect([...c.harder, ...c.easier].every((a) => attrs.includes(a))).toBe(true);
      expect(c.harder.some((a) => c.easier.includes(a))).toBe(false);
    }
  });

  it("wirkt gezielt: schwerer je Stufe 2, leichter je Stufe 1, sonst nichts", () => {
    expect(rollModifier(one("betrunken", "stark"), ["Gewandtheit"])).toBe(-6);
    expect(rollModifier(one("betrunken", "stark"), ["Mut"])).toBe(3);
    expect(rollModifier(one("betrunken", "stark"), ["Charisma"])).toBe(0);
    expect(rollModifier(one("ausgeruht", "sehr_stark"), ["Glück"])).toBe(4);
  });

  it("Talente: Durchschnitt der beiden Attribute, halbe Werte weg von null", () => {
    const kuessen = attrsForStat("Küssen", DEFAULT_TALENTS)!;
    expect(kuessen).toEqual(["Charisma", "Gewandtheit"]);
    expect(rollModifier(one("betrunken", "mittel"), kuessen)).toBe(-2);
    expect(rollModifier(one("wut", "leicht"), ["Mut", "Intuition"])).toBe(1);
    expect(rollModifier(one("verletzt", "leicht"), ["Gewandtheit", "Mut"])).toBe(-1);
  });

  it("frei eingetippter Wert: jeder Zustand pauschal 2 je Stufe", () => {
    expect(attrsForStat(null, DEFAULT_TALENTS)).toBeNull();
    expect(attrsForStat("Irgendwas", DEFAULT_TALENTS)).toBeNull();
    expect(rollModifier(one("verletzt", "sehr_stark"), null)).toBe(-8);
    expect(rollModifier(one("adrenalin", "mittel"), null)).toBe(4);
  });

  it("mehrere Zustände zählen zusammen, Text in fester Reihenfolge", () => {
    const rows = [
      { condition_id: "verletzt", level: "leicht" },
      { condition_id: "betrunken", level: "stark" },
    ];
    expect(rollModifier(rows, ["Gewandtheit"])).toBe(-8);
    expect(conditionText(rows)).toBe("Betrunken (stark), Verletzt (leicht)");
  });

  it("Unbekanntes fällt weg, ohne Zustände ändert sich nichts", () => {
    expect(activeConditions(one("quatsch", "stark"))).toEqual([]);
    expect(activeConditions(one("betrunken", "extrem"))).toEqual([]);
    expect(conditionText([])).toBeNull();
    expect(rollModifier([], ["Mut"])).toBe(0);
    expect(isCondition("betrunken", "mittel")).toBe(true);
    expect(isCondition("betrunken", "")).toBe(false);
  });

  it("auch alle zusammen passen in das Feld am Wurf", () => {
    const all = conditionText(DICE_CONDITIONS.map((c) => ({ condition_id: c.id, level: "sehr_stark" })));
    expect(all!.length).toBeLessThanOrEqual(800);
  });

  it("Beschreibung und Vorzeichen", () => {
    expect(effectLines("wut", "mittel")).toEqual(["Schwerer (−4): Selbstbeherrschung, Intelligenz, Charisma", "Leichter (+2): Körperkraft, Mut"]);
    expect(effectLines("ausgeruht", "leicht")).toEqual(["Leichter (+1): alle Attribute"]);
    expect([formatModifier(4), formatModifier(-6), formatModifier(0)]).toEqual(["+4", "−6", "±0"]);
  });
});

describe("eigene Änderungen sofort anzeigen", () => {
  it("fügt hinzu, ändert und entfernt", () => {
    const rows = [{ condition_id: "betrunken", level: "leicht" }, { condition_id: "verletzt", level: "mittel" }];
    expect(applyConditionChanges(rows, { betrunken: "stark", verletzt: null, wut: "leicht" })).toEqual([
      { condition_id: "betrunken", level: "stark" },
      { condition_id: "wut", level: "leicht" },
    ]);
    expect(applyConditionChanges(rows, {})).toEqual(rows);
  });
});
