import { describe, expect, it } from "vitest";
import { effectiveClock, fullDay, moveSceneDay, readSceneTime, type SceneClockRow } from "./scene-clock";
import { DEFAULT_CALENDAR } from "./wiki-calendar";
import type { ClockRow } from "./world-clock";

const own = { months: [{ name: "Frostmond", days: 30 }], era: "n. G." };
const read = (fields: Record<string, string>, calendar = DEFAULT_CALENDAR) => readSceneTime(calendar, (n) => fields[n] ?? "");

describe("effectiveClock", () => {
  const world: ClockRow = { open_to_all: true, speed: "schnell", running: true, year: 2026, month: 12, day: 5, minute: 100, anchor_at: "2026-12-05T10:00:00Z" };
  const scene: SceneClockRow = { speed: "normal", running: false, minute: 500, anchor_at: "2026-12-05T11:00:00Z", weather: "regen", temperature: 4 };

  it("nimmt die eigene Uhrzeit der Szene, ohne eigenes Datum", () => {
    expect(effectiveClock(scene, world)).toMatchObject({ minute: 500, running: false, open_to_all: true, year: null, day: null });
  });
  it("läuft ohne eigene Zeit mit der Welt", () => {
    expect(effectiveClock(null, world)).toBe(world);
    expect(effectiveClock({ ...scene, minute: null, anchor_at: null }, world)).toBe(world);
  });
});

describe("Tag der Szene", () => {
  const day = (year: number, month: number | null, d: number | null) => ({ year, month, day: d });

  it("braucht Monat und Tag für Wochentag und Mond", () => {
    expect(fullDay(day(2026, 12, 9))).toEqual(day(2026, 12, 9));
    expect(fullDay(day(2026, 12, null))).toBeNull();
    expect(fullDay(null)).toBeNull();
  });
  it("behält beim Verlegen ein späteres Ende und verwirft ein überholtes", () => {
    const dates = { start: day(2026, 12, 1), end: day(2026, 12, 10) };
    expect(moveSceneDay(dates, { year: 2026, month: 12, day: 5 }).end).toEqual(day(2026, 12, 10));
    expect(moveSceneDay(dates, { year: 2026, month: 12, day: 10 }).end).toBeNull();
    expect(moveSceneDay(dates, { year: 2027, month: 1, day: 1 }).end).toBeNull();
  });
});

describe("readSceneTime", () => {
  it("liest Tag, Uhrzeit, Wetter und Grad", () => {
    expect(read({ scene_date: "2026-12-05", scene_time: "16:18", scene_weather: "schnee", scene_temperature: "-2" })).toEqual({
      date: { year: 2026, month: 12, day: 5 },
      minute: 978,
      weather: "schnee",
      temperature: -2,
    });
  });
  it("lässt alles weg, was leer ist", () => {
    expect(read({})).toEqual({ date: null, minute: null, weather: null, temperature: null });
  });
  it("nimmt bei eigenem Kalender die drei Felder", () => {
    expect(read({ date_year: "1432", date_month: "1", date_day: "12" }, own)).toMatchObject({ date: { year: 1432, month: 1, day: 12 } });
    expect(read({ date_year: "1432" }, own)).toHaveProperty("error");
  });
  it("meldet Unsinn", () => {
    expect(read({ scene_date: "2026-02-30" })).toHaveProperty("error");
    expect(read({ scene_time: "25:00" })).toHaveProperty("error");
    expect(read({ scene_temperature: "warm" })).toHaveProperty("error");
    expect(read({ scene_weather: "hagel" })).toMatchObject({ weather: null });
  });
});
