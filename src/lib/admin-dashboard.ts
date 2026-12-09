// Rechnungen für das Dashboard der Betreiberin (/redaktion/dashboard). Die Datenbank liefert Rohzeilen (Funktion admin_dashboard),
// hier wird gefiltert („ohne mich“ oder „mit mir“), nach Tag oder Woche zusammengefasst und für die Anzeige aufbereitet.
// Tage sind „JJJJ-MM-TT“-Texte in deutscher Zeit; mit Date.parse ergibt das 00:00 Uhr UTC, das genügt für Tagesabstände.

export type Wer = "andere" | "alle";
export type Zeitraum = "30" | "90" | "alles";

export type Aktivitaet = { tag: string; id: string; ich: boolean; szenen: number; charchat: number; redchat: number; beitraege: number; wiki: number };
export type Besuch = { tag: string; id: string; ich: boolean; minuten: number };
export type Konto = { id: string; konto: string; ich: boolean; seit: string; zuletzt: string | null; charaktere: number; welten: number };
export type Welt = {
  welt: string;
  mitglieder: number;
  mitglieder_andere: number;
  charaktere: number;
  charaktere_andere: number;
  szenen: number;
  eintraege: number;
  eintraege_andere: number;
  eintraege30: number;
  eintraege30_andere: number;
  zuletzt: string | null;
  zuletzt_andere: string | null;
};
export type Wachstum = { art: "konto" | "charakter" | "welt"; tag: string; ich: boolean; n: number };
export type Bestand = { was: string; alle: number; andere: number };

export type DashboardDaten = {
  heute: string;
  aktivitaet: Aktivitaet[];
  besuche: Besuch[];
  konten: Konto[];
  welten: Welt[];
  wachstum: Wachstum[];
  bestand: Bestand[];
};

const TAG = 864e5;
const ms = (t: string) => Date.parse(t);
const mit = (wer: Wer) => wer === "alle";
export const texte = (r: Pick<Aktivitaet, "szenen" | "charchat" | "redchat" | "beitraege" | "wiki">) => r.szenen + r.charchat + r.redchat + r.beitraege + r.wiki;

export function tageSeit(heute: string, tag: string): number {
  return Math.round((ms(heute) - ms(tag)) / TAG);
}

export function datumDe(tag: string | null, leer: string): string {
  return tag ? `${tag.slice(8, 10)}.${tag.slice(5, 7)}.${tag.slice(0, 4)}` : leer;
}

export type Kennzahlen = { da7: number; personen: number; schrieb7: number; schriebVor: number; texte7: number; texteVor: number; neu30: number };

// Die letzten 7 Tage im Vergleich zu den 7 Tagen davor.
export function kennzahlen(d: DashboardDaten, wer: Wer): Kennzahlen {
  const k = d.konten.filter((r) => mit(wer) || !r.ich);
  const a = d.aktivitaet.filter((r) => mit(wer) || !r.ich);
  const woche = a.filter((r) => tageSeit(d.heute, r.tag) < 7);
  const davor = a.filter((r) => tageSeit(d.heute, r.tag) >= 7 && tageSeit(d.heute, r.tag) < 14);
  const koepfe = (rows: Aktivitaet[]) => new Set(rows.map((r) => r.id)).size;
  const summe = (rows: Aktivitaet[]) => rows.reduce((s, r) => s + texte(r), 0);
  const da = new Set([...woche.map((r) => r.id), ...k.filter((r) => r.zuletzt && tageSeit(d.heute, r.zuletzt) < 7).map((r) => r.id)]);
  return {
    da7: da.size,
    personen: k.length,
    schrieb7: koepfe(woche),
    schriebVor: koepfe(davor),
    texte7: summe(woche),
    texteVor: summe(davor),
    neu30: k.filter((r) => tageSeit(d.heute, r.seit) < 30).length,
  };
}

export type Abschnitt = { start: string; woche: boolean; personen: number; szenen: number; charchat: number; redchat: number; beitraege: number; wiki: number };

const montag = (t: number) => t - ((new Date(t).getUTCDay() + 6) % 7) * TAG;

// Je Tag (30 Tage) oder je Woche (90 Tage, alles): wie viele Personen schreiben und was.
export function verlauf(d: DashboardDaten, wer: Wer, zeit: Zeitraum): Abschnitt[] {
  const heute = ms(d.heute);
  const rows = d.aktivitaet.filter((r) => mit(wer) || !r.ich);
  const erster = Math.min(heute, ...d.aktivitaet.map((r) => ms(r.tag)));
  const schritt = zeit === "30" ? TAG : 7 * TAG;
  const start = zeit === "30" ? heute - 29 * TAG : zeit === "90" ? montag(heute - 89 * TAG) : montag(erster);
  const out: Abschnitt[] = [];
  for (let t = start; t <= heute; t += schritt) {
    const drin = rows.filter((r) => ms(r.tag) >= t && ms(r.tag) < t + schritt);
    const s = (f: keyof Pick<Aktivitaet, "szenen" | "charchat" | "redchat" | "beitraege" | "wiki">) => drin.reduce((x, r) => x + r[f], 0);
    out.push({
      start: new Date(t).toISOString().slice(0, 10),
      woche: schritt > TAG,
      personen: new Set(drin.map((r) => r.id)).size,
      szenen: s("szenen"),
      charchat: s("charchat"),
      redchat: s("redchat"),
      beitraege: s("beitraege"),
      wiki: s("wiki"),
    });
  }
  return out;
}

export type Anwesenheit = { id: string; konto: string; start: string; woche: boolean; texte: number; minuten: number; tage: number };

