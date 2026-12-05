// Zeit und Wetter einer Szene (Tabelle scene_clocks). Ohne eigene Zeit läuft die Szene mit der Spieluhr der Welt.

import { isStandardCalendar, parseEventDate, type EventDate, type WikiCalendar } from "./wiki-calendar";
import { parseTemperature, weatherById, type WeatherId } from "./weather";
import { parseClock, type ClockRow } from "./world-clock";

export type SceneClockRow = Omit<ClockRow, "open_to_all"> & { weather: string | null; temperature: number | null };
export const SCENE_CLOCK_COLUMNS = "speed, running, year, month, day, minute, anchor_at, weather, temperature";

// Welche Zeit gilt: die eigene der Szene, sonst die der Welt
export function effectiveClock(scene: SceneClockRow | null, world: ClockRow | null): ClockRow | null {
  if (!scene || scene.minute === null) return world;
  return { open_to_all: !!world?.open_to_all, speed: scene.speed, running: scene.running, year: scene.year, month: scene.month, day: scene.day, minute: scene.minute, anchor_at: scene.anchor_at };
}

export type SceneTimeInput = {
  date: (EventDate & { month: number; day: number }) | null;
  minute: number | null;
  weather: WeatherId | null;
  temperature: number | null;
};

// Felder „Zeit und Wetter“ beim Erstellen einer Szene: scene_date (JJJJ-MM-TT) beim gewöhnlichen Kalender,
// sonst date_year/date_month/date_day; dazu scene_time, scene_weather, scene_temperature. Alles darf leer sein.
export function readSceneTime(calendar: WikiCalendar, get: (name: string) => string): SceneTimeInput | { error: string } {
  let raw = { year: get("date_year"), month: get("date_month"), day: get("date_day") };
  const picked = get("scene_date").trim();
  if (isStandardCalendar(calendar) && picked) {
    const match = /^(\d{4,6})-(\d{2})-(\d{2})$/.exec(picked);
    if (!match) return { error: "Bitte gib einen Tag an." };
    raw = { year: match[1], month: match[2], day: match[3] };
  }
  const parsed = parseEventDate(calendar, raw);
  if (parsed && "error" in parsed) return { error: parsed.error };
  if (parsed && (parsed.month === null || parsed.day === null)) return { error: "Bitte gib Tag, Monat und Jahr an." };

  const time = get("scene_time").trim();
  const minute = time ? parseClock(time) : null;
  if (time && minute === null) return { error: "Bitte gib eine Uhrzeit an." };

  const temperature = parseTemperature(get("scene_temperature"));
  if (temperature === undefined) return { error: "Die Grad müssen eine Zahl zwischen −90 und 70 sein." };

  return {
    date: parsed as SceneTimeInput["date"],
    minute,
    weather: weatherById(get("scene_weather"))?.id ?? null,
    temperature,
  };
}
