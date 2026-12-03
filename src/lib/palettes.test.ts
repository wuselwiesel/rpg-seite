import { describe, expect, it } from "vitest";
import { clampSnowAmount, isWinterSeason, snowFlakeCount } from "./palettes";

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
