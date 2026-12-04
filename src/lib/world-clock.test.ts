import { describe, expect, it } from "vitest";
import { DEFAULT_CALENDAR } from "./wiki-calendar";
import { addDays, clockAt, dayPhase, formatClock, parseClock, skyBody, type ClockRow } from "./world-clock";

const own = { months: [{ name: "Frostmond", days: 30 }, { name: "Eismond", days: 20 }], era: "n. G." };
const row = (patch: Partial<ClockRow> = {}): ClockRow => ({ open_to_all: false, speed: "normal", running: true, year: 1432, month: 1, day: 12, minute: 600, anchor_at: "2026-12-04T12:00:00Z", ...patch });
const after = (minutes: number) => Date.parse("2026-12-04T12:00:00Z") + minutes * 60_000;

describe("addDays", () => {
  it("rechnet mit den Monaten der Welt über Monats- und Jahresgrenzen", () => {
    expect(addDays(own, { year: 1, month: 1, day: 30 }, 1)).toEqual({ year: 1, month: 2, day: 1 });
    expect(addDays(own, { year: 1, month: 2, day: 20 }, 1)).toEqual({ year: 2, month: 1, day: 1 });
    expect(addDays(own, { year: 1, month: 1, day: 1 }, 100)).toEqual({ year: 3, month: 1, day: 1 });
  });
  it("fängt ein Datum ab, das es im geänderten Kalender nicht mehr gibt", () => {
    expect(addDays(own, { year: 5, month: 12, day: 31 }, 0)).toEqual({ year: 5, month: 2, day: 20 });
  });
});

describe("clockAt", () => {
  it("läuft mit dem Tempo weiter", () => {
    expect(clockAt(row(), own, after(30)).minute).toBeCloseTo(630);
    expect(clockAt(row({ speed: "schnell" }), own, after(60))).toEqual({ date: { year: 1432, month: 1, day: 13 }, minute: 600 });
    expect(clockAt(row({ speed: "langsam" }), own, after(70)).minute).toBeCloseTo(610);
  });
  it("steht, wenn angehalten", () => {
    expect(clockAt(row({ running: false }), own, after(5000))).toEqual({ date: { year: 1432, month: 1, day: 12 }, minute: 600 });
  });
  it("kommt ohne Datum aus", () => {
    const time = clockAt(row({ year: null, month: null, day: null, minute: 1430 }), own, after(20));
    expect(time.date).toBeNull();
    expect(time.minute).toBeCloseTo(10);
  });
  it("zeigt ungestellt die deutsche Zeit, mit Datum nur beim gewöhnlichen Kalender", () => {
    const now = Date.parse("2026-12-04T12:00:00Z");
    expect(clockAt(null, DEFAULT_CALENDAR, now)).toEqual({ date: { year: 2026, month: 12, day: 4 }, minute: 780 });
    expect(clockAt(row({ minute: null, anchor_at: null }), own, now)).toEqual({ date: null, minute: 780 });
  });
});

describe("Anzeige", () => {
  it("formatiert und liest Uhrzeiten", () => {
    expect(formatClock(605.9)).toBe("10:05");
    expect(parseClock("7:05")).toBe(425);
    expect(parseClock("24:00")).toBeNull();
    expect(parseClock("abc")).toBeNull();
  });
  it("kennt Tageszeit, Sonne und Mond", () => {
    expect(dayPhase(0)).toBe("Nacht");
    expect(dayPhase(720)).toBe("Mittag");
    expect(skyBody(720)).toEqual({ sun: true, progress: 0.5 });
    expect(skyBody(0)).toEqual({ sun: false, progress: 0.5 });
  });
});
