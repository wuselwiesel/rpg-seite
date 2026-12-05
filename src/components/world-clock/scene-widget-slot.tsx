import { createClient } from "@/lib/supabase/server";
import { SCENE_CLOCK_COLUMNS, type SceneClockRow } from "@/lib/scene-clock";
import type { WikiCalendar } from "@/lib/wiki-calendar";
import { CLOCK_COLUMNS, type ClockRow } from "@/lib/world-clock";
import { SceneWidget } from "./scene-widget";

async function loadClocks(storyPostId: string, worldId: string) {
  const supabase = await createClient();
  const [scene, world] = await Promise.all([
    supabase.from("scene_clocks").select(SCENE_CLOCK_COLUMNS).eq("story_post_id", storyPostId).maybeSingle<SceneClockRow>(),
    supabase.from("world_clocks").select(CLOCK_COLUMNS).eq("world_id", worldId).maybeSingle<ClockRow>(),
  ]);
  return scene.error || world.error ? null : { scene: scene.data, world: world.data, now: Date.now() };
}

// Server: lädt Zeit und Wetter der Szene und zeigt das Widget
export async function SceneWidgetSlot({ storyPostId, worldId, calendar, isAdmin }: { storyPostId: string; worldId: string; calendar: WikiCalendar; isAdmin: boolean }) {
  const clocks = await loadClocks(storyPostId, worldId);
  if (!clocks) return null;
  return <SceneWidget key={storyPostId} storyPostId={storyPostId} worldId={worldId} initial={clocks.scene} initialWorld={clocks.world} calendar={calendar} isAdmin={isAdmin} serverNow={clocks.now} />;
}
