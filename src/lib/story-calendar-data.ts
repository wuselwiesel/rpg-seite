import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { datesFromRow, type EventColumns, type WikiCalendar } from "@/lib/wiki-calendar";
import { getChapters } from "@/lib/chapter-dates";
import { SCENE_DAY_COLUMNS } from "@/lib/scene-clock";
import { chaptersWritten, isBirthdayLabel, latestAnchor, parseBirthday, type CharacterBirthday, type DatedScene, type DayAnchor, type PlannedEvent } from "@/lib/story-calendar";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Alle sichtbaren, nicht archivierten Szenen der Welt mit ihrem Tag und den Kapiteln
export const loadDatedScenes = cache(async (worldId: string): Promise<DatedScene[]> => {
  const supabase = await createClient();
  const [{ data }, chapters] = await Promise.all([
    supabase
      .from("story_posts")
      .select(`id, title, created_at, previous_story_id, character_id, ${SCENE_DAY_COLUMNS}`)
      .eq("world_id", worldId)
      .eq("archived", false)
      .order("created_at", { ascending: true })
      .returns<(EventColumns & { id: string; title: string; created_at: string; previous_story_id: string | null; character_id: string })[]>(),
    getChapters(supabase, worldId),
  ]);
  return (data ?? []).map((s) => ({
    id: s.id,
    title: s.title,
    createdAt: s.created_at,
    previousId: s.previous_story_id,
    authorId: s.character_id,
    day: datesFromRow(s).start,
    chapters: chapters.filter((c) => c.sceneId === s.id).map((c) => ({ id: c.id, title: c.title, authorId: c.characterId, day: datesFromRow(c).start })),
  }));
});

// Das zuletzt Gespielte (nach dem Kalender der Welt), ohne die genannte Szene
export function latestOfScenes(scenes: DatedScene[], withoutSceneId?: string): DayAnchor | null {
  return latestAnchor(scenes.filter((s) => s.id !== withoutSceneId).flatMap((s) => [{ title: s.title, day: s.day }, ...s.chapters]));
}

// Vorgemerktes: datierte Ereignisse aus dem Wiki, die nicht aus einer Szene stammen
export async function loadPlannedEvents(supabase: Supabase, worldId: string): Promise<PlannedEvent[]> {
  const { data } = await supabase
    .from("wiki_pages")
    .select("id, title, event_year, event_month, event_day")
    .eq("world_id", worldId)
    .eq("is_draft", false)
    .is("source_story_id", null)
    .not("event_day", "is", null)
    .or("page_type.is.null,page_type.eq.ereignis")
    .returns<(EventColumns & { id: string; title: string })[]>();
  return (data ?? []).flatMap((r) => {
    const day = datesFromRow(r).start;
    return day ? [{ id: r.id, title: r.title, day }] : [];
  });
}

type Field = { label?: string; value?: string; secret?: boolean };

// Geburtstage aus den ChaBos (Angabe „Geburtstag“); Geheimes liegt in einer eigenen Tabelle und bleibt außen vor
export async function loadBirthdays(supabase: Supabase, worldId: string, calendar: WikiCalendar): Promise<CharacterBirthday[]> {
  const { data: characters } = await supabase.from("characters").select("id, name").eq("world_id", worldId).is("deleted_at", null).order("name").limit(1000).returns<{ id: string; name: string }[]>();
  const names = new Map((characters ?? []).map((c) => [c.id, c.name]));
  const ids = [...names.keys()];
  const out: CharacterBirthday[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data: sheets } = await supabase
      .from("character_sheets")
      .select("character_id, personalFields:data->personalFields")
      .in("character_id", ids.slice(i, i + 100))
      .returns<{ character_id: string; personalFields: Field[] | null }[]>();
    for (const s of sheets ?? []) {
      const field = (s.personalFields ?? []).find((f) => !f.secret && isBirthdayLabel(f.label ?? ""));
      const birthday = field && parseBirthday(calendar, String(field.value ?? ""));
      if (birthday) out.push({ ...birthday, characterId: s.character_id, name: names.get(s.character_id)! });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "de"));
}

// Wo kommt ein Charakter vor? Szenen: angelegt (nicht als Erzähler:in), mit dabei oder darin geschrieben. Kapitel: darin geschrieben.
export async function loadInvolvement(supabase: Supabase, worldId: string, characterId: string): Promise<{ scenes: Set<string>; chapters: Set<string> }> {
  const written: { sceneId: string; createdAt: string }[] = [];
  const PAGE = 1000;
  for (let from = 0; from < 20 * PAGE; from += PAGE) {
    const { data } = await supabase
      .from("story_entries")
      .select("story_post_id, created_at, story_posts!inner(world_id)")
      .eq("character_id", characterId)
      .eq("story_posts.world_id", worldId)
      .or("kind.is.null,kind.not.in.(chapter,narrator)")
      .order("created_at", { ascending: true })
      .range(from, from + PAGE - 1)
      .returns<{ story_post_id: string; created_at: string }[]>();
    written.push(...(data ?? []).map((e) => ({ sceneId: e.story_post_id, createdAt: e.created_at })));
    if ((data?.length ?? 0) < PAGE) break;
  }
  const [{ data: own }, { data: cast }, chapters] = await Promise.all([
    supabase.from("story_posts").select("id").eq("world_id", worldId).eq("character_id", characterId).not("narrator", "is", true),
    supabase.from("story_post_cast").select("story_post_id").eq("character_id", characterId),
    getChapters(supabase, worldId),
  ]);
  return {
    scenes: new Set([...written.map((e) => e.sceneId), ...(own ?? []).map((r) => r.id as string), ...(cast ?? []).map((r) => r.story_post_id as string)]),
    chapters: chaptersWritten(chapters, written),
  };
}
