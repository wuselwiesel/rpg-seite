import { describe, expect, it } from "vitest";
import { anchorBeforeChapter, anchorBeforeScene, chaptersWritten, currentSceneDay, formatBirthday, latestAnchor, parseBirthday, sceneHints } from "./story-calendar";
import { DEFAULT_CALENDAR } from "./wiki-calendar";

const cal = DEFAULT_CALENDAR;
const day = (month: number, d: number | null, year = 2026) => ({ year, month, day: d });
const own = { months: [{ name: "Frostmond", days: 30 }, { name: "Saatmond", days: 30 }], era: "n. d. Ruf" };

describe("currentSceneDay", () => {
  it("nimmt den Tag des neuesten datierten Kapitels, sonst den der Szene", () => {
    const chapters = [
      { id: "a", title: "A", day: day(9, 13) },
      { id: "b", title: "B", day: day(9, 15) },
      { id: "c", title: "C", day: null },
    ];
    expect(currentSceneDay(day(9, 12), chapters)).toEqual({ day: day(9, 15), chapter: { id: "b", title: "B" } });
    expect(currentSceneDay(day(9, 12), [chapters[2]])).toEqual({ day: day(9, 12), chapter: null });
    expect(currentSceneDay(null, [])).toEqual({ day: null, chapter: null });
    // nur ein Jahr verdrängt den genauen Tag nicht
    expect(currentSceneDay(day(9, 12), [{ id: "j", title: "J", day: { year: 2027, month: null, day: null } }])).toEqual({ day: day(9, 12), chapter: null });
  });
});

describe("latestAnchor", () => {
  it("findet den spätesten genauen Tag", () => {
    expect(latestAnchor([{ title: "Hochzeit", day: day(9, 22) }, { title: "Party", day: day(7, 30) }, { title: "irgendwann", day: day(12, null) }, { title: "ohne", day: null }])).toEqual({
      title: "Hochzeit",
      day: day(9, 22),
    });
    expect(latestAnchor([])).toBeNull();
  });
});

describe("Anschluss beim Nachtragen", () => {
  const scenes = [
    { id: "1", title: "Party", createdAt: "2026-01-01T00:00:00Z", previousId: null, day: day(7, 30), chapters: [] },
    { id: "2", title: "Geburtstag", createdAt: "2026-01-02T00:00:00Z", previousId: null, day: day(9, 8), chapters: [{ id: "k", title: "Abend", day: day(9, 13) }] },
    { id: "3", title: "Herbstball", createdAt: "2026-01-03T00:00:00Z", previousId: null, day: null, chapters: [{ id: "b", title: "Tanz", day: null }] },
    { id: "4", title: "Danach", createdAt: "2026-01-04T00:00:00Z", previousId: "1", day: null, chapters: [] },
  ];
  it("nimmt die zuvor angelegte Szene mit ihrem spätesten Tag", () => {
    expect(anchorBeforeScene(scenes, "3")).toEqual({ title: "Abend", day: day(9, 13) });
    expect(anchorBeforeScene(scenes, "1")).toBeNull();
  });
  it("bevorzugt die verknüpfte vorige Szene", () => {
    expect(anchorBeforeScene(scenes, "4")?.title).toBe("Party");
  });
  it("sucht bei Kapiteln zuerst in der eigenen Szene", () => {
    expect(anchorBeforeChapter(scenes, "2", "k")).toEqual({ title: "Geburtstag", day: day(9, 8) });
    expect(anchorBeforeChapter(scenes, "3", "b")?.title).toBe("Abend");
  });
});

describe("parseBirthday", () => {
  it("liest die üblichen Schreibweisen", () => {
    for (const text of ["13.9.", "13.09.", "13.9", "13.09.2008", "13. September", "13 September 2008", "13. Sept.", "2008-09-13", " 13. 9. "]) {
      expect(parseBirthday(cal, text), text).toEqual({ month: 9, day: 13 });
    }
    expect(parseBirthday(own, "4. Saatmond")).toEqual({ month: 2, day: 4 });
  });
  it("liest jeden Namen wieder, den es selbst schreibt", () => {
    const odd = { era: "", months: ["Frostmond", "Monat des Raben", "Mond-der-Ernte", "Zeit 2", "Hoch", "Hochsommer", "Yule’s Nacht"].map((name) => ({ name, days: 30 })) };
    for (const calendar of [cal, odd]) {
      calendar.months.forEach((_, i) => {
        const birthday = { month: i + 1, day: 7 };
        expect(parseBirthday(calendar, formatBirthday(calendar, birthday)), formatBirthday(calendar, birthday)).toEqual(birthday);
      });
    }
    expect(parseBirthday(odd, "7. Zeit 2 1432")).toEqual({ month: 4, day: 7 });
  });
  it("lehnt ab, was kein Tag ist", () => {
    for (const text of ["", "September", "18", "32.1.", "13.13.", "30. Februar", "13. Se", "im Herbst"]) expect(parseBirthday(cal, text), text).toBeNull();
  });
});

describe("sceneHints", () => {
  it("meldet Vollmond, Vorgemerktes und Geburtstage ab dem Tag der Szene", () => {
    // Vollmond ist am 26. September 2026
    const hints = sceneHints(
      cal,
      { year: 2026, month: 9, day: 24 },
      [
        { id: "ball", title: "Herbstball", day: day(9, 28) },
        { id: "alt", title: "Vorbei", day: day(9, 1) },
        { id: "fern", title: "Fern", day: day(12, 24) },
        { id: "ungenau", title: "Irgendwann", day: day(10, null) },
      ],
      [
        { characterId: "j", name: "Jade", month: 9, day: 25 },
        { characterId: "l", name: "Lu", month: 9, day: 1 },
      ],
    );
    expect(hints.map((h) => h.text)).toEqual(["Vollmond in 2 Tagen", "In 4 Tagen: Herbstball", "Morgen hat Jade Geburtstag"]);
  });
  it("zählt Geburtstage über den Jahreswechsel und kennt im eigenen Kalender keinen Mond", () => {
    expect(sceneHints(cal, { year: 2026, month: 12, day: 30 }, [], [{ characterId: "n", name: "Nick", month: 1, day: 2 }]).filter((h) => h.kind === "birthday")[0]?.text).toBe("In 3 Tagen hat Nick Geburtstag");
    expect(sceneHints(own, { year: 5, month: 1, day: 1 }, [{ id: "e", title: "Fest", day: { year: 5, month: 1, day: 1 } }], []).map((h) => h.text)).toEqual(["Heute: Fest"]);
  });
});

describe("chaptersWritten", () => {
  it("ordnet Nachrichten dem Kapitel zu, in dem sie stehen", () => {
    const chapters = [
      { id: "k2", sceneId: "s", createdAt: "2026-01-02T00:00:00Z" },
      { id: "k3", sceneId: "s", createdAt: "2026-01-04T00:00:00Z" },
      { id: "x", sceneId: "t", createdAt: "2026-01-01T00:00:00Z" },
    ];
    expect([...chaptersWritten(chapters, [{ sceneId: "s", createdAt: "2026-01-01T00:00:00Z" }, { sceneId: "s", createdAt: "2026-01-05T00:00:00Z" }])]).toEqual(["k3"]);
  });
});
