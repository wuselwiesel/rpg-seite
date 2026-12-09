import { describe, expect, it } from "vitest";
import { PRICES_DARK, PRICES_HEAVY, PRICES_MILD, PRICES_SEVERE, drawPrice } from "./spell-price";

const first = () => 0;
const last = () => 0.999999;

describe("Preis eines Zaubers", () => {
  it("verlangt unter Stufe 3 keinen Preis, außer bei Dunkler Magie", () => {
    expect(drawPrice({ level: 1, branch: "natur", failed: false })).toBeNull();
    expect(drawPrice({ level: 2, branch: "zauberei", failed: true })).toBeNull();
    expect(PRICES_DARK).toContain(drawPrice({ level: 1, branch: "dunkel", failed: false }, first));
  });

  it("Stufe 3 zieht leichte, Stufe 4 schwere Preise", () => {
    expect(drawPrice({ level: 3, branch: "zauberei", failed: false }, first)).toBe(PRICES_MILD[0]);
    expect(drawPrice({ level: 3, branch: "zauberei", failed: false }, last)).toBe(PRICES_MILD[PRICES_MILD.length - 1]);
    expect(drawPrice({ level: 4, branch: "geist", failed: false }, first)).toBe(PRICES_HEAVY[0]);
  });

  it("Bei Misserfolg etwas härter", () => {
    expect(PRICES_HEAVY).toContain(drawPrice({ level: 3, branch: "zauberei", failed: true }, first));
    expect(drawPrice({ level: 4, branch: "geist", failed: true }, first)).toBe(PRICES_SEVERE[0]);
    expect(drawPrice({ level: 4, branch: "geist", failed: true }, last)).toBe(PRICES_SEVERE[PRICES_SEVERE.length - 1]);
    expect(PRICES_MILD).toContain(drawPrice({ level: 1, branch: "dunkel", failed: true }, last));
  });

  it("Dunkle Magie mischt ihre eigenen Preise dazu", () => {
    expect(drawPrice({ level: 3, branch: "dunkel", failed: false }, first)).toBe(PRICES_DARK[0]);
    expect(drawPrice({ level: 3, branch: "dunkel", failed: false }, last)).toBe(PRICES_MILD[PRICES_MILD.length - 1]);
  });
});
