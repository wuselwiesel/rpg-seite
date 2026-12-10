import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveWorld } from "@/lib/worlds";
import { getWorldRights } from "@/lib/world-rights";
import { getWikiFolders, getWikiPageRows } from "@/lib/wiki-data";
import { buildWikiTree, folderOptions, pageOptions } from "@/lib/wiki-tree";
import { getWorldCharacterTerms } from "@/lib/wiki-characters";
import { getWikiCalendar } from "@/lib/wiki-calendar-data";
import { SCENE_NOTE_HEADING, sceneNoteLine } from "@/lib/scene-note";
import { sanitizePostHtml } from "@/lib/sanitize";
import { WikiForm } from "../wiki-form";

export const metadata = { title: "Neuer Artikel" };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function NewWikiPagePage({ searchParams }: PageProps<"/wiki/new">) {
  const sp = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const world = await getActiveWorld(user.id);
  if (!world) redirect("/worlds");
  if (!(await getWorldRights(world.id, user.id)).wikiCreate) redirect("/wiki");

  const [folders, pages, characters] = await Promise.all([getWikiFolders(world.id), getWikiPageRows(world.id), getWorldCharacterTerms(world.id)]);
  const tree = buildWikiTree(folders, pages);

  // Aus einer Szene markiert („Neue Seite“): Zitat mit Link zur Stelle als Anfang des Texts, nur für Szenen dieser Welt
  let content = "";
  const sceneId = first(sp.szene);
  const quote = first(sp.zitat).replace(/\s+/g, " ").trim().slice(0, 600);
  if (quote && /^[0-9a-f-]{36}$/i.test(sceneId)) {
    const { data: scene } = await supabase.from("story_posts").select("id, title").eq("id", sceneId).eq("world_id", world.id).maybeSingle<{ id: string; title: string }>();
    if (scene) content = sanitizePostHtml(SCENE_NOTE_HEADING + sceneNoteLine(`„${quote}“`, scene, first(sp.beitrag) || null));
  }

  return (
    <div>
      <h1 className="mb-6 font-serif text-4xl text-fg">Neuer Artikel</h1>
      <WikiForm
        folders={folderOptions(tree.folders)}
        parentChoices={pageOptions(tree)}
        calendar={await getWikiCalendar(world.id)}
        characters={characters.map((c) => ({ id: c.id, name: c.name, avatar_url: c.avatarUrl }))}
        linkTargets={pages.map((p) => ({ id: p.id, title: p.title })).sort((a, b) => a.title.localeCompare(b.title, "de"))}
        worldToc={world.wiki_toc_default ?? null}
        defaults={{ title: first(sp.title), folder: first(sp.folder), parent: first(sp.parent), type: first(sp.type), content }}
      />
    </div>
  );
}
