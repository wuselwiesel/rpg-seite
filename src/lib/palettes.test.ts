import { describe, expect, it } from "vitest";
import { applyWinterSeason, clampSnowAmount, isWinterSeason, snowFlakeCount } from "./palettes";

describe("isWinterSeason", () => {
  it("gilt vom 1. Dezember bis 6. Januar", () => {
    expect(isWinterSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isWinterSeason(new Date(2026, 11, 31))).toBe(true);
    expect(isWinterSeason(new Date(2027, 0, 6))).toBe(true);
  });
  it("gilt sonst nicht", () => {
    expect(isWinterSeason(new Date(2027, 0, 7))).toBe(false);
    expect(isWinterSeason(new Date(2026, 10, 30))).toBe(false);
    expect(isWinterSeason(new Date(2026, 6, 15))).toBe(false);
  });
});

describe("Stärke des Schneefalls", () => {
  it("hält den Regler zwischen 10 und 100 und fängt Unsinn ab", () => {
    expect(clampSnowAmount(0)).toBe(10);
    expect(clampSnowAmount(250)).toBe(100);
    expect(clampSnowAmount("65")).toBe(65);
    expect(clampSnowAmount("abc")).toBe(50);
    expect(clampSnowAmount(null)).toBe(50);
  });
  it("bei 50 so viele Flocken wie bisher, bei 10 ein Fünftel, bei 100 das Doppelte", () => {
    const area = 1024 * 768;
    const base = snowFlakeCount(area, 50);
    expect(base).toBe(56);
    expect(snowFlakeCount(area, 100)).toBe(base * 2);
    expect(snowFlakeCount(area, 10)).toBe(Math.round((base * 10) / 50));
  });
  it("rechnet die Fläche ein und lässt nie ganz ohne Flocken", () => {
    expect(snowFlakeCount(375 * 812, 50)).toBe(30);
    expect(snowFlakeCount(4000 * 3000, 50)).toBe(110);
    expect(snowFlakeCount(100, 10)).toBeGreaterThanOrEqual(6);
  });
});

function fakeStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => void (data[k] = v),
    removeItem: (k: string) => void delete data[k],
  };
}

describe("applyWinterSeason", () => {
  it("setzt in der Winterzeit für alle „Winter“ – auch bei eigener Palette – und merkt sich die alte", () => {
    const own = fakeStorage({ palette: "dusk" });
    expect(applyWinterSeason(own, new Date(2026, 11, 3))).toBe("winter");
    expect(own.data.palette).toBe("winter");
    expect(own.data["wortwinkel:winter-restore"]).toBe("dusk");
    const none = fakeStorage();
    expect(applyWinterSeason(none, new Date(2026, 11, 3))).toBe("winter");
    expect(none.data["wortwinkel:winter-restore"]).toBe("-");
  });
  it("lässt eine spätere eigene Wahl in derselben Winterzeit in Ruhe", () => {
    const s = fakeStorage({ palette: "dusk" });
    applyWinterSeason(s, new Date(2026, 11, 3));
    // Wahl im Auswahlfeld: Palette gesetzt, Rückstell-Merker entfernt
    s.setItem("palette", "lagoon");
    s.removeItem("wortwinkel:winter-restore");
    expect(applyWinterSeason(s, new Date(2026, 11, 20))).toBe("lagoon");
    expect(applyWinterSeason(s, new Date(2027, 0, 5))).toBe("lagoon");
    expect(applyWinterSeason(s, new Date(2027, 1, 1))).toBe("lagoon");
  });
  it("stellt nach der Winterzeit die frühere Palette wieder her", () => {
    const s = fakeStorage({ palette: "dusk" });
    applyWinterSeason(s, new Date(2026, 11, 3));
    expect(applyWinterSeason(s, new Date(2027, 0, 7))).toBe("dusk");
    expect(s.data.palette).toBe("dusk");
    expect(s.data["wortwinkel:winter-restore"]).toBeUndefined();
    const none = fakeStorage();
    applyWinterSeason(none, new Date(2026, 11, 3));
    expect(applyWinterSeason(none, new Date(2027, 0, 7))).toBeNull();
    expect(none.data.palette).toBeUndefined();
  });
  it("beginnt im nächsten Winter von vorn und tut außerhalb der Winterzeit nichts", () => {
    const s = fakeStorage({ palette: "dusk" });
    expect(applyWinterSeason(s, new Date(2026, 6, 1))).toBe("dusk");
    applyWinterSeason(s, new Date(2026, 11, 3));
    applyWinterSeason(s, new Date(2027, 0, 7));
    expect(applyWinterSeason(s, new Date(2027, 11, 2))).toBe("winter");
  });
  it("lässt sich als Text in die Seite einsetzen", () => {
    const run = new Function("storage", "date", `return (${applyWinterSeason.toString()})(storage, date)`);
    const s = fakeStorage({ palette: "cocoa" });
    expect(run(s, new Date(2026, 11, 3))).toBe("winter");
  });
});
