import { describe, expect, it } from "vitest";
import { anwesenheit, kennzahlen, mitglieder, trichter, verlauf, wachstumskurve, weltliste, type DashboardDaten } from "./admin-dashboard";

const akt = (tag: string, id: string, ich: boolean, szenen: number, redchat = 0) => ({ tag, id, ich, szenen, charchat: 0, redchat, beitraege: 0, wiki: 0 });

const daten: DashboardDaten = {
  heute: "2026-12-08",
  aktivitaet: [
    akt("2026-12-08", "ich", true, 20),
    akt("2026-12-08", "a", false, 5, 2),
    akt("2026-12-05", "b", false, 3),
    akt("2026-11-30", "a", false, 4),
    akt("2026-11-20", "c", false, 1),
  ],
  besuche: [{ tag: "2026-12-08", id: "d", ich: false, minuten: 15 }],
  konten: [
    { id: "ich", konto: "Ich", ich: true, seit: "2026-09-06", zuletzt: "2026-12-08", charaktere: 5, welten: 2 },
    { id: "a", konto: "Anna", ich: false, seit: "2026-10-01", zuletzt: "2026-12-08", charaktere: 2, welten: 1 },
    { id: "b", konto: "Ben", ich: false, seit: "2026-11-25", zuletzt: "2026-12-05", charaktere: 0, welten: 0 },
    { id: "c", konto: "Cem", ich: false, seit: "2026-10-05", zuletzt: "2026-11-20", charaktere: 1, welten: 1 },
    { id: "d", konto: "Dora", ich: false, seit: "2026-12-01", zuletzt: null, charaktere: 0, welten: 0 },
  ],
  welten: [
    { welt: "Klein", mitglieder: 2, mitglieder_andere: 1, charaktere: 3, charaktere_andere: 1, szenen: 1, eintraege: 10, eintraege_andere: 2, eintraege30: 4, eintraege30_andere: 1, zuletzt: "2026-12-08", zuletzt_andere: null },
    { welt: "Groß", mitglieder: 5, mitglieder_andere: 4, charaktere: 9, charaktere_andere: 6, szenen: 4, eintraege: 90, eintraege_andere: 50, eintraege30: 30, eintraege30_andere: 20, zuletzt: "2026-12-08", zuletzt_andere: "2026-12-07" },
  ],
  wachstum: [
    { art: "konto", tag: "2026-09-06", ich: true, n: 1 },
    { art: "konto", tag: "2026-10-01", ich: false, n: 1 },
    { art: "welt", tag: "2026-10-10", ich: false, n: 1 },
  ],
  bestand: [],
};

describe("kennzahlen", () => {
  it("zählt ohne mich nur die anderen und vergleicht mit der Woche davor", () => {
    expect(kennzahlen(daten, "andere")).toEqual({ da7: 2, personen: 4, schrieb7: 2, schriebVor: 1, texte7: 10, texteVor: 4, neu30: 2 });
  });

  it("zählt mit mir auch das eigene Konto", () => {
    const k = kennzahlen(daten, "alle");
    expect(k.personen).toBe(5);
    expect(k.schrieb7).toBe(3);
    expect(k.texte7).toBe(30);
  });
});

describe("verlauf und anwesenheit", () => {
  it("liefert 30 Tage einzeln und sonst Wochen ab Montag", () => {
    const tage = verlauf(daten, "andere", "30");
    expect(tage).toHaveLength(30);
    expect(tage[29]).toMatchObject({ start: "2026-12-08", woche: false, personen: 1, szenen: 5, redchat: 2 });
    const wochen = verlauf(daten, "andere", "alles");
    expect(wochen[0].start).toBe("2026-11-16");
    expect(wochen[0].woche).toBe(true);
    expect(new Date(wochen[0].start + "T00:00:00Z").getUTCDay()).toBe(1);
    expect(wochen.at(-1)?.start).toBe("2026-12-07");
  });

  it("zählt Besuche ohne Text als aktiven Tag", () => {
    const anw = anwesenheit(daten, "andere", verlauf(daten, "andere", "30"));
    const dora = anw.filter((r) => r.id === "d" && r.tage > 0);
    expect(dora).toEqual([expect.objectContaining({ start: "2026-12-08", texte: 0, minuten: 15, tage: 1 })]);
  });

  it("sortiert Mitglieder nach aktiven Tagen und zeigt „noch nie“", () => {
    const l = mitglieder(daten, "andere", anwesenheit(daten, "andere", verlauf(daten, "andere", "30")));
    expect(l[0].konto).toBe("Anna");
    expect(l.find((m) => m.konto === "Dora")?.zuletzt).toBe("noch nie");
  });
});

describe("trichter, wachstum, welten", () => {
  it("berechnet Anteile je Schritt", () => {
    const t = trichter(daten, "andere");
    expect(t[0]).toEqual({ schritt: "Registriert", n: 4, anteil: 100 });
    expect(t.find((s) => s.schritt === "Etwas geschrieben")).toMatchObject({ n: 3, anteil: 75 });
    expect(t.at(-1)).toMatchObject({ schritt: "In den letzten 30 Tagen da", n: 3 });
  });

  it("startet jede Kurve bei 0 und endet heute", () => {
    const k = wachstumskurve(daten, "andere");
    expect(k.filter((p) => p.art === "konto")).toEqual([
      { art: "konto", tag: "2026-09-06", summe: 0 },
      { art: "konto", tag: "2026-10-01", summe: 1 },
      { art: "konto", tag: "2026-12-08", summe: 1 },
    ]);
    expect(wachstumskurve(daten, "alle").find((p) => p.art === "konto" && p.tag === "2026-10-01")?.summe).toBe(2);
  });

  it("wählt je nach Umschalter die Spalten und sortiert nach Einträgen der letzten 30 Tage", () => {
    expect(weltliste(daten, "andere").map((w) => [w.welt, w.eintraege30, w.zuletzt])).toEqual([["Groß", 20, "07.12.2026"], ["Klein", 1, "–"]]);
    expect(weltliste(daten, "alle")[0]).toMatchObject({ welt: "Groß", eintraege: 90, mitglieder: 5 });
  });
});
