import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { redirectToRoute } from "@/lib/redirect-to-route";
import { SceneSummary } from "./scene-summary";
import { recapToHtml } from "@/lib/recap-html";
import { segmentsToPlain } from "@/lib/segments";
import { createClient } from "@/lib/supabase/server";
import { getActiveCharacter, getMentionableCharacters, getOwnCharacters, getOwnNpcs, getWorldCharacters } from "@/lib/active-character";
import { CharacterAvatar } from "@/components/character-avatar";
import { NarratorAvatar } from "@/components/narrator-avatar";
import { formatDateTime, timeAgoShort } from "@/lib/format";
import { stripHtml } from "@/lib/strip-html";
import { sanitizePostHtml } from "@/lib/sanitize";
import { autolinkHtml } from "@/lib/autolink";
import { parseMentionedCharacterIdsFromHtml } from "@/lib/mentions";
import { getWikiTerms } from "@/lib/wiki-terms";
import { findLocationPageId } from "@/lib/location-link";
import { getWikiCalendar } from "@/lib/wiki-calendar-data";
import { loadSceneTimeStart } from "@/lib/scene-clock-data";
import { anchorBeforeChapter, anchorBeforeScene, latestAnchor, type DatedScene } from "@/lib/story-calendar";
import { latestOfScenes, loadDatedScenes } from "@/lib/story-calendar-data";
import { getWikiTypes } from "@/lib/wiki-data";
import { datesFromRow } from "@/lib/wiki-calendar";
import type { StoryEntry, StoryPost } from "@/lib/types";
import { SceneCast } from "./scene-cast";
import { SceneConditions } from "./scene-conditions";
import { SceneTable } from "./scene-table";
import { SceneWidgetSlot } from "@/components/world-clock/scene-widget-slot";
import { SceneArc } from "./scene-arc";
import { StoryComposer } from "./story-composer";
import { StoryEntryItem } from "./story-entry-item";
import { EntryList } from "./entry-list";
import { SceneMaskProvider } from "./scene-masks";
import { SceneBranchProvider } from "./scene-branches";
import type { SceneBranch } from "@/lib/scene-branch";
import { ENTRIES_SELECT, maskCharacter, maskKey, realCharacterIds, withMask, type SceneMask } from "@/lib/scene-mask";
import { getOwnMasks } from "@/lib/scene-mask-server";
import { TurnTitle } from "@/components/turn-title";
import { ClipSelectionProvider } from "./clip-selection";
import { CombatProvider } from "./combat";
import { loadLuckOffers } from "@/lib/luck-offer-server";
import { hasCombat, type CombatAttack } from "@/lib/combat";
import { getWorldTalents } from "@/lib/world-talents";
import { SelectionToWiki } from "./selection-to-wiki";
import { getWorldRights } from "@/lib/world-rights";
import { ScrollToLast } from "./scroll-to-last";
import { ScrollToEntry } from "./scroll-to-entry";
import { JumpToLast, JumpToStartFloating } from "./jump-to-last";
import { SceneSearch } from "./scene-search";
import { SceneNote } from "./scene-note";
import { TargetNotesButton } from "@/components/target-notes-button";
import { noteCountForTarget } from "@/lib/notes-data";
import { ChapterStrip } from "./chapter-strip";
import { SceneMargin } from "./scene-margin";
import { StoryPostControls } from "./story-post-controls";
import { SceneMeta } from "./scene-meta";
import type { SceneTrack } from "./scene-tracks";
import { StoryPostBody } from "./story-post-body";
import { TurnBanner } from "./turn-banner";
import { SceneNotice } from "./scene-notice";
import { SceneSessions } from "./scene-sessions";
import { SceneRating } from "./scene-rating";
import { recentCharacterIds } from "@/lib/bundle-suggest";
import { ChapterOne } from "./chapter-one";
import { CHAPTER_ONE_ANCHOR, chapterAnchor, chapterNumber, chapterOneTitle } from "@/lib/chapters";
import { normalizeStats, type SceneSession, type SessionRating } from "@/lib/scene-session";
import { SceneRecap } from "./scene-recap";
import { SceneChain } from "./scene-chain";
import { SceneMarkFlag } from "./scene-mark-flag";
import { getWorldMembers } from "@/lib/world-members";
import { getActiveWorld, getUserWorlds } from "@/lib/worlds";
import { WorldSwitchRedirect } from "@/components/world-switch-redirect";

const ENTRY_WINDOW = 80;

export async function generateMetadata({ params }: PageProps<"/story/[id]">) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("story_posts").select("title").eq("id", id).maybeSingle<{ title: string | null }>();
  return { title: data?.title || "Szene" };
}

