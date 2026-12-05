import "server-only";
import { createClient } from "@/lib/supabase/server";
import { effectiveClock, fullDay, SCENE_CLOCK_COLUMNS, SCENE_DAY_COLUMNS, type SceneClockRow, type SceneTimeInput } from "@/lib/scene-clock";
import { datesFromRow, type EventColumns, type WikiCalendar } from "@/lib/wiki-calendar";
import { clockAt, CLOCK_COLUMNS, type ClockDate, type ClockRow } from "@/lib/world-clock";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type SceneTimeStart = { date: ClockDate | null; minute: number; weather: string | null; temperature: number | null };

async function worldClock(supabase: Supabase, worldId: string): Promise<ClockRow | null> {
  const { data } = await supabase.from("world_clocks").select(CLOCK_COLUMNS).eq("world_id", worldId).maybeSingle<ClockRow>();
  return data;
}

// Womit „Zeit und Wetter“ vorausgefüllt wird: mit dem Stand der Welt, bei einer Folgeszene mit dem der vorigen Szene
export async function loadSceneTimeStart(worldId: string, calendar: WikiCalendar, previousSceneId?: string): Promise<SceneTimeStart> {
  const supabase = await createClient();
  const [world, previous, scene] = await Promise.all([
    worldClock(supabase, worldId),
    previousSceneId
      ? supabase.from("scene_clocks").select(SCENE_CLOCK_COLUMNS).eq("story_post_id", previousSceneId).maybeSingle<SceneClockRow>().then((r) => r.data)
      : Promise.resolve(null),
    previousSceneId
      ? supabase.from("story_posts").select(SCENE_DAY_COLUMNS).eq("id", previousSceneId).maybeSingle<EventColumns>().then((r) => r.data)
      : Promise.resolve(null),
  ]);
  const now = Date.now();
  const minute = clockAt(effectiveClock(previous, world), calendar, now).minute;
  const days = datesFromRow(scene ?? {});
  const date = fullDay(days.end) ?? fullDay(days.start) ?? clockAt(world, calendar, now).date;
  return { date, minute: Math.floor(minute), weather: previous?.weather ?? null, temperature: previous?.temperature ?? null };
}

// Uhrzeit und Wetter einer gerade begonnenen Szene speichern (den Tag trägt die Szene selbst).
// Ohne Uhrzeit läuft die Szene mit der Spieluhr der Welt.
export async function saveNewSceneTime(supabase: Supabase, storyPostId: string, input: SceneTimeInput): Promise<void> {
  if (input.minute === null && !input.weather && input.temperature === null) return;
  const time = input.minute === null ? {} : { minute: input.minute, anchor_at: new Date().toISOString() };
  const { error } = await supabase.from("scene_clocks").insert({ story_post_id: storyPostId, weather: input.weather, temperature: input.temperature, ...time });
  if (error) console.error("Zeit und Wetter der Szene nicht gespeichert:", error.message);
}
