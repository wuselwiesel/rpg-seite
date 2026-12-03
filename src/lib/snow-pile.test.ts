import { describe, expect, it } from "vitest";
import { blowAway, wipePoints } from "./snow-pile";

const full = () => new Float32Array(20).fill(10);

describe("blowAway", () => {
  it("räumt in der Mitte alles weg und lässt Entferntes liegen", () => {
    const pile = full();
    const blown = blowAway(pile, 60, 6, 24);
    expect(pile[10]).toBe(0);
    expect(pile[0]).toBe(10);
    expect(pile[19]).toBe(10);
    expect(blown.length).toBeGreaterThan(0);
  });

  it("wirbelt auf leerem Boden nichts auf", () => {
    expect(blowAway(new Float32Array(20), 60, 6, 24)).toEqual([]);
  });

  it("bleibt am Bildrand innerhalb der Decke", () => {
    const pile = full();
    expect(() => blowAway(pile, -5, 6, 30)).not.toThrow();
    expect(() => blowAway(pile, 500, 6, 30)).not.toThrow();
    expect(pile.length).toBe(20);
  });
});

describe("wipePoints", () => {
  it("füllt eine schnelle Bewegung lückenlos auf", () => {
    expect(wipePoints(0, 30, 10)).toEqual([10, 20, 30]);
    expect(wipePoints(30, 0, 10)).toEqual([20, 10, 0]);
  });

  it("liefert auch ohne Bewegung einen Punkt", () => {
    expect(wipePoints(5, 5, 10)).toEqual([5]);
  });
});