// Je Person und Abschnitt: Texte, Besuchsminuten und aktive Tage (Tage mit Text oder Besuch).
export function anwesenheit(d: DashboardDaten, wer: Wer, abschnitte: Abschnitt[]): Anwesenheit[] {
  if (!abschnitte.length) return [];
  const woche = abschnitte[0].woche;
  const spanne = (woche ? 7 : 1) * TAG;
  const out: Anwesenheit[] = [];
  d.konten
    .filter((k) => mit(wer) || !k.ich)
    .forEach((k) => {
      const a = d.aktivitaet.filter((r) => r.id === k.id);
      const b = d.besuche.filter((r) => r.id === k.id);
      abschnitte.forEach(({ start }) => {
        const von = ms(start);
        const drin = (r: { tag: string }) => ms(r.tag) >= von && ms(r.tag) < von + spanne;
        const wa = a.filter(drin);
        const wb = b.filter(drin);
        out.push({
          id: k.id,
          konto: k.konto,
          start,
          woche,
          texte: wa.reduce((x, r) => x + texte(r), 0),
          minuten: wb.reduce((x, r) => x + r.minuten, 0),
          tage: new Set([...wa.map((r) => r.tag), ...wb.map((r) => r.tag)]).size,
        });
      });
    });
  return out;
}

export type Mitglied = { id: string; konto: string; zuletzt: string; tage: number; texte: number; charaktere: number; welten: number; seit: string };

export function mitglieder(d: DashboardDaten, wer: Wer, anw: Anwesenheit[]): Mitglied[] {
  return d.konten
    .filter((k) => mit(wer) || !k.ich)
    .map((k) => {
      const z = anw.filter((r) => r.id === k.id);
      return { k, tage: z.reduce((x, r) => x + r.tage, 0), texte: z.reduce((x, r) => x + r.texte, 0) };
    })
    .sort((a, b) => b.tage - a.tage || b.texte - a.texte || (b.k.zuletzt ?? "").localeCompare(a.k.zuletzt ?? ""))
    .map(({ k, tage, texte: t }) => ({
      id: k.id,
      konto: k.konto,
      zuletzt: datumDe(k.zuletzt, "noch nie"),
      tage,
      texte: t,
      charaktere: k.charaktere,
      welten: k.welten,
      seit: datumDe(k.seit, "–"),
    }));
}

export type Schritt = { schritt: string; n: number; anteil: number };

// Wie weit kommen Konten: registriert, in einer Welt, Charakter, geschrieben, in 30 Tagen da.
export function trichter(d: DashboardDaten, wer: Wer): Schritt[] {
  const k = d.konten.filter((r) => mit(wer) || !r.ich);
  const schrieb = new Set(d.aktivitaet.map((r) => r.id));
  return (
    [
      ["Registriert", k.length],
      ["In einer Welt", k.filter((r) => r.welten > 0).length],
      ["Charakter angelegt", k.filter((r) => r.charaktere > 0).length],
      ["Etwas geschrieben", k.filter((r) => schrieb.has(r.id)).length],
      ["In den letzten 30 Tagen da", k.filter((r) => r.zuletzt && tageSeit(d.heute, r.zuletzt) < 30).length],
    ] as [string, number][]
  ).map(([schritt, n]) => ({ schritt, n, anteil: k.length ? Math.round((n / k.length) * 100) : 0 }));
}

export type Punkt = { art: Wachstum["art"]; tag: string; summe: number };

// Aufaddierter Bestand je Tag, an dem etwas dazukam; jede Linie beginnt beim ersten Tag überhaupt bei 0 und endet heute.
export function wachstumskurve(d: DashboardDaten, wer: Wer): Punkt[] {
  const out: Punkt[] = [];
  const start = d.wachstum.map((r) => r.tag).sort()[0];
  (["konto", "charakter", "welt"] as const).forEach((art) => {
    const je = new Map<string, number>();
    d.wachstum.filter((r) => r.art === art && (mit(wer) || !r.ich)).forEach((r) => je.set(r.tag, (je.get(r.tag) ?? 0) + r.n));
    const tage = [...je.keys()].sort();
    if (!tage.length) return;
    let summe = 0;
    if (tage[0] > start) out.push({ art, tag: start, summe: 0 });
    tage.forEach((tag) => {
      summe += je.get(tag) ?? 0;
      out.push({ art, tag, summe });
    });
    if (tage[tage.length - 1] !== d.heute) out.push({ art, tag: d.heute, summe });
  });
  return out;
}

export type WeltZeile = { welt: string; mitglieder: number; charaktere: number; szenen: number; eintraege: number; eintraege30: number; zuletzt: string };

export function weltliste(d: DashboardDaten, wer: Wer): WeltZeile[] {
  const m = mit(wer);
  return d.welten
    .map((w) => ({
      welt: w.welt,
      mitglieder: m ? w.mitglieder : w.mitglieder_andere,
      charaktere: m ? w.charaktere : w.charaktere_andere,
      szenen: w.szenen,
      eintraege: m ? w.eintraege : w.eintraege_andere,
      eintraege30: m ? w.eintraege30 : w.eintraege30_andere,
      zuletzt: datumDe(m ? w.zuletzt : w.zuletzt_andere, "–"),
    }))
    .sort((a, b) => b.eintraege30 - a.eintraege30 || b.eintraege - a.eintraege);
}

export function bestandsliste(d: DashboardDaten, wer: Wer): { was: string; n: number }[] {
  return d.bestand.map((r) => ({ was: r.was, n: mit(wer) ? r.alle : r.andere }));
}
