// Verstorbene Charaktere: died_at gesetzt = verstorben, death_info hält die Angaben dazu.
// Nach dem Wiederbeleben ist died_at leer, death_info bleibt mit „returned“ als Vergangenheit stehen.

export type DeathInfo = {
  // Todestag im Kalender der Welt, frei geschrieben („3. Nebelmond 1712“)
  date?: string;
  // Szene, in der der Charakter gestorben ist
  storyId?: string;
  storyTitle?: string;
  // Ein Satz zu den Umständen
  note?: string;
  // Nach dem Wiederbeleben: wann er zurückkehrte (Weltkalender, frei geschrieben; leer = ohne Angabe)
  returned?: string;
  revived?: boolean;
};

export const DEATH_DATE_MAX = 60;
export const DEATH_NOTE_MAX = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

// Liest gespeicherte oder eingegebene Angaben und wirft alles Unbekannte weg
export function parseDeathInfo(raw: unknown): DeathInfo | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const info: DeathInfo = {};
  const date = clip(r.date, DEATH_DATE_MAX);
  const note = clip(r.note, DEATH_NOTE_MAX);
  const storyId = typeof r.storyId === "string" && UUID.test(r.storyId) ? r.storyId : "";
  const storyTitle = storyId ? clip(r.storyTitle, 160) : "";
  const returned = clip(r.returned, DEATH_DATE_MAX);
  if (date) info.date = date;
  if (storyId) info.storyId = storyId;
  if (storyTitle) info.storyTitle = storyTitle;
  if (note) info.note = note;
  if (r.revived === true) info.revived = true;
  if (returned && info.revived) info.returned = returned;
  return Object.keys(info).length > 0 ? info : null;
}

export const isDeceased = (c: { died_at?: string | null }) => Boolean(c.died_at);

// Kurze Zeile für Listen: „† 3. Nebelmond 1712, in „Die Nacht der Nebelglocke““
export function deathSummary(info: DeathInfo | null): string {
  if (!info) return "Verstorben";
  const parts = [info.date ? `† ${info.date}` : "Verstorben"];
  if (info.storyTitle) parts.push(`in „${info.storyTitle}“`);
  return parts.join(", ");
}

// Nach dem Wiederbeleben: „Starb am 3. Nebelmond 1712, kehrte am 9. Frostmond 1712 zurück“
export function pastDeathSummary(info: DeathInfo | null): string | null {
  if (!info?.revived) return null;
  const died = info.date ? `Starb am ${info.date}` : "Starb einmal";
  const back = info.returned ? `kehrte am ${info.returned} zurück` : "kehrte zurück";
  return `${died}, ${back}`;
}
