import { describe, expect, it } from "vitest";
import { formatTemperature, parseTemperature, WEATHER, weatherPath } from "./weather";

describe("Wetter", () => {
  it("zeigt bei klarer Nacht Sterne statt Sonne", () => {
    expect(weatherPath("klar", 12 * 60)).toBe(WEATHER[0].d);
    expect(weatherPath("klar", 23 * 60)).not.toBe(WEATHER[0].d);
    expect(weatherPath("regen", 23 * 60)).toBe(weatherPath("regen", 12 * 60));
    expect(weatherPath("quatsch", 0)).toBe("");
  });

  it("liest die Temperatur", () => {
    expect(parseTemperature("")).toBeNull();
    expect(parseTemperature("-3")).toBe(-3);
    expect(parseTemperature("−3")).toBe(-3);
    expect(parseTemperature("4,6")).toBe(5);
    expect(parseTemperature("warm")).toBeUndefined();
    expect(parseTemperature("200")).toBeUndefined();
    expect(formatTemperature(-2)).toBe("−2°");
    expect(formatTemperature(4)).toBe("4°");
  });
});
