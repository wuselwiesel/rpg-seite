import "server-only";
import { createClient } from "@/lib/supabase/server";
import { effectiveClock, SCENE_CLOCK_COLUMNS, type SceneClockRow, type SceneTimeInput } from "@/lib/scene-clock";
import type { WikiCalendar } from "@/lib/wiki-calendar";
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
  const [world, previous] = await Promise.all([
    worldClock(supabase, worldId),
    previousSceneId
      ? supabase.from("scene_clocks").select(SCENE_CLOCK_COLUMNS).eq("story_post_id", previousSceneId).maybeSingle<SceneClockRow>().then((r) => r.data)
      : Promise.resolve(null),
  ]);
  const time = clockAt(effectiveClock(previous, world), calendar, Date.now());
  return { date: time.date, minute: Math.floor(time.minute), weather: previous?.weather ?? null, temperature: previous?.temperature ?? null };
}

// Zeit und Wetter einer gerade begonnenen Szene speichern. Fehlt Tag oder Uhrzeit, gilt dafür der Stand der Welt.
export async function saveNewSceneTime(supabase: Supabase, worldId: string, calendar: WikiCalendar, storyPostId: string, input: SceneTimeInput): Promise<void> {
  const timed = input.date !== null || input.minute !== null;
  if (!timed && !input.weather && input.temperature === null) return;
  let time = {};
  if (timed) {
    const now = Date.now();
    const base = clockAt(await worldClock(supabase, worldId), calendar, now);
    const date = input.date ?? base.date;
    time = { year: date?.year ?? null, month: date?.month ?? null, day: date?.day ?? null, minute: input.minute ?? base.minute, anchor_at: new Date(now).toISOString() };
  }
  const { error } = await supabase.from("scene_clocks").insert({ story_post_id: storyPostId, weather: input.weather, temperature: input.temperature, ...time });
  if (error) console.error("Zeit und Wetter der Szene nicht gespeichert:", error.message);
}
