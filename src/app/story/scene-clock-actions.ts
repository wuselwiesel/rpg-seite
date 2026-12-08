"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { columnsFromDates, datesFromRow, sortKey, type EventColumns } from "@/lib/wiki-calendar";
import { loadWikiCalendar } from "@/lib/wiki-calendar-data";
import { effectiveClock, moveSceneDay, SCENE_CLOCK_COLUMNS, SCENE_DAY_COLUMNS, type SceneClockRow } from "@/lib/scene-clock";
import { MAX_TEMPERATURE, MIN_TEMPERATURE, weatherById } from "@/lib/weather";
import { clockAt, clockSpeed, CLOCK_COLUMNS, CLOCK_SPEEDS, type ClockDate, type ClockRow, type ClockSpeed } from "@/lib/world-clock";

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

type Change = { running?: boolean; speed?: ClockSpeed; minute?: number };

// Jede Änderung hält zuerst fest, wie spät es in der Szene gerade ist, damit die Zeit dabei nicht springt
async function changeClock(storyPostId: string, change: Change): Promise<SceneClockResult> {
  const supabase = await createClient();
  const state = await load(supabase, storyPostId);
  if (!state) return { error: FAILED };
  const current = effectiveClock(state.own, state.world);
  const now = Date.now();
  const minute = change.minute ?? clockAt(current, state.calendar, now).minute;
  return save(supabase, storyPostId, !!state.own, {
    speed: change.speed ?? clockSpeed(current?.speed).id,
    running: change.running ?? current?.running ?? true,
    minute,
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

// Der Tag steht an der Szene (wie unter „Ändern“), damit Kalender und Zeitleiste denselben zeigen
async function saveSceneDay(storyPostId: string, date: ClockDate): Promise<string | null> {
  const supabase = await createClient();
  const { data: scene } = await supabase
    .from("story_posts")
    .select(`location, in_world_time, short_summary, ${SCENE_DAY_COLUMNS}`)
    .eq("id", storyPostId)
    .maybeSingle<EventColumns & { location: string | null; in_world_time: string | null; short_summary: string | null }>();
  if (!scene) return FAILED;
  const dates = datesFromRow(scene);
  if (dates.start?.month != null && dates.start.day != null && sortKey(dates.start) === sortKey(date)) return null;
  const c = columnsFromDates(moveSceneDay(dates, date));
  const { error } = await supabase.rpc("set_scene_meta", {
    p_story_post_id: storyPostId,
    p_location: scene.location ?? "",
    p_in_world_time: scene.in_world_time ?? "",
    p_short_summary: scene.short_summary ?? "",
    p_year: c.event_year,
    p_month: c.event_month,
    p_day: c.event_day,
    p_end_year: c.event_end_year,
    p_end_month: c.event_end_month,
    p_end_day: c.event_end_day,
  });
  if (error) return error.message === "Keine Berechtigung" ? "Das Datum dürfen nur Mitspielende dieser Welt ändern." : FAILED;
  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/story");
  revalidatePath("/wiki/zeitleiste");
  revalidatePath("/wiki/kalender");
  return null;
}

// date null: Das Datum der Szene bleibt, wie es ist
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
  // Zuerst die Uhr: nur wer sie stellen darf, ändert hier auch den Tag
  const result = await changeClock(storyPostId, { minute });
  if ("error" in result || !date) return result;
  const message = await saveSceneDay(storyPostId, date);
  return message ? { error: message } : result;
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
