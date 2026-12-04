import { createClient } from "@/lib/supabase/server";
import type { WikiCalendar } from "@/lib/wiki-calendar";
import { CLOCK_COLUMNS, type ClockRow } from "@/lib/world-clock";
import { WorldClock } from "./world-clock";

async function loadClock(worldId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("world_clocks").select(CLOCK_COLUMNS).eq("world_id", worldId).maybeSingle<ClockRow>();
  return error ? null : { row: data, now: Date.now() };
}

// Spieluhr der Welt (Server): lädt den Stand und zeigt den Streifen
export async function WorldClockSlot({ worldId, calendar, isAdmin }: { worldId: string; calendar: WikiCalendar; isAdmin: boolean }) {
  const clock = await loadClock(worldId);
  if (!clock) return null;
  return <WorldClock key={worldId} worldId={worldId} initial={clock.row} calendar={calendar} isAdmin={isAdmin} serverNow={clock.now} />;
}
