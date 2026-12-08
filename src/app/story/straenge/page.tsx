import { redirect } from "next/navigation";
import { StorySections } from "@/components/story-sections";
import { createClient } from "@/lib/supabase/server";
import { getActiveWorld } from "@/lib/worlds";
import { orderScenes } from "@/lib/arc-graph";
import { BRANCH_COLORS } from "@/lib/scene-branch";
import { datesFromRow, formatDate, sortKey, type EventColumns } from "@/lib/wiki-calendar";
import { loadWikiCalendar } from "@/lib/wiki-calendar-data";
import { ArcGraphView } from "./arc-graph-view";

export const metadata = { title: "Handlungsstränge" };

type Row = EventColumns & {
  id: string;
  title: string;
  created_at: string;
  previous_story_id: string | null;
  story_post_arcs: { arc_id: string }[];
  scene_branches: { id: string; name: string; color: string; created_at: string; story_entries: { count: number }[] }[];
};

export default async function ArcGraphPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const world = await getActiveWorld(user.id);
  if (!world) redirect("/worlds");

  // Nur Szenen, die man selbst sehen darf (regelt die Datenbank)
  const [{ data: rows }, { data: arcRows }, calendar] = await Promise.all([
    supabase
      .from("story_posts")
      .select("id, title, created_at, previous_story_id, event_year, event_month, event_day, story_post_arcs(arc_id), scene_branches(id, name, color, created_at, story_entries!story_entries_branch_id_fkey(count))")
      .eq("world_id", world.id)
      .eq("archived", false)
      .order("created_at", { ascending: true })
      .limit(1000)
      .returns<Row[]>(),
    supabase.from("story_arcs").select("id, name").eq("world_id", world.id).order("created_at", { ascending: true }).returns<{ id: string; name: string }[]>(),
    loadWikiCalendar(world.id),
  ]);

  // Farbe nach dem Alter des Strangs, damit sie gleich bleibt
  const colored = (arcRows ?? []).map((a, i) => ({ ...a, color: BRANCH_COLORS[i % BRANCH_COLORS.length] }));
  const position = new Map(colored.map((a, i) => [a.id, i]));
  const scenes = orderScenes(
    (rows ?? []).map((r) => {
      const date = datesFromRow(r).start;
      return {
        id: r.id,
        title: r.title,
        createdAt: r.created_at,
        previousId: r.previous_story_id,
        arcIds: r.story_post_arcs.map((a) => a.arc_id).sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0)),
        dateKey: date ? sortKey(date) : null,
        dateText: date ? formatDate(calendar, date) : null,
        // Stränge innerhalb der Szene, in der Reihenfolge ihrer Entstehung
        branches: [...r.scene_branches]
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .map((b) => ({ id: b.id, name: b.name, color: b.color, count: b.story_entries[0]?.count ?? 0 })),
      };
    }),
  );
  const arcs = colored.map((a) => ({ ...a, count: scenes.filter((s) => s.arcIds.includes(a.id)).length })).filter((a) => a.count > 0);

  return (
    <div className="mx-auto max-w-2xl xl:max-w-3xl px-4 py-6 sm:py-10">
      <h1 className="mb-4 font-serif text-3xl text-fg">Story</h1>
      <StorySections current="straenge" />
      {arcs.length === 0 && !scenes.some((s) => s.branches.length > 0) ? (
        <p className="rounded-xl border border-line bg-surface p-5 text-sm text-muted">
          Noch keine Handlungsstränge. Öffne eine Szene und tippe oben auf „Handlungsstrang“, dann erscheint er hier.
        </p>
      ) : (
        <ArcGraphView arcs={arcs} scenes={scenes} />
      )}
    </div>
  );
}
