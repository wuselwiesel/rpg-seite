import { describe, expect, it } from "vitest";
import { applyWound, attackStages, canBite, canForceHit, canTakeWolfForm, combatMight, defendedStages, hasCombat, healthOf, drinkHeal, drinksBlood, isAttackTalent, isLockedCondition, restBonus, restLeft, restRule, rollMargin, rollSpecialFor, wolfPause } from "./combat";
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

  it("Schaden: 1 Stufe, 2 bei großem Abstand oder einer 1, +1 für Übernatürliche gegen Menschen", () => {
    expect(rollMargin(7, 15)).toBe(8);
    expect(rollMargin(16, 15)).toBe(0);
    expect(attackStages({ margin: 3, result: 12, attackerRace: "bladel", targetRace: "bllyk" })).toBe(1);
    expect(attackStages({ margin: 5, result: 10, attackerRace: "bladel", targetRace: "bllyk" })).toBe(2);
    expect(attackStages({ margin: 0, result: 1, attackerRace: "blmensch", targetRace: "bllyk" })).toBe(2);
    expect(attackStages({ margin: 2, result: 12, attackerRace: "bllyk", targetRace: "blmensch" })).toBe(2);
    expect(attackStages({ margin: 6, result: 4, attackerRace: "blhybrid", targetRace: "blhalb" })).toBe(3);
  });

  it("Abwehr: mindestens so gut wie der Angriff wehrt ab, Einstecken nimmt eine Stufe weg", () => {
    expect(defendedStages({ choice: "ausweichen", success: true, margin: 4, attackMargin: 4, stages: 2 })).toBe(0);
    expect(defendedStages({ choice: "ausweichen", success: true, margin: 3, attackMargin: 4, stages: 2 })).toBe(2);
    expect(defendedStages({ choice: "parieren", success: false, margin: 0, attackMargin: 0, stages: 1 })).toBe(1);
    expect(defendedStages({ choice: "einstecken", success: true, margin: 9, attackMargin: 1, stages: 2 })).toBe(1);
    expect(defendedStages({ choice: "einstecken", success: true, margin: 9, attackMargin: 1, stages: 1 })).toBe(0);
    expect(defendedStages({ choice: "einstecken", success: false, margin: 0, attackMargin: 1, stages: 2 })).toBe(2);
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
    // Wolfsgestalt und Pflock je eine Stufe mehr, höchstens 4
    expect(attackStages({ margin: 2, result: 8, attackerRace: "bllyk", targetRace: "bladel", wolf: true })).toBe(2);
    expect(attackStages({ margin: 2, result: 8, attackerRace: "blmensch", targetRace: "blgeb", stake: true })).toBe(2);
    expect(attackStages({ margin: 2, result: 8, attackerRace: "blmensch", targetRace: "bllyk", stake: true })).toBe(1);
    expect(attackStages({ margin: 6, result: 3, attackerRace: "blhybrid", targetRace: "blmensch", wolf: true })).toBe(4);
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

  it("Kampfmacht des Blutadels nach Rang", () => {
    expect(combatMight("bladel", "haupt")).toBe(3);
    expect(combatMight("bladel", "patron")).toBe(2);
    expect(combatMight("bladel", "mitglied")).toBe(1);
    expect(combatMight("bladel", "")).toBe(1);
    expect(combatMight("blgeb", "patron")).toBe(0);
    expect(combatMight("blungeb", "soeldner")).toBe(0);
    expect(combatMight("bladel", "patron", 2)).toBe(4);
    expect(combatMight("bladel", "haupt", 7)).toBe(6);
  });
});
