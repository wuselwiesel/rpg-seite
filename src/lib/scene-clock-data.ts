import "server-only";
import { createClient } from "@/lib/supabase/server";
import { effectiveClock, SCENE_CLOCK_COLUMNS, type SceneClockRow, type SceneTimeInput } from "@/lib/scene-clock";
import type { WikiCalendar } from "@/lib/wiki-calendar";
import type { DayAnchor } from "@/lib/story-calendar";
import { latestOfScenes, loadDatedScenes } from "@/lib/story-calendar-data";
import { clockAt, CLOCK_COLUMNS, type ClockRow } from "@/lib/world-clock";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// anchor: wann das zuletzt Gespielte war (für „Gleicher Tag“ und „Nächster Tag“)
export type SceneTimeStart = { minute: number; weather: string | null; temperature: number | null; anchor?: DayAnchor | null };

async function worldClock(supabase: Supabase, worldId: string): Promise<ClockRow | null> {
  const { data } = await supabase.from("world_clocks").select(CLOCK_COLUMNS).eq("world_id", worldId).maybeSingle<ClockRow>();
  return data;
}

// Womit „Zeit und Wetter“ vorausgefüllt wird: mit der Uhrzeit der Welt, bei einer Folgeszene mit Uhrzeit und Wetter der
// vorigen Szene. Den Tag wählt man immer selbst: Nur was eingetragen wird, steht im Kalender.
export async function loadSceneTimeStart(worldId: string, calendar: WikiCalendar, previousSceneId?: string): Promise<SceneTimeStart> {
  const supabase = await createClient();
  const [world, scenes, previous] = await Promise.all([
    worldClock(supabase, worldId),
    loadDatedScenes(worldId),
    previousSceneId
      ? supabase.from("scene_clocks").select(SCENE_CLOCK_COLUMNS).eq("story_post_id", previousSceneId).maybeSingle<SceneClockRow>().then((r) => r.data)
      : Promise.resolve(null),
  ]);
  const minute = clockAt(effectiveClock(previous, world), calendar, Date.now()).minute;
  const chain = scenes.filter((s) => s.id === previousSceneId);
  const anchor = latestOfScenes(chain) ?? latestOfScenes(scenes);
  return { minute: Math.floor(minute), weather: previous?.weather ?? null, temperature: previous?.temperature ?? null, anchor };
}

// Uhrzeit und Wetter einer gerade begonnenen Szene speichern (den Tag trägt die Szene selbst).
// Ohne Uhrzeit läuft die Szene mit der Spieluhr der Welt.
export async function saveNewSceneTime(supabase: Supabase, storyPostId: string, input: SceneTimeInput): Promise<void> {
  if (input.minute === null && !input.weather && input.temperature === null) return;
  const time = input.minute === null ? {} : { minute: input.minute, anchor_at: new Date().toISOString() };
  const { error } = await supabase.from("scene_clocks").insert({ story_post_id: storyPostId, weather: input.weather, temperature: input.temperature, ...time });
  if (error) console.error("Zeit und Wetter der Szene nicht gespeichert:", error.message);
}
