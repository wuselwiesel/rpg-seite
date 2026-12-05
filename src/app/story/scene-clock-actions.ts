"use server";

import { createClient } from "@/lib/supabase/server";
import { loadWikiCalendar } from "@/lib/wiki-calendar-data";
import { effectiveClock, SCENE_CLOCK_COLUMNS, type SceneClockRow } from "@/lib/scene-clock";
import { MAX_TEMPERATURE, MIN_TEMPERATURE, weatherById } from "@/lib/weather";
import { clockAt, CLOCK_COLUMNS, CLOCK_SPEEDS, type ClockDate, type ClockRow, type ClockSpeed, type ClockTime } from "@/lib/world-clock";

// Wer ändern darf, regelt die Datenbank (scene_clocks): wie bei der Spieluhr der Welt.
const DENIED = "Zeit und Wetter dürfen hier nur Besitzer:in und Admins ändern.";
const FAILED = "Das konnte nicht gespeichert werden.";

export type SceneClockResult = { row: SceneClockRow } | { error: string };

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function load(supabase: Supabase, storyPostId: string) {
  const { data: scene } = await supabase.from("story_posts").select("world_id").eq("id", storyPostId).maybeSingle<{ world_id: string }>();
  if (!scene) return null;
  const [{ data: own, error }, { data: world }, calendar] = await Promise.all([
    supabase.from("scene_clocks").select(SCENE_CLOCK_COLUMNS).eq("story_post_id", storyPostId).maybeSingle<SceneClockRow>(),
    supabase.from("world_clocks").select(CLOCK_COLUMNS).eq("world_id", scene.world_id).maybeSingle<ClockRow>(),
    loadWikiCalendar(scene.world_id),
  ]);
  return error ? null : { own, world, calendar };
}

async function save(supabase: Supabase, storyPostId: string, exists: boolean, values: Partial<SceneClockRow>): Promise<SceneClockResult> {
  const query = exists
    ? supabase.from("scene_clocks").update(values).eq("story_post_id", storyPostId)
    : supabase.from("scene_clocks").insert({ story_post_id: storyPostId, ...values });
  const { data, error } = await query.select(SCENE_CLOCK_COLUMNS).maybeSingle<SceneClockRow>();
  if (error) return { error: error.code === "42501" ? DENIED : FAILED };
  return data ? { row: data } : { error: DENIED };
}

type Change = { running?: boolean; speed?: ClockSpeed; time?: ClockTime };

// Jede Änderung hält zuerst fest, wie spät es in der Szene gerade ist, damit die Zeit dabei nicht springt
async function changeClock(storyPostId: string, change: Change): Promise<SceneClockResult> {
  const supabase = await createClient();
  const state = await load(supabase, storyPostId);
  if (!state) return { error: FAILED };
  const current = effectiveClock(state.own, state.world);
  const now = Date.now();
  const time = change.time ?? clockAt(current, state.calendar, now);
  return save(supabase, storyPostId, !!state.own, {
    speed: change.speed ?? current?.speed ?? "normal",
    running: change.running ?? current?.running ?? true,
    year: time.date?.year ?? null,
    month: time.date?.month ?? null,
    day: time.date?.day ?? null,
    minute: time.minute,
    anchor_at: new Date(now).toISOString(),
  });
}

export async function setSceneClockRunning(storyPostId: string, running: boolean): Promise<SceneClockResult> {
  return changeClock(storyPostId, { running });
}

export async function setSceneClockSpeed(storyPostId: string, speed: string): Promise<SceneClockResult> {
  const found = CLOCK_SPEEDS.find((s) => s.id === speed);
  return found ? changeClock(storyPostId, { speed: found.id }) : { error: "Unbekanntes Tempo." };
}

export async function setSceneClockTime(storyPostId: string, date: ClockDate | null, minute: number): Promise<SceneClockResult> {
  if (!Number.isInteger(minute) || minute < 0 || minute >= 1440) return { error: "Bitte eine Uhrzeit angeben." };
  if (date) {
    const supabase = await createClient();
    const state = await load(supabase, storyPostId);
    if (!state) return { error: FAILED };
    const month = state.calendar.months[date.month - 1];
    if (!Number.isInteger(date.year) || Math.abs(date.year) > 1_000_000 || !month || !Number.isInteger(date.day) || date.day < 1 || date.day > month.days)
      return { error: "Dieses Datum gibt es im Kalender der Welt nicht." };
  }
  return changeClock(storyPostId, { time: { date, minute } });
}

export async function setSceneWeather(storyPostId: string, weather: string | null, temperature: number | null): Promise<SceneClockResult> {
  if (weather !== null && !weatherById(weather)) return { error: "Unbekanntes Wetter." };
  if (temperature !== null && (!Number.isInteger(temperature) || temperature < MIN_TEMPERATURE || temperature > MAX_TEMPERATURE))
    return { error: "Die Grad müssen eine Zahl zwischen −90 und 70 sein." };
  const supabase = await createClient();
  const state = await load(supabase, storyPostId);
  if (!state) return { error: FAILED };
  return save(supabase, storyPostId, !!state.own, { weather, temperature });
}
