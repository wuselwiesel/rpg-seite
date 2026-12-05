import { createClient } from "@/lib/supabase/server";
import { SCENE_CLOCK_COLUMNS, SCENE_DAY_COLUMNS, type SceneClockRow } from "@/lib/scene-clock";
import { datesFromRow, type EventColumns, type WikiCalendar } from "@/lib/wiki-calendar";
import { CLOCK_COLUMNS, type ClockRow } from "@/lib/world-clock";
import { SceneWidget } from "./scene-widget";

async function loadClocks(storyPostId: string, worldId: string) {
  const supabase = await createClient();
  const [scene, world, post] = await Promise.all([
    supabase.from("scene_clocks").select(SCENE_CLOCK_COLUMNS).eq("story_post_id", storyPostId).maybeSingle<SceneClockRow>(),
    supabase.from("world_clocks").select(CLOCK_COLUMNS).eq("world_id", worldId).maybeSingle<ClockRow>(),
    supabase.from("story_posts").select(SCENE_DAY_COLUMNS).eq("id", storyPostId).maybeSingle<EventColumns>(),
  ]);
  return scene.error || world.error || post.error ? null : { scene: scene.data, world: world.data, day: datesFromRow(post.data ?? {}).start, now: Date.now() };
}

// Server: lädt Zeit und Wetter der Szene und zeigt das Widget
export async function SceneWidgetSlot({ storyPostId, worldId, calendar, isAdmin }: { storyPostId: string; worldId: string; calendar: WikiCalendar; isAdmin: boolean }) {
  const clocks = await loadClocks(storyPostId, worldId);
  if (!clocks) return null;
  return <SceneWidget key={storyPostId} storyPostId={storyPostId} worldId={worldId} initial={clocks.scene} initialWorld={clocks.world} initialDay={clocks.day} calendar={calendar} isAdmin={isAdmin} serverNow={clocks.now} />;
}
