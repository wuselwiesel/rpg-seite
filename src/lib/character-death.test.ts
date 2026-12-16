import { describe, expect, it } from "vitest";
import { deathSummary, isDeceased, parseDeathInfo, pastDeathSummary } from "./character-death";

const STORY = "4c3bb4c6-dc1a-4c06-9727-5fe5980da16a";

describe("parseDeathInfo", () => {
  it("behält bekannte Angaben und kürzt Leerraum", () => {
    expect(parseDeathInfo({ date: "  3. Nebelmond   1712 ", note: "Von der Mauer gestürzt.", storyId: STORY, storyTitle: "Die Nacht", x: 1 })).toEqual({
      date: "3. Nebelmond 1712",
      note: "Von der Mauer gestürzt.",
      storyId: STORY,
      storyTitle: "Die Nacht",
    });
  });
  it("wirft ungültige Szenen und leere Angaben weg", () => {
    expect(parseDeathInfo({ storyId: "nope", storyTitle: "X" })).toBeNull();
    expect(parseDeathInfo(null)).toBeNull();
    expect(parseDeathInfo([1])).toBeNull();
  });
  it("kürzt lange Texte", () => {
    expect(parseDeathInfo({ note: "a".repeat(500) })?.note).toHaveLength(300);
  });
  it("Rückkehr nur nach dem Wiederbeleben", () => {
    expect(parseDeathInfo({ returned: "1713" })).toBeNull();
    expect(parseDeathInfo({ revived: true, returned: "1713" })).toEqual({ revived: true, returned: "1713" });
  });
});

describe("Zeilen", () => {
  it("fasst den Tod zusammen", () => {
    expect(deathSummary({ date: "3. Nebelmond 1712", storyTitle: "Die Nacht" })).toBe("† 3. Nebelmond 1712, in „Die Nacht“");
    expect(deathSummary(null)).toBe("Verstorben");
  });
  it("zeigt die Vergangenheit nach dem Wiederbeleben", () => {
    expect(pastDeathSummary({ date: "1712", revived: true, returned: "1713" })).toBe("Starb am 1712, kehrte am 1713 zurück");
    expect(pastDeathSummary({ revived: true })).toBe("Starb einmal, kehrte zurück");
    expect(pastDeathSummary({ date: "1712" })).toBeNull();
  });
  it("erkennt Verstorbene", () => {
    expect(isDeceased({ died_at: "2026-12-16T00:00:00Z" })).toBe(true);
    expect(isDeceased({ died_at: null })).toBe(false);
  });
});
