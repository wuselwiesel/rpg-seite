import { describe, expect, it } from "vitest";
import { daysToFullMoon, mainPhases, moonOn, moonPath, phaseTime } from "./moon";

const days = (y: number, m: number) => mainPhases(y, m).map((p) => `${p.day}:${p.phase}`);

describe("Mondphasen", () => {
  it("trifft bekannte Zeitpunkte auf wenige Minuten", () => {
    // Vollmond am 25. Januar 2024, 17:54 UTC (k = 297,5 ab Januar 2000)
    expect(Math.abs(phaseTime(297.5) - Date.UTC(2024, 0, 25, 17, 54))).toBeLessThan(5 * 60_000);
  });

  it("nennt die Tage nach deutscher Zeit", () => {
    expect(days(2026, 12)).toEqual(["1:3", "9:0", "17:1", "24:2", "30:3"]);
    expect(days(2024, 1)).toEqual(["4:3", "11:0", "18:1", "25:2"]);
  });

  it("kennt den Mond jedes Tages", () => {
    expect(moonOn(2026, 12, 24)).toMatchObject({ main: 2, name: "Vollmond", fraction: 0.5, direction: null });
    expect(moonOn(2026, 12, 5)).toMatchObject({ main: null, name: "Sichel", direction: "abnehmend" });
    expect(moonOn(2026, 12, 12)).toMatchObject({ name: "Sichel", direction: "zunehmend" });
    expect(moonOn(2026, 12, 20)).toMatchObject({ name: "Fast voll", direction: "zunehmend" });
    const f = moonOn(2026, 12, 5).fraction;
    expect(f).toBeGreaterThan(0.75);
    expect(f).toBeLessThan(1);
  });

  it("zählt bis zum Vollmond, auch über den Monat hinaus", () => {
    expect(daysToFullMoon(2026, 12, 5)).toBe(19);
    expect(daysToFullMoon(2026, 12, 24)).toBe(0);
    expect(daysToFullMoon(2026, 12, 25)).toBeGreaterThan(27);
  });

  it("zeichnet bei Neumond nichts", () => {
    expect(moonPath(0, 10)).toBe("");
    expect(moonPath(0.5, 10)).toContain("A10.00 10");
  });
});
