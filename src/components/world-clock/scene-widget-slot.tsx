import { createClient } from "@/lib/supabase/server";
import { SCENE_CLOCK_COLUMNS, SCENE_DAY_COLUMNS, type SceneClockRow } from "@/lib/scene-clock";
import { loadBirthdays, loadPlannedEvents } from "@/lib/story-calendar-data";
import type { ChapterDay } from "@/lib/story-calendar";
import { datesFromRow, type EventColumns, type WikiCalendar } from "@/lib/wiki-calendar";
import { CLOCK_COLUMNS, type ClockRow } from "@/lib/world-clock";
import { SceneWidget } from "./scene-widget";

async function loadClocks(storyPostId: string, worldId: string, calendar: WikiCalendar) {
  const supabase = await createClient();
  const [scene, world, post, planned, birthdays] = await Promise.all([
    supabase.from("scene_clocks").select(SCENE_CLOCK_COLUMNS).eq("story_post_id", storyPostId).maybeSingle<SceneClockRow>(),
    supabase.from("world_clocks").select(CLOCK_COLUMNS).eq("world_id", worldId).maybeSingle<ClockRow>(),
    supabase.from("story_posts").select(SCENE_DAY_COLUMNS).eq("id", storyPostId).maybeSingle<EventColumns>(),
    loadPlannedEvents(supabase, worldId),
    loadBirthdays(supabase, worldId, calendar),
  ]);
  return scene.error || world.error || post.error ? null : { scene: scene.data, world: world.data, day: datesFromRow(post.data ?? {}).start, planned, birthdays, now: Date.now() };
}

// Server: lädt Zeit und Wetter der Szene und zeigt das Widget
export async function SceneWidgetSlot({ storyPostId, worldId, calendar, isAdmin, chapters }: { storyPostId: string; worldId: string; calendar: WikiCalendar; isAdmin: boolean; chapters: ChapterDay[] }) {
  const clocks = await loadClocks(storyPostId, worldId, calendar);
  if (!clocks) return null;
  return (
    <SceneWidget
      key={storyPostId}
      storyPostId={storyPostId}
      worldId={worldId}
      initial={clocks.scene}
      initialWorld={clocks.world}
      initialDay={clocks.day}
      initialChapters={chapters}
      planned={clocks.planned}
      birthdays={clocks.birthdays}
      calendar={calendar}
      isAdmin={isAdmin}
      serverNow={clocks.now}
    />
  );
}
