import { describe, expect, it } from "vitest";
import { applyWound, attackStages, attackValue, boundBonus, canBite, canForceHit, canTakeWolfForm, defenseValue, hardnessOf, hasCombat, hitChance, masterPower, healthOf, drinkHeal, drinksBlood, isAttackTalent, isLockedCondition, restBonus, restLeft, restRule, rollSpecialFor, splitCombatCondition, wolfPause } from "./combat";
import { conditionText } from "./dice-conditions";

describe("Kampf", () => {
  it("Angriff nur mit Nahkampf, Waffenkampf oder Biss; beißen nur übernatürliche Wesen", () => {
    expect(isAttackTalent("Biss")).toBe(true);
    expect(isAttackTalent("Ausweichen")).toBe(false);
    expect(isAttackTalent(null)).toBe(false);
    expect(canBite("bladel")).toBe(true);
    expect(canBite("blmensch")).toBe(false);
    expect(canBite("blhalb")).toBe(false);
  });

  const fighter = (race: string, rank = "", status = "", strength = 12, bound = 0) => ({ race, rank, status, strength, bound });
  const human = fighter("blmensch");
  const patron = fighter("bladel", "patron", "erwachsen", 12, 1);
  const hybrid = fighter("blhybrid", "", "jung");

  it("Angriff: Können doppelt, Stärke nur bei Übernatürlichen (Nahkampf, Biss), Waffen zählen das Wesen halb", () => {
    expect(attackValue("Nahkampf", 11, human).total).toBe(22);
    // 22 Können + 12 Stärke + 60 Wesen + 10 Patron + 5 erwachsen + 3 Gebundene
    expect(attackValue("Nahkampf", 11, patron).total).toBe(112);
    expect(attackValue("Waffenkampf", 11, patron).total).toBe(70);
    expect(attackValue("Nahkampf", 11, patron).parts.map((p) => p.label)).toEqual(["Können", "Stärke", "Wesen", "Rang", "Alter", "Gebundene"]);
    expect(boundBonus(7)).toBe(9);
  });

  it("Abwehr und Härte: Blutadel sehr stark, Hybride noch stärker, Gebundene stecken mehr weg als Ungebundene", () => {
    expect(defenseValue(12, human).total).toBe(74);
    expect(defenseValue(12, hybrid).total).toBe(164);
    expect(defenseValue(12, fighter("bladel", "haupt", "erwachsen")).total).toBe(154);
    expect(hardnessOf(human)).toBe(0);
    expect(hardnessOf(fighter("blungeb"))).toBeLessThan(hardnessOf(fighter("blgeb")));
    expect(hardnessOf(fighter("bladel", "haupt"))).toBeLessThan(hardnessOf(hybrid));
    // Auch ohne Rang liegt der Hybrid über dem Haupt eines Hauses
    expect(attackValue("Nahkampf", 12, hybrid).total).toBeGreaterThan(attackValue("Nahkampf", 12, fighter("bladel", "haupt", "alt")).total);
    expect(defenseValue(12, hybrid).total).toBeGreaterThan(defenseValue(12, fighter("bladel", "haupt", "alt")).total);
    expect(masterPower("haupt")).toBe("haupt");
    expect(masterPower("mitglied")).toBe("adel");
    expect(masterPower("")).toBe("adel");
  });

  it("Treffer: Überschuss über Abwehr und Härte gibt 1 bis 3 Stufen, Glückstreffer ab 96", () => {
    const vs = { value: 100, defense: 120, hardness: 25 };
    expect(attackStages({ ...vs, roll: 45 })).toBe(0);
    expect(attackStages({ ...vs, roll: 46 })).toBe(1);
    expect(attackStages({ ...vs, roll: 75 })).toBe(1);
    expect(attackStages({ ...vs, roll: 76 })).toBe(2);
    expect(attackStages({ ...vs, roll: 100, ignoreHardness: true })).toBe(3);
    expect(attackStages({ ...vs, roll: 100, ignoreHardness: true, extra: 1 })).toBe(4);
    expect(attackStages({ value: 20, defense: 150, hardness: 30, roll: 95 })).toBe(0);
    expect(attackStages({ value: 20, defense: 150, hardness: 30, roll: 96 })).toBe(1);
    expect(attackStages({ value: 20, defense: 150, hardness: 30, roll: 1, sure: true })).toBe(1);
    expect(hitChance({ value: 20, defense: 150, hardness: 30 })).toBe(5);
  });

  it("Ein Mensch hat gegen den Blutadel kaum eine Chance, der Blutadel trifft ihn immer schwer", () => {
    const strike = (a: typeof human, d: typeof human) => ({ value: attackValue("Nahkampf", 12, a).total, defense: defenseValue(12, d).total, hardness: hardnessOf(d) });
    expect(hitChance(strike(human, patron))).toBe(5);
    expect(hitChance(strike(patron, human))).toBe(100);
    expect(attackStages({ ...strike(patron, human), roll: 1 })).toBeGreaterThanOrEqual(2);
  });

  it("Verletzt steigt; über „Sehr stark“ hinaus ist man kampfunfähig", () => {
    expect(applyWound(null, 1)).toEqual({ level: "leicht", knockedOut: false });
    expect(applyWound("leicht", 2)).toEqual({ level: "stark", knockedOut: false });
    expect(applyWound("stark", 1)).toEqual({ level: "sehr_stark", knockedOut: false });
    expect(applyWound("sehr_stark", 1)).toEqual({ level: "sehr_stark", knockedOut: true });
    expect(applyWound("stark", 3)).toEqual({ level: "sehr_stark", knockedOut: true });
    expect(applyWound("mittel", 0)).toEqual({ level: "mittel", knockedOut: false });
  });

  it("Treffen lassen erst nach 12 Stunden oder 3 Beiträgen", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    expect(canForceHit("2026-12-10T11:00:00Z", 2, now)).toBe(false);
    expect(canForceHit("2026-12-10T11:00:00Z", 3, now)).toBe(true);
    expect(canForceHit("2026-12-09T23:00:00Z", 0, now)).toBe(true);
  });

  it("Kampfunfähig steht ohne Stufe am Wurf", () => {
    expect(conditionText([{ condition_id: "kampfunfaehig", level: "leicht" }, { condition_id: "verletzt", level: "stark" }])).toBe("Verletzt (stark), Kampfunfähig");
  });

  it("Erholen dauert je nach Natur 1 bis 4 Nachrichten, mit Zuschlag auf Konstitution", () => {
    expect(restRule("blmensch")).toEqual({ needed: 4, bonus: -2, thirst: false });
    expect(restRule("none").needed).toBe(4);
    expect(restRule("blhalb").needed).toBe(3);
    expect(restRule("bllyk").needed).toBe(3);
    expect(restRule("blgeb").needed).toBe(2);
    expect(restRule("bladel")).toEqual({ needed: 1, bonus: 2, thirst: false });
    expect(restRule("blhybrid").needed).toBe(1);
    expect(restBonus("blungeb", "stark")).toBe(-2);
    expect(restBonus("blungeb", "mittel")).toBe(0);
    expect(restBonus("bladel", "sehr_stark")).toBe(2);
    expect(restLeft(3, 1)).toBe(2);
    expect(restLeft(2, 5)).toBe(0);
  });

  it("Besonderheiten: Wolfsgestalt, Pflock und Feuer, Trinken, Jagdgesicht", () => {
    expect(canTakeWolfForm("blhybrid", [])).toBe(true);
    expect(canTakeWolfForm("bllyk", [{ condition_id: "wut", level: "leicht" }])).toBe(false);
    expect(canTakeWolfForm("bllyk", [{ condition_id: "vollmond", level: "mittel" }])).toBe(true);
    expect(canTakeWolfForm("blmensch", [{ condition_id: "wut", level: "sehr_stark" }])).toBe(false);
    expect(wolfPause("bllyk", "erste")).toBe(1);
    expect(wolfPause("bllyk", "alt")).toBe(0);
    expect(drinksBlood("blgeb")).toBe(true);
    expect(drinksBlood("bllyk")).toBe(false);
    expect(drinkHeal("blhalb")).toBe(2);
    expect(drinkHeal("blmensch")).toBe(1);
    expect(rollSpecialFor("Waffenkampf", "blmensch")).toBe("pflock");
    expect(rollSpecialFor("Charisma", "bladel")).toBe("jagdgesicht");
    expect(rollSpecialFor("Charisma", "blgeb")).toBeNull();
    expect(isLockedCondition("rune")).toBe(true);
    expect(isLockedCondition("wolfsgestalt")).toBe(false);
  });

  it("Lebenskraft folgt aus Verletzt", () => {
    expect(healthOf([])).toBe(5);
    expect(healthOf([{ condition_id: "verletzt", level: "leicht" }])).toBe(4);
    expect(healthOf([{ condition_id: "verletzt", level: "sehr_stark" }])).toBe(1);
    expect(healthOf([{ condition_id: "verletzt", level: "sehr_stark" }, { condition_id: "kampfunfaehig", level: "leicht" }])).toBe(0);
    expect(hasCombat([{ name: "Nahkampf" }])).toBe(true);
    expect(hasCombat([{ name: "Klettern" }])).toBe(false);
  });

  it("Angriff ohne Zustände: der Ausgang gilt als Ergebnis, alte Zustandstexte bleiben Zustände", () => {
    expect(splitCombatCondition("Abwehr 99, Härte 25: getroffen", "attack")).toEqual({ conditions: null, outcome: "Abwehr 99, Härte 25: getroffen" });
    expect(splitCombatCondition("Verletzt (stark)", "attack")).toEqual({ conditions: "Verletzt (stark)", outcome: null });
  });
});
