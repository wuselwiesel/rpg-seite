import { describe, expect, it } from "vitest";
import { alleKonten, anwesenheit, bestandsliste, kennzahlen, mitglieder, standardAuswahl, trichter, verlauf, wachstumskurve, weltliste, type DashboardDaten } from "./admin-dashboard";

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
    { welt_id: "w1", welt: "Klein", id: "ich", mitglied: true, charaktere: 2, szenen: 1, eintraege: 8, eintraege30: 3, zuletzt: "2026-12-08" },
    { welt_id: "w1", welt: "Klein", id: "a", mitglied: true, charaktere: 1, szenen: 0, eintraege: 2, eintraege30: 1, zuletzt: "2026-12-05" },
    { welt_id: "w2", welt: "Groß", id: "ich", mitglied: true, charaktere: 3, szenen: 2, eintraege: 40, eintraege30: 10, zuletzt: "2026-12-08" },
    { welt_id: "w2", welt: "Groß", id: "a", mitglied: true, charaktere: 4, szenen: 2, eintraege: 30, eintraege30: 15, zuletzt: "2026-12-07" },
    { welt_id: "w2", welt: "Groß", id: "c", mitglied: false, charaktere: 2, szenen: 0, eintraege: 20, eintraege30: 5, zuletzt: "2026-12-01" },
  ],
  wachstum: [
    { art: "konto", tag: "2026-09-06", id: "ich", n: 1 },
    { art: "konto", tag: "2026-10-01", id: "a", n: 1 },
    { art: "welt", tag: "2026-10-10", id: "a", n: 1 },
  ],
  bestand: [
    { was: "Konten", id: "ich", n: 1 },
    { was: "Konten", id: "a", n: 1 },
    { was: "Szenen", id: "ich", n: 3 },
    { was: "Szenen", id: "a", n: 2 },
  ],
};

const ohneMich = standardAuswahl(daten);
const mitMir = alleKonten(daten);

describe("kennzahlen", () => {
  it("zählt ohne mich nur die anderen und vergleicht mit der Woche davor", () => {
    expect(kennzahlen(daten, ohneMich)).toEqual({ da7: 2, personen: 4, schrieb7: 2, schriebVor: 1, texte7: 10, texteVor: 4, neu30: 2 });
  });

  it("zählt mit mir auch das eigene Konto", () => {
    const k = kennzahlen(daten, mitMir);
    expect(k.personen).toBe(5);
    expect(k.schrieb7).toBe(3);
    expect(k.texte7).toBe(30);
  });
});

describe("verlauf und anwesenheit", () => {
  it("liefert 30 Tage einzeln und sonst Wochen ab Montag", () => {
    const tage = verlauf(daten, ohneMich, "30");
    expect(tage).toHaveLength(30);
    expect(tage[29]).toMatchObject({ start: "2026-12-08", woche: false, personen: 1, szenen: 5, redchat: 2 });
    const wochen = verlauf(daten, ohneMich, "alles");
    expect(wochen[0].start).toBe("2026-11-16");
    expect(wochen[0].woche).toBe(true);
    expect(new Date(wochen[0].start + "T00:00:00Z").getUTCDay()).toBe(1);
    expect(wochen.at(-1)?.start).toBe("2026-12-07");
  });

  it("zählt Besuche ohne Text als aktiven Tag", () => {
    const anw = anwesenheit(daten, ohneMich, verlauf(daten, ohneMich, "30"));
    const dora = anw.filter((r) => r.id === "d" && r.tage > 0);
    expect(dora).toEqual([expect.objectContaining({ start: "2026-12-08", texte: 0, minuten: 15, tage: 1 })]);
  });

  it("sortiert Mitglieder nach aktiven Tagen und zeigt „noch nie“", () => {
    const l = mitglieder(daten, ohneMich, anwesenheit(daten, ohneMich, verlauf(daten, ohneMich, "30")));
    expect(l[0].konto).toBe("Anna");
    expect(l.find((m) => m.konto === "Dora")?.zuletzt).toBe("noch nie");
  });
});

describe("trichter, wachstum, welten", () => {
  it("berechnet Anteile je Schritt", () => {
    const t = trichter(daten, ohneMich);
    expect(t[0]).toEqual({ schritt: "Registriert", n: 4, anteil: 100 });
    expect(t.find((s) => s.schritt === "Etwas geschrieben")).toMatchObject({ n: 3, anteil: 75 });
    expect(t.at(-1)).toMatchObject({ schritt: "In den letzten 30 Tagen da", n: 3 });
  });

  it("startet jede Kurve bei 0 und endet heute", () => {
    const k = wachstumskurve(daten, ohneMich);
    expect(k.filter((p) => p.art === "konto")).toEqual([
      { art: "konto", tag: "2026-09-06", summe: 0 },
      { art: "konto", tag: "2026-10-01", summe: 1 },
      { art: "konto", tag: "2026-12-08", summe: 1 },
    ]);
    expect(wachstumskurve(daten, mitMir).find((p) => p.art === "konto" && p.tag === "2026-10-01")?.summe).toBe(2);
  });

  it("zählt in den Welten nur die gewählten Konten und blendet leere Welten aus", () => {
    expect(weltliste(daten, ohneMich).map((w) => [w.welt, w.mitglieder, w.charaktere, w.eintraege, w.eintraege30, w.zuletzt])).toEqual([
      ["Groß", 1, 6, 50, 20, "07.12.2026"],
      ["Klein", 1, 1, 2, 1, "05.12.2026"],
    ]);
    expect(weltliste(daten, mitMir)[0]).toMatchObject({ welt: "Groß", eintraege: 90, mitglieder: 2, szenen: 4 });
    expect(weltliste(daten, new Set(["b"]))).toEqual([]);
  });

  it("filtert nach einzelnen Konten", () => {
    const nurA = new Set(["a"]);
    expect(kennzahlen(daten, nurA)).toMatchObject({ personen: 1, schrieb7: 1, texte7: 7 });
    expect(trichter(daten, nurA)[0]).toEqual({ schritt: "Registriert", n: 1, anteil: 100 });
    expect(bestandsliste(daten, nurA)).toEqual([{ was: "Konten", n: 1 }, { was: "Szenen", n: 2 }]);
    expect(bestandsliste(daten, mitMir)).toEqual([{ was: "Konten", n: 2 }, { was: "Szenen", n: 5 }]);
  });

  it("kommt mit leerer Auswahl zurecht", () => {
    const keiner = new Set<string>();
    expect(kennzahlen(daten, keiner)).toEqual({ da7: 0, personen: 0, schrieb7: 0, schriebVor: 0, texte7: 0, texteVor: 0, neu30: 0 });
    expect(trichter(daten, keiner).every((s) => s.n === 0 && s.anteil === 0)).toBe(true);
    expect(verlauf(daten, keiner, "30").every((r) => r.personen === 0)).toBe(true);
    expect(wachstumskurve(daten, keiner)).toEqual([]);
  });
});
