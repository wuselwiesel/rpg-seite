// Spieluhr einer Welt: Es läuft nichts mit. Gespeichert ist nur, welche Spielzeit zu welchem echten Zeitpunkt galt;
// daraus und aus dem Tempo ergibt sich jederzeit die aktuelle Zeit (Tabelle world_clocks).

import { isStandardCalendar, todayDate, type WikiCalendar } from "./wiki-calendar";

export const CLOCK_SPEEDS = [
  { id: "langsam", label: "Langsam", hint: "1 Spieltag dauert eine Woche", factor: 1 / 7 },
  { id: "normal", label: "Normal", hint: "wie im echten Leben", factor: 1 },
  { id: "schnell", label: "Schnell", hint: "1 Spieltag dauert eine Stunde", factor: 24 },
] as const;
export type ClockSpeed = (typeof CLOCK_SPEEDS)[number]["id"];
export const clockSpeed = (id: string | null | undefined) => CLOCK_SPEEDS.find((s) => s.id === id) ?? CLOCK_SPEEDS[1];

// Zeile der Tabelle. Datum und Uhrzeit sind leer, solange niemand die Uhr gestellt oder angehalten hat.
export type ClockRow = {
  open_to_all: boolean;
  speed: string;
  running: boolean;
  year: number | null;
  month: number | null;
  day: number | null;
  minute: number | null;
  anchor_at: string | null;
};
export const CLOCK_COLUMNS = "open_to_all, speed, running, year, month, day, minute, anchor_at";

export type ClockDate = { year: number; month: number; day: number };
// minute: Minuten seit Mitternacht, mit Nachkommastellen (für den Sekundenzeiger)
export type ClockTime = { date: ClockDate | null; minute: number };

const DAY = 1440;

// Uhrzeit in Deutschland; mit dem gewöhnlichen Kalender dazu das heutige Datum
export function realTime(cal: WikiCalendar, now: number): ClockTime {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { date: isStandardCalendar(cal) ? todayDate(new Date(now)) : null, minute: get("hour") * 60 + get("minute") + get("second") / 60 };
}

// Tage im Kalender der Welt weiterzählen (eigene Monate und Monatslängen)
export function addDays(cal: WikiCalendar, date: ClockDate, days: number): ClockDate {
  const lengths = cal.months.map((m) => m.days);
  const perYear = lengths.reduce((a, b) => a + b, 0);
  if (perYear <= 0) return date;
  // Wurde der Kalender inzwischen geändert, zählt der letzte gültige Monat bzw. Tag
  const month = Math.min(Math.max(date.month, 1), lengths.length);
  const day = Math.min(Math.max(date.day, 1), lengths[month - 1]);
  const total = lengths.slice(0, month - 1).reduce((a, b) => a + b, 0) + day - 1 + days;
  const years = Math.floor(total / perYear);
  let rest = total - years * perYear;
  let m = 0;
  while (rest >= lengths[m]) rest -= lengths[m++];
  return { year: date.year + years, month: m + 1, day: rest + 1 };
}

// Spielzeit zum Zeitpunkt now (Millisekunden)
export function clockAt(row: ClockRow | null, cal: WikiCalendar, now: number): ClockTime {
  if (!row || row.minute === null || !row.anchor_at) return realTime(cal, now);
  const elapsed = row.running ? (Math.max(0, now - Date.parse(row.anchor_at)) / 60_000) * clockSpeed(row.speed).factor : 0;
  const total = row.minute + elapsed;
  const days = Math.floor(total / DAY);
  const date = row.year !== null && row.month !== null && row.day !== null ? { year: row.year, month: row.month, day: row.day } : null;
  return { date: date ? addDays(cal, date, days) : null, minute: total - days * DAY };
}

export const formatClock = (minute: number): string => {
  const m = Math.floor(((minute % DAY) + DAY) % DAY);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

// „14:30“ → 870; ungültig → null
export function parseClock(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h < 24 && m < 60 ? h * 60 + m : null;
}

export function dayPhase(minute: number): string {
  const h = minute / 60;
  if (h < 5 || h >= 22) return "Nacht";
  if (h < 7) return "Morgendämmerung";
  if (h < 11) return "Vormittag";
  if (h < 14) return "Mittag";
  if (h < 17) return "Nachmittag";
  if (h < 19) return "Abenddämmerung";
  return "Abend";
}

const SKY: [number, string][] = [[0, "#0b1634"], [4.5, "#1e2a55"], [6.2, "#c27a83"], [8, "#5f93c4"], [12, "#6faedb"], [16.5, "#5f93c4"], [18.2, "#c9805e"], [19.8, "#3d3266"], [22, "#122044"], [24, "#0b1634"]];

// Farbe des Himmels, weich zwischen den Stützpunkten
export function skyColor(minute: number): string {
  const h = minute / 60;
  let i = 0;
  while (i < SKY.length - 2 && h >= SKY[i + 1][0]) i++;
  const [from, a] = SKY[i];
  const [to, b] = SKY[i + 1];
  const p = Math.max(0, Math.min(1, (h - from) / (to - from)));
  const rgb = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const x = rgb(a);
  const y = rgb(b);
  return `rgb(${x.map((v, k) => Math.round(v + (y[k] - v) * p)).join(",")})`;
}

// Sonne von 6 bis 18 Uhr, sonst Mond; progress: Weg über den Himmel von links (0) nach rechts (1)
export function skyBody(minute: number): { sun: boolean; progress: number } {
  const h = minute / 60;
  const sun = h >= 6 && h < 18;
  return { sun, progress: sun ? (h - 6) / 12 : ((h - 18 + 24) % 24) / 12 };
}