export default async function StoryPostDetailPage({
  params,
  searchParams,
}: PageProps<"/story/[id]">) {
  const { id } = await params;
  const { as: asCharacterId, ziel, zusammenfassung, chat: chatParam, sitzung, strang } = await searchParams;
  // Aus einer Benachrichtigung ("… wartet auf dich"): direkt zum letzten Beitrag springen.
  const jumpToLast = ziel === "ende" || typeof asCharacterId === "string";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: storyPost } = await supabase
    .from("story_posts")
    .select("*, characters!story_posts_character_id_fkey(*), story_arcs!arc_id(name)")
    .eq("id", id)
    .maybeSingle<StoryPost>();

  if (!storyPost) notFound();

  // Szene aus einer anderen Welt (z. B. über eine Benachrichtigung): erst in diese Welt wechseln, damit Seitenleiste und Charakter passen.
  const [userWorlds, currentWorld] = await Promise.all([getUserWorlds(user.id), getActiveWorld(user.id)]);
  if (currentWorld?.id !== storyPost.world_id && userWorlds.some((w) => w.id === storyPost.world_id)) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(await searchParams)) {
      for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, v);
    }
    const here = `/story/${id}${query.size > 0 ? `?${query.toString()}` : ""}`;
    return <WorldSwitchRedirect worldId={storyPost.world_id} path={here} />;
  }

  const activeCharacter = await getActiveCharacter(user.id, storyPost.world_id);

  // Aus einer Benachrichtigung ("… wartet auf dich"): zum angesprochenen Charakter wechseln.
  if (typeof asCharacterId === "string" && asCharacterId !== activeCharacter?.id) {
    const { data: wanted } = await supabase
      .from("characters")
      .select("id")
      .eq("id", asCharacterId)
      .eq("owner_id", user.id)
      .maybeSingle();
    if (wanted) {
      return redirectToRoute(`/switch-character?character=${wanted.id}&next=${encodeURIComponent(`/story/${id}?ziel=ende${typeof strang === "string" ? `&strang=${encodeURIComponent(strang)}` : ""}`)}`);
    }
  }

  const NOT_CHAPTER = "kind.is.null,kind.neq.chapter";
  // Alle unabhängigen Abfragen sofort starten (unten werden sie nur noch abgeholt): nacheinander dauerte die Szene mehrere
  // Sekunden, und nach jedem Würfelwurf wird die Seite neu aufgebaut. Promise.resolve stößt auch die Supabase-Abfragen an.
  const worldMembersLoad = getWorldMembers(storyPost.world_id);
  const entriesLoad = Promise.all([
      supabase
        .from("story_entries")
        .select(ENTRIES_SELECT)
        .eq("story_post_id", id)
        .or(NOT_CHAPTER)
        .order("created_at", { ascending: false })
        .limit(ENTRY_WINDOW)
        .returns<StoryEntry[]>(),
      supabase
        .from("story_entries")
        .select(ENTRIES_SELECT)
        .eq("story_post_id", id)
        .eq("kind", "chapter")
        .order("created_at", { ascending: true })
        .returns<StoryEntry[]>(),
      supabase.from("story_entries").select("id", { count: "exact", head: true }).eq("story_post_id", id).or(NOT_CHAPTER),
      supabase
        .from("story_entries")
        .select("id", { count: "exact", head: true })
        .eq("story_post_id", id)
        .or(NOT_CHAPTER)
        .is("roll_label", null),
      supabase.from("story_entries").select("character_id").eq("story_post_id", id).limit(2000),
    ]);
  const masksLoad = Promise.all([
    supabase.from("scene_masks").select("id, label, color").eq("story_post_id", id).order("created_at").returns<SceneMask[]>(),
    getOwnMasks(supabase, id),
  ]);
  const branchLoad = Promise.resolve(supabase.from("scene_branches").select("id, name, color, from_entry_id").eq("story_post_id", id).order("created_at").returns<SceneBranch[]>());
  const attackLoad = Promise.all([
    supabase
      .from("combat_attacks")
      .select("entry_id, attacker_id, target_id, talent, status, created_at")
      .eq("story_post_id", id)
      .order("created_at", { ascending: false })
      .limit(200)
      .returns<{ entry_id: string; attacker_id: string; target_id: string; talent: string; status: CombatAttack["status"]; created_at: string }[]>(),
    supabase.from("story_entries").select("character_id, created_at").eq("story_post_id", id).eq("combat_kind", "retreat").returns<{ character_id: string; created_at: string }[]>(),
  ]);
  const mentionableLoad = getMentionableCharacters(user.id, storyPost.world_id);
  const ownLoad = Promise.all([getOwnCharacters(user.id, storyPost.world_id), getOwnNpcs(user.id, storyPost.world_id)]).then(([own, npcs]) => [...own, ...npcs]);
  const myCharactersLoad = Promise.resolve(supabase
    .from("characters")
    .select("id")
    .eq("owner_id", user.id));
  const wikiLoad = Promise.all([getWikiTerms(storyPost.world_id), getWikiCalendar(storyPost.world_id)]);
  const chainLoad = Promise.all([
    storyPost.previous_story_id
      ? supabase.from("story_posts").select("id, title, recap").eq("id", storyPost.previous_story_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("story_posts").select("id, title").eq("previous_story_id", storyPost.id).maybeSingle(),
    supabase.from("story_posts").select("location").eq("world_id", storyPost.world_id).not("location", "is", null),
  ]);
  const markedLoad = Promise.all([
    supabase.from("wiki_pages").select("id, title, source_entry_id").eq("source_story_id", storyPost.id),
    getWikiTypes(storyPost.world_id),
  ]);
  const chainOptionsLoad = Promise.resolve(supabase
    .from("story_posts")
    .select("id, title, previous_story_id")
    .eq("world_id", storyPost.world_id)
    .neq("id", storyPost.id)
    .order("created_at", { ascending: false })
    .limit(300));
  const accountLoad = Promise.resolve(supabase.from("profiles").select("username, nickname").eq("id", user.id).maybeSingle<{ username: string; nickname: string | null }>());
  const worldLoad = Promise.all([
    supabase.from("worlds").select("created_by, dice_enabled, status_enabled").eq("id", storyPost.world_id).maybeSingle<{ created_by: string; dice_enabled: boolean | null; status_enabled: boolean | null }>(),
    supabase
      .from("story_bookmarks")
      .select("id")
      .eq("user_id", user.id)
      .eq("story_post_id", storyPost.id)
      .maybeSingle(),
  ]);
  const roleLoad = Promise.resolve(supabase.from("world_members").select("role").eq("world_id", storyPost.world_id).eq("user_id", user.id).maybeSingle());
  const noteLoad = Promise.resolve(supabase
    .from("scene_notes")
    .select("body")
    .eq("story_post_id", id)
    .eq("user_id", user.id)
    .maybeSingle<{ body: string }>());
  const trackLoad = Promise.resolve(supabase
    .from("scene_tracks")
    .select("id, url, title, added_by")
    .eq("story_post_id", storyPost.id)
    .order("created_at")
    .returns<{ id: string; url: string; title: string | null; added_by: string }[]>());
  const folderLoad = Promise.resolve(supabase.from("story_folders").select("id, name, parent_id").eq("world_id", storyPost.world_id));
  const datedLoad = loadDatedScenes(storyPost.world_id);
  const linkedLoad = Promise.resolve(supabase
    .from("posts")
    .select("id, content, media_url, media_type, created_at, characters!posts_character_id_fkey(name, username)")
    .eq("story_post_id", id)
    .lte("publish_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(10)
    .returns<
      {
        id: string;
        content: string;
        media_url: string | null;
        media_type: string | null;
        created_at: string;
        characters: { name: string; username: string | null } | null;
      }[]
    >());
  const castLoad = Promise.resolve(supabase
    .from("story_post_cast")
    .select("characters(id, name, avatar_url)")
    .eq("story_post_id", id)
    .returns<{ characters: { id: string; name: string; avatar_url: string | null } | null }[]>());
  const sceneArcLoad = Promise.resolve(supabase
    .from("story_post_arcs")
    .select("arc_id, created_at, story_arcs(name)")
    .eq("story_post_id", id)
    .order("created_at")
    .returns<{ arc_id: string; created_at: string; story_arcs: { name: string } | null }[]>());
  const arcLoad = Promise.resolve(supabase.from("story_arcs").select("id, name").eq("world_id", storyPost.world_id).order("name").returns<{ id: string; name: string }[]>());
  const worldCharactersLoad = getWorldCharacters(user.id, storyPost.world_id);
  const sessionLoad = Promise.resolve(supabase
    .from("scene_sessions")
    .select("id, ended_by, started_at, ended_at, title, stats, redaktion_post_id, scene_session_ratings(user_id, stars, liked, disliked)")
    .eq("story_post_id", id)
    .order("ended_at", { ascending: false })
    .limit(30)
    .returns<
      {
        id: string;
        ended_by: string;
        started_at: string;
        ended_at: string;
        title: string | null;
        stats: unknown;
        redaktion_post_id: string | null;
        scene_session_ratings: { user_id: string; stars: number; liked: string | null; disliked: string | null }[];
      }[]
    >());
  const ratingLoad = Promise.resolve(supabase
    .from("scene_ratings")
    .select("user_id, stars, liked, disliked")
    .eq("story_post_id", id)
    .order("created_at")
    .returns<{ user_id: string; stars: number; liked: string | null; disliked: string | null }[]>());
  const startLoad = Promise.resolve(supabase.from("scene_session_starts").select("entry_id, start_at").eq("story_post_id", id).maybeSingle<{ entry_id: string | null; start_at: string }>());
  const noteCountLoad = noteCountForTarget(supabase, user.id, "scene", storyPost.id);
  const talentsLoad = getWorldTalents(storyPost.world_id);
  const rightsLoad = getWorldRights(storyPost.world_id, user.id);
  const timeStartLoad = wikiLoad.then(([, cal]) => loadSceneTimeStart(storyPost.world_id, cal, storyPost.id));
  const luckLoad = Promise.all([ownLoad, masksLoad]).then(([own, [, masks]]) => loadLuckOffers(supabase, id, own.map((c) => c.id), masks));

  const worldMembers = await worldMembersLoad;
  // Lange Szenen: zuerst nur die neuesten Beiträge (plus alle Kapitel); frühere lädt die Liste auf Wunsch nach.
  const [{ data: recentRows }, { data: chapterRows }, { count: totalCount }, { count: writingTotal }, { data: writerRows }] =
    await entriesLoad;
  // Verborgene Charaktere: alle Profile der Szene und die eigenen (die Zuordnung liefert die Datenbank nur an die Besitzer:in)
  const [{ data: maskRows }, ownMasks] = await masksLoad;
  const { data: branchRows } = await branchLoad;
  // Kampf: Angriffe der Szene und ihr Stand (offene mit der Zahl geschriebener Beiträge seither, für „Treffen lassen“)
  const [{ data: attackRows }, { data: retreatRows }] = await attackLoad;
  const combatAttacks: CombatAttack[] = await Promise.all(
    (attackRows ?? []).map(async (a) => {
      const later =
        a.status === "open"
          ? ((
              await supabase
                .from("story_entries")
                .select("id", { count: "exact", head: true })
                .eq("story_post_id", id)
                .gt("created_at", a.created_at)
                .is("roll_label", null)
                .is("combat_kind", null)
                .or(NOT_CHAPTER)
            ).count ?? 0)
          : 0;
      // Rückzug eines Beteiligten danach: der Kampf um diesen Angriff ist vorbei
      const over = (retreatRows ?? []).some((r) => r.created_at > a.created_at && (r.character_id === a.attacker_id || r.character_id === a.target_id));
      return { entryId: a.entry_id, attackerId: a.attacker_id, targetId: a.target_id, talent: a.talent, status: a.status, createdAt: a.created_at, laterEntries: later, over };
    }),
  );
  const sceneMasks = maskRows ?? [];
  const ownMaskIds = new Set(ownMasks.map((m) => m.id));
  const foreignMasks = sceneMasks.filter((m) => !ownMaskIds.has(m.id));
  const shown = (row: StoryEntry) => withMask(row, ownMaskIds, user.id);
  const recent = (recentRows ?? []).slice().reverse().map(shown);
  const entries = [...recent, ...(chapterRows ?? []).map(shown)].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  // Beiträge, die noch nicht geladen sind (ohne Kapitel), und der Zeitpunkt des ältesten geladenen
  const olderCount = Math.max(0, (totalCount ?? recent.length) - recent.length);
  const olderBefore = olderCount > 0 && recent.length > 0 ? recent[0].created_at : null;

  const mentionableCharacters = await mentionableLoad;
  // In Szenen schreibt man als eigener Charakter oder als eigener NPC (die Auswahl trennt beides)
  const ownCharacters = await ownLoad;

  // Zuletzt benutzte eigene Charaktere (aus den neuesten Nachrichten in allen Szenen), für den Vorschlag beim Bündeln
  const ownIds = ownCharacters.map((c) => c.id);
  const { data: recentEntries } = ownIds.length > 1
    ? await supabase.from("story_entries").select("character_id").in("character_id", ownIds).order("created_at", { ascending: false }).limit(200)
    : { data: [] as { character_id: string }[] };
  const recentIds = recentCharacterIds(recentEntries ?? []);

  const { data: myCharacters } = await myCharactersLoad;
  const myCharacterIds = new Set((myCharacters ?? []).map((c) => c.id));
  // Beiträge, die ich bearbeiten darf: meine Charaktere und meine verborgenen Profile
  const manageIds = new Set([...myCharacterIds, ...ownMasks.map((m) => maskKey(m.id))]);

  const [wikiTerms, calendar] = await wikiLoad;
  const link = (html: string) => autolinkHtml(html, { wiki: wikiTerms, tagHref: "/story" });

  // Kapitel = neue Szene: vorherige und nächste Szene (die Sichtbarkeit regelt die Datenbank), dazu die Orte der Welt für die Auswahl
  const [{ data: prevScene }, { data: nextScene }, { data: locationRows }] = await chainLoad;
  // Nachrichten dieser Szene, aus denen schon ein Ereignis gemacht wurde (Flagge an der Nachricht)
  const [{ data: markedRows }, wikiTypes] = await markedLoad;
  const markedByEntry = new Map((markedRows ?? []).filter((r) => r.source_entry_id).map((r) => [r.source_entry_id as string, { id: r.id as string, title: r.title as string }]));
  const sceneMark = (markedRows ?? []).find((r) => !r.source_entry_id);
  const eventType = wikiTypes.some((t) => t.id === "ereignis") ? "ereignis" : null;

  // Auswahl für „Vorherige Szene“: andere Szenen der Welt, die noch keine Folgeszene haben (außer der jetzigen vorherigen)
  const { data: chainRows } = await chainOptionsLoad;
  const taken = new Set((chainRows ?? []).map((r) => r.previous_story_id).filter(Boolean));
  const chainOptions = (chainRows ?? [])
    .filter((r) => r.id === storyPost.previous_story_id || !taken.has(r.id))
    .map((r) => ({ id: r.id as string, title: r.title as string }));
  const locations = Array.from(new Set((locationRows ?? []).map((r) => r.location as string))).sort();

  // Kontoname für „… schreibt“ im Erzähler-Modus
  const { data: accountProfile } = await accountLoad;
  const accountName = accountProfile?.nickname || accountProfile?.username || "Erzähler:in";
  const [{ data: world }, { data: bookmark }] = await worldLoad;
  const { data: myWorldRole } = await roleLoad;
  // Besitzer:in oder Admin der Welt (Moderation: anpinnen, abschließen, archivieren)
  const isWorldOwner = world?.created_by === user.id || myWorldRole?.role === "admin";
  // Eigene Notiz zu dieser Szene (nur für dich)
  const { data: sceneNote } = await noteLoad;
  const isAuthor = myCharacterIds.has(storyPost.character_id);

  // Musikliste der Szene (jede:r Mitspielende darf Titel hinzufügen; entfernen: wer ihn hinzugefügt hat, die Autor:in, Admins)
  const { data: trackRows } = await trackLoad;
  const memberName = new Map(worldMembers.map((m) => [m.id, m.name]));
  const { data: folderRows } = await folderLoad;
  const sceneFolders = (folderRows ?? []).map((f) => ({ id: f.id as string, name: f.name as string, parentId: f.parent_id as string | null }));
  const tracks: SceneTrack[] = (trackRows ?? []).map((t) => ({
    id: t.id,
    url: t.url,
    title: t.title,
    addedBy: t.added_by === user.id ? "dir" : (memberName.get(t.added_by) ?? "jemandem"),
    canRemove: t.added_by === user.id || isAuthor || isWorldOwner,
  }));

  const chapters = (entries ?? []).filter((e) => e.kind === "chapter" && !e.is_announcement);
  const lastChapter = chapters[chapters.length - 1] ?? null;
  // Anschluss beim Wählen eines Datums: für die Szene, was davor spielte; für Kapitel, was in dieser Szene davor kam
  const datedScenes = await datedLoad;
  const thisScene: DatedScene = {
    id: storyPost.id,
    title: storyPost.title,
    createdAt: storyPost.created_at,
    previousId: null,
    day: datesFromRow(storyPost).start,
    chapters: chapters.map((c) => ({ id: c.id, title: c.chapter_title ?? c.content, day: datesFromRow(c).start })),
  };
  const sceneAnchor = anchorBeforeScene(datedScenes, storyPost.id) ?? latestOfScenes(datedScenes, storyPost.id);
  const newChapterDay = latestAnchor([{ title: thisScene.title, day: thisScene.day }, ...thisScene.chapters]) ?? sceneAnchor;
  const continuations = (entries ?? []).filter((e) => e.kind !== "chapter");
  const writing = continuations.filter((e) => !e.roll_label);
  const lastWriter = (entries ?? []).length ? entries![entries!.length - 1].characters : storyPost.characters;
  const participantIds = Array.from(
    new Set(realCharacterIds([storyPost.character_id, ...(writerRows ?? []).map((e) => e.character_id as string | null), ...(entries ?? []).map((e) => e.character_id)])),
  );
  const turnMask = sceneMasks.find((m) => m.id === storyPost.turn_mask_id);
  const turnCharacter = turnMask
    ? maskCharacter(turnMask)
    : storyPost.turn_character_id
      ? mentionableCharacters.find((c) => c.id === storyPost.turn_character_id) ?? null
      : null;
  const turnIsMine = !!turnCharacter && (turnMask ? ownMaskIds.has(turnMask.id) : myCharacterIds.has(turnCharacter.id));
  // „Zuletzt geschah“: gebündelte Nachrichten erscheinen je Figur einzeln statt als ein langer Text der ersten Figur
  const recapItems = writing.flatMap((e) =>
    segmentsToPlain(e.content, e.kind === "narrator" ? "Erzähler:in" : (e.characters?.name ?? "?")).map((part, i) => ({
      id: `${e.id}:${i}`,
      name: part.name,
      text: part.text,
      at: e.created_at,
    })),
  );

  // Ingame-Beiträge, die mit dieser Story-Szene verknüpft sind ("Aus der Story").
  const { data: linkedPosts } = await linkedLoad;

  // „Mit dabei“: beim Anlegen der Szene eingetragene Charaktere
  const { data: castRows } = await castLoad;
  const cast = (castRows ?? []).map((r) => r.characters).filter((c): c is { id: string; name: string; avatar_url: string | null } => !!c);

  // Handlungsstränge dieser Szene (mehrere möglich; der erste steht auch in story_posts.arc_id)
  const { data: sceneArcRows } = await sceneArcLoad;
  const sceneArcs = (sceneArcRows ?? [])
    .filter((r) => r.story_arcs?.name)
    .map((r) => ({ id: r.arc_id, name: r.story_arcs!.name }))
    .sort((a, b) => (a.id === storyPost.arc_id ? -1 : b.id === storyPost.arc_id ? 1 : 0));

  // Handlungsstränge der Welt (nur für die, die den Strang ändern dürfen)
  const { data: arcRows } = isAuthor || isWorldOwner
    ? await arcLoad
    : { data: [] as { id: string; name: string }[] };
  const arcOptions = arcRows ?? [];

  // Auswahl für „Mit dabei“ (nur die Autor:in kann sie ändern): alle Charaktere der Welt (Verstorbene nur, wenn sie schon dabei sind); die Autor-Figur nur im Erzähler-Modus (sonst ist sie ohnehin dabei)
  const castOptions = isAuthor
    ? (await worldCharactersLoad).filter((c) => (c.id !== storyPost.character_id || !!storyPost.narrator) && (!c.died_at || cast.some((x) => x.id === c.id))).map((c) => ({ id: c.id, name: c.name, avatar_url: c.avatar_url }))
    : [];

  // Charaktere für den Filter: erst die eigenen, dann alle übrigen, die in der Szene schreiben oder erwähnt werden.
  const involvedIds = new Set<string>([storyPost.character_id, ...participantIds, ...cast.map((c) => c.id)]);
  for (const e of entries ?? []) {
    if (e.kind !== "chapter") for (const id of parseMentionedCharacterIdsFromHtml(e.content)) involvedIds.add(id);
  }
  const writtenIds = new Set(participantIds);
  // Empfänger:innen für „Hinweis senden“: Charaktere anderer, die in der Szene schreiben oder „mit dabei“ sind
  const castIdSet = new Set(cast.map((c) => c.id));
  const noticeTargets = [
    ...mentionableCharacters
      .filter((c) => !myCharacterIds.has(c.id) && (c.id === storyPost.character_id || writtenIds.has(c.id) || castIdSet.has(c.id)))
      .map((c) => ({ id: c.id, name: c.name })),
    ...foreignMasks.map((m) => ({ id: maskKey(m.id), name: m.label })),
  ];
  // Beendete Sessions mit Bewertungen; fehlen die Tabellen noch (Migration nicht eingespielt), bleibt der Bereich einfach weg
  const { data: sessionRows, error: sessionsError } = await sessionLoad;
  // Kontonamen der Bewertenden laden (Spitzname > Benutzername)
  const raterIds = [...new Set((sessionRows ?? []).flatMap((s) => s.scene_session_ratings.map((r) => r.user_id)))];
  const profileMap = new Map<string, string>();
  if (!sessionsError && raterIds.length > 0) {
    const { data: profileRows } = await supabase.from("profiles").select("id, username, nickname").in("id", raterIds);
    for (const p of profileRows ?? []) profileMap.set(p.id as string, (p.nickname as string | null) || (p.username as string));
  }
  const sceneSessions: SceneSession[] = sessionsError
    ? []
    : (sessionRows ?? []).map((s) => ({
        id: s.id,
        endedBy: s.ended_by,
        startedAt: s.started_at,
        endedAt: s.ended_at,
        stats: normalizeStats(s.stats),
        title: s.title,
        ratings: s.scene_session_ratings.map((r) => ({ userId: r.user_id, accountName: profileMap.get(r.user_id) ?? null, stars: r.stars, liked: r.liked, disliked: r.disliked })),
        redaktionPostId: s.redaktion_post_id,
      }));
  // Bewertung der ganzen Szene (nur bei abgeschlossener Szene sichtbar); fehlt die Tabelle noch, bleibt der Bereich weg
  const { data: sceneRatingRows, error: sceneRatingsError } = await ratingLoad;
  const sceneRatingNames = new Map<string, string>();
  if (!sceneRatingsError && (sceneRatingRows ?? []).length > 0) {
    const { data: ratingProfiles } = await supabase.from("profiles").select("id, username, nickname").in("id", sceneRatingRows!.map((r) => r.user_id));
    for (const p of ratingProfiles ?? []) sceneRatingNames.set(p.id as string, (p.nickname as string | null) || (p.username as string));
  }
  const sceneRatings: SessionRating[] = (sceneRatingRows ?? []).map((r) => ({ userId: r.user_id, accountName: sceneRatingNames.get(r.user_id) ?? null, stars: r.stars, liked: r.liked, disliked: r.disliked }));
  // Wurde die Bewertung schon in der Redaktion gepostet? Fehlt die Tabelle noch (Migration), gibt es den Knopf nicht
  const { data: ratingPost, error: ratingPostError } = storyPost.locked
    ? await supabase.from("scene_rating_posts").select("redaktion_post_id").eq("story_post_id", id).maybeSingle<{ redaktion_post_id: string }>()
    : { data: null, error: null };
  const isParticipant = ownMasks.length > 0 || [storyPost.character_id, ...participantIds, ...cast.map((c) => c.id)].some((cid) => myCharacterIds.has(cid));
  // Von Hand gewählter Anfang der nächsten Session; gilt nur, solange er nach dem Ende der letzten Session liegt
  const lastSessionEnd = sceneSessions[0]?.endedAt ?? null;
  const { data: startRow } = sessionsError
    ? { data: null }
    : await startLoad;
  const pendingStart = startRow && (!lastSessionEnd || startRow.start_at > lastSessionEnd) ? { entryId: startRow.entry_id, at: startRow.start_at } : null;
  const filterCharacters = [
    ...mentionableCharacters
      .filter((c) => myCharacterIds.has(c.id) || involvedIds.has(c.id))
      .map((c) => ({ id: c.id, name: c.name, own: myCharacterIds.has(c.id), wrote: writtenIds.has(c.id) })),
    ...sceneMasks.map((m) => ({ id: maskKey(m.id), name: m.label, own: ownMaskIds.has(m.id), wrote: true, color: m.color })),
  ].sort((a, b) => Number(b.own) - Number(a.own));

  // Spieltisch (Charaktere und Würfel neben der Geschichte): nur, wo man mitschreiben kann
  const hasTable = !storyPost.locked && ownCharacters.length > 0;
  const stripChapters =
    chapters.length > 0
      ? [
          { anchor: CHAPTER_ONE_ANCHOR, n: 1, title: chapterOneTitle({ title: storyPost.chapter_one_title ?? null, label: null }), label: storyPost.chapter_one_label?.trim() || null },
          ...chapters.map((c, i) => ({ anchor: chapterAnchor(c.id), n: chapterNumber(i), title: c.chapter_title ?? c.content, label: c.chapter_label?.trim() || null })),
        ]
      : [];
  const conditions = storyPost.locked ? null : (
    <SceneConditions
      characterIds={[...participantIds, ...cast.map((c) => c.id)]}
      ownIds={ownCharacters.map((c) => c.id)}
      activeId={activeCharacter?.id ?? null}
      diceEnabled={world?.dice_enabled !== false}
      statusEnabled={world?.status_enabled !== false}
      sceneLocation={storyPost.location}
      storyPostId={storyPost.id}
      combat={hasCombat(await talentsLoad)}
    />
  );

  return (
    <SceneMaskProvider storyPostId={storyPost.id} masks={sceneMasks} own={ownMasks}>
    <SceneBranchProvider storyPostId={storyPost.id} branches={branchRows ?? []} mainName={storyPost.main_branch_name ?? null} canCreate={!storyPost.locked && myCharacterIds.size > 0} canManage={isAuthor}>
    <SceneTable enabled={hasTable} head={<SceneMargin chapters={stripChapters} sceneTitle={storyPost.title} />} cast={conditions}>
    <div className="relative isolate">
    {storyPost.ambience_image_url && (
      <div
        aria-hidden
        className="pointer-events-none sticky top-0 -z-10 -mb-[100dvh] h-dvh bg-cover bg-center opacity-25"
        style={{ backgroundImage: `url("${storyPost.ambience_image_url}")` }}
      />
    )}
    <div className="mx-auto max-w-2xl xl:max-w-3xl px-4 py-10">
      <SceneWidgetSlot storyPostId={storyPost.id} worldId={storyPost.world_id} calendar={calendar} isAdmin={isWorldOwner} chapters={thisScene.chapters} />
      <article className="group/scene mb-8 rounded-lg border border-line bg-surface p-6">
        <StoryPostControls
          storyPostId={storyPost.id}
          isPrivate={storyPost.is_private}
          spoiler={!!storyPost.is_spoiler}
          pinned={storyPost.pinned}
          locked={storyPost.locked}
          archived={storyPost.archived}
          isWorldOwner={isWorldOwner}
          isAuthor={isAuthor}
          initialBookmarked={!!bookmark}
        />
        <div className="mb-4 flex items-center gap-3">
          {storyPost.narrator ? (
            <NarratorAvatar size={40} />
          ) : (
            <Link href={`/characters/${storyPost.character_id}/chabo`} aria-label={`ChaBo von ${storyPost.characters?.name ?? "Charakter"}`}>
              <CharacterAvatar
                name={storyPost.characters?.name ?? "?"}
                avatarUrl={storyPost.characters?.avatar_url}
              />
            </Link>
          )}
          <div>
            {storyPost.narrator ? (
              <p className="font-medium text-fg">Erzähler:in</p>
            ) : (
              <Link href={`/characters/${storyPost.character_id}/chabo`} className="font-medium text-fg transition hover:text-accent">
                {storyPost.characters?.name}
              </Link>
            )}
            <p className="text-xs text-muted">{formatDateTime(storyPost.created_at)}</p>
          </div>
          {(myCharacterIds.size > 0 || isWorldOwner) && (
            <SceneMarkFlag
              storyId={storyPost.id}
              excerpt={stripHtml(storyPost.content).slice(0, 280)}
              calendar={calendar}
              eventType={eventType}
              defaultDate={datesFromRow(storyPost).start}
              marked={sceneMark ? { id: sceneMark.id as string, title: sceneMark.title as string } : null}
            />
          )}
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 [&>*]:!mb-0" data-tour="scene-meta">
        <SceneChain
          storyPostId={storyPost.id}
          previous={prevScene ? { id: prevScene.id, title: prevScene.title } : null}
          next={nextScene ? { id: nextScene.id, title: nextScene.title } : null}
          options={chainOptions}
          canEdit={isAuthor || isWorldOwner}
        />
        <SceneArc
          storyPostId={storyPost.id}
          sceneArcs={sceneArcs}
          arcs={arcOptions}
          canEdit={myCharacterIds.size > 0 || isWorldOwner}
        />
        <SceneCast
          storyPostId={storyPost.id}
          cast={cast}
          options={castOptions}
          canEdit={isAuthor && !storyPost.locked}
        />
        </div>
        <StoryPostBody
          storyPostId={storyPost.id}
          title={storyPost.title}
          rawContent={storyPost.content}
          displayHtml={link(sanitizePostHtml(storyPost.content))}
          narrator={!!storyPost.narrator}
          spoiler={!!storyPost.is_spoiler}
          canEdit={myCharacterIds.has(storyPost.character_id) || isWorldOwner}
          metaSlot={
            <>
              <SceneMeta
                storyPostId={storyPost.id}
                worldId={storyPost.world_id}
                folderId={(storyPost as { folder_id?: string | null }).folder_id ?? null}
                folders={sceneFolders}
                location={storyPost.location}
                locationWikiId={findLocationPageId(wikiTerms, storyPost.location)}
                inWorldTime={storyPost.in_world_time}
                dates={datesFromRow(storyPost)}
                calendar={calendar}
                shortSummary={storyPost.short_summary ?? null}
                ambienceImage={storyPost.ambience_image_url ?? null}
                tracks={tracks}
                canAddTracks={myCharacterIds.size > 0 || isWorldOwner}
                selfId={user.id}
                selfName={memberName.get(user.id) ?? "Jemand"}
                sharePublicly={!storyPost.is_private}
                canEdit={myCharacterIds.size > 0 || isWorldOwner}
                anchor={sceneAnchor}
              />
            </>
          }
        />
      </article>

      {!storyPost.locked && <TurnTitle isMine={turnIsMine} title={storyPost.title} />}
      {turnCharacter && !storyPost.locked && (
        <TurnBanner
          storyPostId={storyPost.id}
          turnName={turnCharacter.name}
          waitingName={lastWriter && lastWriter.id !== turnCharacter.id ? lastWriter.name : null}
          isMine={turnIsMine}
        />
      )}
      {!storyPost.locked && myCharacterIds.size > 0 && (
        <SceneNotice storyPostId={storyPost.id} targets={noticeTargets} />
      )}
      {!sessionsError && (isParticipant || sceneSessions.length > 0) && (
        <SceneSessions
          storyPostId={storyPost.id}
          sessions={sceneSessions}
          selfId={user.id}
          canParticipate={isParticipant}
          openSessionId={typeof sitzung === "string" ? sitzung : null}
          privateScene={storyPost.is_private}
          pendingStart={pendingStart}
        />
      )}

      <SceneNote storyPostId={storyPost.id} initial={sceneNote?.body ?? ""} notesButton={<TargetNotesButton kind="scene" targetId={storyPost.id} targetLabel={storyPost.title} count={await noteCountLoad} />} />

      <SceneSummary
        storyPostId={storyPost.id}
        recap={storyPost.recap ?? null}
        displayHtml={storyPost.recap ? link(sanitizePostHtml(recapToHtml(storyPost.recap))) : ""}
        recapAt={storyPost.recap_at ?? null}
        locked={storyPost.locked}
        mentionCharacters={mentionableCharacters}
        defaultOpen={zusammenfassung === "1"}
      />

      <SceneRecap
        storyPostId={storyPost.id}
        chapterTitle={lastChapter ? (lastChapter.chapter_title ?? null) : (prevScene?.recap ? prevScene.title : null)}
        chapterSummary={lastChapter ? (lastChapter.chapter_summary ?? null) : prevScene?.recap ? stripHtml(prevScene.recap).slice(0, 1500) : null}
        items={recapItems}
        aiSummary={storyPost.ai_summary ?? null}
        aiSummaryCount={storyPost.ai_summary_count ?? null}
        entryCount={writingTotal ?? writing.length}
        aiProvider={
          storyPost.is_private ? null : process.env.GROQ_API_KEY ? "Groq" : process.env.GEMINI_API_KEY ? "Google Gemini" : null
        }
      />

      {chapters.length > 0 && (
        <ChapterStrip chapters={stripChapters} className={hasTable ? "lg:[[data-tisch=offen]_&]:hidden" : ""} />
      )}

      <ClipSelectionProvider
        storyPostId={storyPost.id}
        sceneTitle={storyPost.title}
        ownCharacters={ownCharacters.map((c) => ({ id: c.id, name: c.name }))}
        activeCharacterId={activeCharacter?.id ?? null}
        canQuote={!storyPost.locked}
        wikiWorldId={storyPost.is_private ? null : storyPost.world_id}
      >
      <ScrollToLast enabled={jumpToLast} />
      <ScrollToEntry />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-serif text-xl text-fg">
          Fortsetzungen {(totalCount ?? continuations.length) ? `(${totalCount ?? continuations.length})` : ""}
        </h2>
        <div className="flex items-center gap-1">
          {(totalCount ?? 0) >= 6 && <SceneSearch storyPostId={storyPost.id} />}
        </div>
      </div>
      {/* Schwebende Sprungknöpfe untereinander: Pfeil nach oben, Kapitel (nur Symbol), ganz unten Pfeil nach unten (zur letzten Nachricht) */}
      <div className="pointer-events-none fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-4 z-20 flex flex-col items-end gap-2 lg:bottom-6">
        {/* Pfeil nach oben ganz oben, damit er in der Szene nichts verdeckt */}
        {(entries?.length ?? 0) > 5 && <JumpToStartFloating />}
        {(entries?.length ?? 0) > 1 && <JumpToLast variant="floating" />}
      </div>

      {chapters.length > 0 && (
        <ChapterOne storyPostId={storyPost.id} title={storyPost.chapter_one_title ?? null} label={storyPost.chapter_one_label ?? null} calendar={calendar} canEdit={isParticipant} />
      )}

      <CombatProvider attacks={combatAttacks} mine={[...myCharacterIds]}>
      <EntryList
        chapterTools={isParticipant ? { canInsert: true, calendar, anchor: newChapterDay } : null}
        items={(() => {
          let chapterCounter = 0;
          return (entries ?? []).map((entry) => ({
            id: entry.id,
            kind: entry.is_announcement ? "announcement" : (entry.kind ?? "entry"),
            createdAt: entry.created_at,
            authorId: entry.character_id,
            branchId: entry.branch_id ?? null,
            mentionedIds: entry.kind === "chapter" ? [] : parseMentionedCharacterIdsFromHtml(entry.content),
            node: (
              <StoryEntryItem
                entry={entry}
                storyPostId={storyPost.id}
                canManage={manageIds.has(entry.character_id)}
                mentionCharacters={mentionableCharacters}
                chapterNumber={entry.kind === "chapter" && !entry.is_announcement ? chapterNumber(chapterCounter++) : undefined}
                displayHtml={entry.kind === "chapter" || entry.roll_label ? undefined : link(entry.content)}
                calendar={calendar}
                canEditChapter={entry.kind === "chapter" && (manageIds.has(entry.character_id) || isAuthor || isWorldOwner)}
                dayAnchor={entry.kind === "chapter" ? (anchorBeforeChapter([thisScene], thisScene.id, entry.id) ?? sceneAnchor) : newChapterDay}
                canMark={entry.kind !== "chapter" && (myCharacterIds.size > 0 || isWorldOwner)}
                markedEvent={markedByEntry.get(entry.id) ?? null}
                eventType={eventType}
                sceneDate={datesFromRow(storyPost).start}
                ownCharacters={ownCharacters}
                recentCharacterIds={recentIds}
                canSetSessionStart={!sessionsError && isParticipant && entry.kind !== "chapter" && (!lastSessionEnd || entry.created_at > lastSessionEnd)}
                isSessionStart={!!pendingStart && pendingStart.entryId === entry.id}
                canInsertChapter={isParticipant && entry.kind !== "chapter"}
              />
            ),
          }));
        })()}
        characters={filterCharacters}
        storyPostId={storyPost.id}
        olderCount={olderCount}
        olderBefore={olderBefore}
        sessionStart={sessionsError ? null : { canSet: isParticipant, lastEnd: lastSessionEnd, pendingEntryId: pendingStart?.entryId ?? null }}
        myCharacterIds={Array.from(manageIds)}
        mentionCharacters={mentionableCharacters}
        ownCharacters={ownCharacters}
        recentCharacterIds={recentIds}
      />
      </CombatProvider>

      {linkedPosts && linkedPosts.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 font-serif text-xl text-fg">Im Ingame-Feed dazu</h2>
          <ul className="flex flex-col gap-2">
            {linkedPosts.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/posts/${p.id}`}
                  className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 transition hover:bg-surface-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-fg">
                      {p.characters?.username ?? p.characters?.name}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {stripHtml(p.content) || (p.media_type === "video" ? "Video" : "Foto")}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-muted">{timeAgoShort(p.created_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {storyPost.locked && !sceneRatingsError && (
        <SceneRating
          storyPostId={storyPost.id}
          ratings={sceneRatings}
          selfId={user.id}
          canRate={isParticipant}
          privateScene={storyPost.is_private}
          redaktionPostId={ratingPostError ? undefined : (ratingPost?.redaktion_post_id ?? null)}
        />
      )}

      {storyPost.locked ? (
        <p className="text-sm text-muted">
          Diese Szene ist abgeschlossen – keine neuen Fortsetzungen möglich.
          {nextScene && (
            <>
              {" "}
              <Link href={`/story/${nextScene.id}`} className="text-accent hover:underline">
                Weiter mit „{nextScene.title}“
              </Link>
            </>
          )}
        </p>
      ) : (
        <div data-tour="story-composer">
          {!hasTable && conditions}
          <StoryComposer
            storyPostId={storyPost.id}
            worldId={storyPost.world_id}
            ownCharacters={ownCharacters}
            recentCharacterIds={recentIds}
            activeCharacterId={activeCharacter?.id ?? null}
            characters={mentionableCharacters}
            participantIds={participantIds}
            calendar={calendar}
            locations={locations}
            sceneLocation={storyPost.location}
            timeStart={await timeStartLoad}
            userId={user.id}
            accountName={accountName}
            worldMembers={worldMembers}
            startInChat={chatParam === "1"}
            diceEnabled={world?.dice_enabled !== false}
            luckOffers={world?.dice_enabled !== false ? await luckLoad : {}}
          />
        </div>
      )}
        <SelectionToWiki sceneId={storyPost.id} canCreatePage={(await rightsLoad).wikiCreate} />
      </ClipSelectionProvider>
    </div>
    </div>
    </SceneTable>
    </SceneBranchProvider>
    </SceneMaskProvider>
  );
}
