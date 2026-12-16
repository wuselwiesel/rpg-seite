import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveCharacter, getMentionableCharacters, getOwnCharacters, getOwnNpcs, getWorldCharacters } from "@/lib/active-character";
import { getActiveWorld } from "@/lib/worlds";
import { getWorldRights } from "@/lib/world-rights";
import { getWikiCalendar } from "@/lib/wiki-calendar-data";
import { loadSceneTimeStart } from "@/lib/scene-clock-data";
import type { StoryArc } from "@/lib/types";
import { NewStoryPostForm } from "./new-story-post-form";
import { NoCharacterBanner } from "@/components/no-character-banner";

export const metadata = { title: "Neue Szene" };

export default async function NewStoryPostPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const activeWorld = await getActiveWorld(user.id);
  if (!activeWorld) redirect("/worlds");
  if (!(await getWorldRights(activeWorld.id, user.id)).storyCreate) redirect("/story");

  const [{ data: arcs }, activeCharacter, mentionableCharacters, { data: locationRows }] = await Promise.all([
    supabase
      .from("story_arcs")
      .select("*")
      .eq("world_id", activeWorld.id)
      .order("name")
      .returns<StoryArc[]>(),
    getActiveCharacter(user.id, activeWorld.id),
    getMentionableCharacters(user.id, activeWorld.id),
    supabase.from("story_posts").select("location").eq("world_id", activeWorld.id).not("location", "is", null),
  ]);
  if (!activeCharacter) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <h1 className="mb-3 font-serif text-3xl text-fg">Neue Szene</h1>
        <NoCharacterBanner worldId={activeWorld.id} />
      </div>
    );
  }
  const locations = Array.from(new Set((locationRows ?? []).map((r) => r.location as string))).sort();

  // Verstorbene können nicht mehr mitspielen
  const worldCharacters = (await getWorldCharacters(user.id, activeWorld.id)).filter((c) => !c.died_at);
  const [ownChars, ownNpcs, calendar] = await Promise.all([getOwnCharacters(user.id, activeWorld.id), getOwnNpcs(user.id, activeWorld.id), getWikiCalendar(activeWorld.id)]);
  const ownCharacters = [...ownChars, ...ownNpcs];
  const timeStart = await loadSceneTimeStart(activeWorld.id, calendar);

  return (
    <div className="mx-auto max-w-2xl xl:max-w-3xl 2xl:max-w-4xl px-4 py-10">
      <h1 className="mb-6 font-serif text-3xl text-fg">Neue Szene</h1>
      <NewStoryPostForm
        arcs={arcs ?? []}
        allCharacters={mentionableCharacters}
        worldCharacters={worldCharacters}
        ownCharacters={ownCharacters}
        activeCharacterId={activeCharacter?.id ?? null}
        locations={locations}
        calendar={calendar}
        timeStart={timeStart}
      />
    </div>
  );
}
