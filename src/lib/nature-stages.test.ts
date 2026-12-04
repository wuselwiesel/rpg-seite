import { describe, expect, it } from "vitest";
import { effectLines, rollModifier } from "./dice-conditions";
import { applyRace, emptySheet, normalizeSheet, setNatureRank, setNatureStatus } from "./sheet-rules";

const moon = [{ condition_id: "vollmond", level: "mittel" }];
const wolf = (status: string, rank = "") => ({ race: "werwolf", status, rank });

describe("Status und Rang im ChaBo", () => {
  it("setzt die Selbstbeherrschung nach dem Status", () => {
    const sheet = applyRace(emptySheet(), "werwolf");
    expect(setNatureStatus(sheet, "welpe").attrBonus.SB).toBe("-4");
    expect(setNatureStatus(sheet, "altwolf").attrBonus.SB).toBe("");
  });

  it("gibt die Boni des Rangs dazu und nimmt sie wieder weg", () => {
    const sheet = applyRace(emptySheet(), "werwolf");
    const alpha = setNatureRank(sheet, "alpha");
    expect([alpha.attrBonus.MU, alpha.attrBonus.CH]).toEqual(["4", "2"]);
    const omega = setNatureRank(alpha, "omega");
    expect([omega.attrBonus.MU, omega.attrBonus.CH, omega.attrBonus.IN]).toEqual(["3", "1", "1"]);
    expect(applyRace(omega, "none").attrBonus.IN).toBe("");
  });

  it("rechnet das Clanoberhaupt auf den Status", () => {
    const sheet = setNatureRank(applyRace(emptySheet(), "vampir"), "oberhaupt");
    expect(sheet.attrBonus.SB).toBe("-1");
    expect(setNatureStatus(sheet, "uralt").attrBonus.SB).toBe("1");
  });

  it("lässt bestehende Bögen ohne Status bei ihren Werten", () => {
    const old = normalizeSheet({ race: "werwolf", attrBonus: { SB: "-5" } });
    expect(old.natureStatus).toBe("");
    expect(old.attrBonus.SB).toBe("-5");
    expect(setNatureRank(old, "alpha").attrBonus.SB).toBe("-5");
  });

  it("verwirft Status und Rang, die nicht zur Natur passen", () => {
    const d = normalizeSheet({ race: "vampir", natureStatus: "welpe", natureRank: "alpha" });
    expect([d.natureStatus, d.natureRank]).toEqual(["", ""]);
  });
});

describe("Vollmond und Blutdurst", () => {
  it("richtet die Selbstbeherrschung beim Werwolf nach Status und Rang", () => {
    expect(rollModifier(moon, ["Selbstbeherrschung"], wolf("welpe"))).toBe(-8);
    expect(rollModifier(moon, ["Selbstbeherrschung"], wolf("altwolf"))).toBe(-1);
    expect(rollModifier(moon, ["Selbstbeherrschung"], wolf("altwolf", "omega"))).toBe(-2);
    // ohne Status zählt Jungwolf
    expect(rollModifier(moon, ["Selbstbeherrschung"], wolf(""))).toBe(-5);
  });

  it("lässt andere Attribute, andere Zustände und Menschen unverändert", () => {
    expect(rollModifier(moon, ["Intelligenz"], wolf("welpe"))).toBe(-4);
    expect(rollModifier(moon, ["Selbstbeherrschung"], { race: "none", status: "", rank: "" })).toBe(-4);
    expect(rollModifier([{ condition_id: "blutdurst", level: "mittel" }], ["Selbstbeherrschung"], wolf("welpe"))).toBe(-4);
  });

  it("nennt in der Beschreibung den eigenen Wert", () => {
    expect(effectLines("vollmond", "stark", wolf("welpe"))[0]).toBe("Schwerer (−10): Selbstbeherrschung");
    expect(effectLines("vollmond", "leicht", wolf("altwolf")).join(" ")).not.toContain("Selbstbeherrschung");
  });
});
