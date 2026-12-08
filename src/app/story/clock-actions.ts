"use server";

import { createClient } from "@/lib/supabase/server";
import { loadWikiCalendar } from "@/lib/wiki-calendar-data";
import { clockAt, clockSpeed, CLOCK_COLUMNS, CLOCK_SPEEDS, type ClockDate, type ClockRow, type ClockSpeed, type ClockTime } from "@/lib/world-clock";

// Wer stellen darf, regelt die Datenbank (world_clocks): Besitzer:in und Admins, je nach Einstellung alle Mitglieder.
const DENIED = "Die Uhr dürfen hier nur Besitzer:in und Admins stellen.";

export type ClockResult = { row: ClockRow } | { error: string };

type Change = { running?: boolean; speed?: ClockSpeed; time?: ClockTime };

// Jede Änderung hält zuerst fest, wie spät es gerade ist, damit die Zeit dabei nicht springt
async function changeClock(worldId: string, change: Change): Promise<ClockResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };

  const [{ data: current, error: loadError }, calendar] = await Promise.all([
    supabase.from("world_clocks").select(CLOCK_COLUMNS).eq("world_id", worldId).maybeSingle<ClockRow>(),
    loadWikiCalendar(worldId),
  ]);
  if (loadError) return { error: "Die Uhr konnte nicht geladen werden." };

  const now = Date.now();
  const time = change.time ?? clockAt(current, calendar, now);
  const values = {
    speed: change.speed ?? clockSpeed(current?.speed).id,
    running: change.running ?? current?.running ?? true,
    year: time.date?.year ?? null,
    month: time.date?.month ?? null,
    day: time.date?.day ?? null,
    minute: time.minute,
    anchor_at: new Date(now).toISOString(),
  };

  const query = current
    ? supabase.from("world_clocks").update(values).eq("world_id", worldId)
    : supabase.from("world_clocks").insert({ world_id: worldId, ...values });
  const { data, error } = await query.select(CLOCK_COLUMNS).maybeSingle<ClockRow>();
  if (error) return { error: error.code === "42501" ? DENIED : "Die Uhr konnte nicht gestellt werden." };
  return data ? { row: data } : { error: DENIED };
}

export async function setClockRunning(worldId: string, running: boolean): Promise<ClockResult> {
  return changeClock(worldId, { running });
}

export async function setClockSpeed(worldId: string, speed: string): Promise<ClockResult> {
  const found = CLOCK_SPEEDS.find((s) => s.id === speed);
  return found ? changeClock(worldId, { speed: found.id }) : { error: "Unbekanntes Tempo." };
}

export async function setClockTime(worldId: string, date: ClockDate | null, minute: number): Promise<ClockResult> {
  if (!Number.isInteger(minute) || minute < 0 || minute >= 1440) return { error: "Bitte eine Uhrzeit angeben." };
  if (date) {
    const calendar = await loadWikiCalendar(worldId);
    const month = calendar.months[date.month - 1];
    if (!Number.isInteger(date.year) || Math.abs(date.year) > 1_000_000 || !month || !Number.isInteger(date.day) || date.day < 1 || date.day > month.days)
      return { error: "Dieses Datum gibt es im Kalender der Welt nicht." };
  }
  return changeClock(worldId, { time: { date, minute } });
}
