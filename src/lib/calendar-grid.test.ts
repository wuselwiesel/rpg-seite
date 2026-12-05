import { describe, expect, it } from "vitest";
import { relativeDay, weekdayIndex } from "./calendar-grid";
import { DEFAULT_CALENDAR } from "./wiki-calendar";

const own = { months: [{ name: "Frostmond", days: 30 }, { name: "Eismond", days: 20 }], era: "n. G." };

describe("Monatsraster", () => {
  it("beginnt die Woche am Montag", () => {
    expect(weekdayIndex(2026, 12, 1)).toBe(1);
    expect(weekdayIndex(2026, 12, 5)).toBe(5);
    expect(weekdayIndex(2026, 11, 30)).toBe(0);
  });

  it("sagt, wie weit ein Tag weg ist", () => {
    const today = { year: 2026, month: 12, day: 5 };
    expect(relativeDay(DEFAULT_CALENDAR, today, today)).toBe("heute");
    expect(relativeDay(DEFAULT_CALENDAR, today, { year: 2026, month: 12, day: 9 })).toBe("in 4 Tagen");
    expect(relativeDay(DEFAULT_CALENDAR, today, { year: 2026, month: 12, day: 4 })).toBe("gestern");
    expect(relativeDay(DEFAULT_CALENDAR, { year: 2028, month: 2, day: 28 }, { year: 2028, month: 3, day: 1 })).toBe("in 2 Tagen");
    expect(relativeDay(own, { year: 1, month: 2, day: 20 }, { year: 2, month: 1, day: 1 })).toBe("morgen");
  });
});
