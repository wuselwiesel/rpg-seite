import { DEFAULT_AVATAR_URL } from "@/lib/default-avatar";
import { getWorldDiceEnabled } from "@/lib/world-dice";
import { chaboLabel } from "@/lib/chabo-label";
import { getWorldTalents } from "@/lib/world-talents";
import { getWorldNatures } from "@/lib/world-natures";
import { getWorldSpells } from "@/lib/world-spells";
import { PresenceControl, PresenceDot } from "@/components/character-presence";
import { BadgeRow } from "@/components/badge-row";
import { CharacterTimeline } from "@/components/character-timeline";
import { getCharacterBadges, syncCharacterBadges, visibleBadges } from "@/lib/badges-server";
import { EmojiText } from "@/components/custom-emoji-provider";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronDown, Grid3x3, History, IdCard, Images, MessageCircle, NotebookPen, Pencil, Pin, Rows3 } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getBloodMasters, getBoundCharacters } from "@/lib/bound-characters";
import { getActiveWorld } from "@/lib/worlds";
import { getActiveCharacter, getOwnCharacters } from "@/lib/active-character";
import { ProfileNotes } from "./profile-notes";
import { ProfileTabs } from "./profile-tabs";
import { POST_SELECT, toFeedPost } from "@/lib/feed";
import { SocialPostCard } from "@/components/social-post-card";
import { FollowButton } from "@/components/follow-button";
import { RestoreCharacterButton } from "./restore-character-button";
import { ProfileThemeWrapper } from "@/components/profile-theme-wrapper";
import { ZoomableImage } from "@/components/zoomable-image";
import { firstImageSrc, stripHtml } from "@/lib/strip-html";
import { CharacterSheetEmbed } from "@/components/character-sheet-embed";
import { Chabo } from "@/components/chabo/chabo";
import { getCharacterSheet } from "@/lib/character-sheet-data";
import { getMentionableCharacters } from "@/lib/active-character";
import { fetchRandomLists } from "@/lib/random-lists";
import { storyBackground } from "@/lib/stories";
import { PostMedia } from "@/components/post-media";
import { StoryLauncher, type StoryGroup } from "@/components/story-viewer";
import { BookOpen, Plus } from "lucide-react";
import { getWikiPagesAboutCharacter } from "@/lib/wiki-characters";
import { getCharacterAccess } from "@/lib/npc-data";
import { NpcBadge } from "@/components/npc-badge";
import { DeathRecord } from "@/components/death-record";
import { parseDeathInfo, pastDeathSummary } from "@/lib/character-death";
import { FaceclaimButton } from "@/components/faceclaim-button";
import { getFaceclaim } from "@/lib/faceclaim-data";
import { TargetNotesButton } from "@/components/target-notes-button";
import { connectionsForCharacter, noteCountForTarget, notesForTarget } from "@/lib/notes-data";
import { CharacterConnections } from "@/components/character-connections";
import { ReviewChip } from "@/components/review-chip";
import { AvailabilityBadge, AvailabilityControl } from "@/components/character-availability";
import { WikiTypeIcon } from "@/components/wiki-type-icon";
import { WikiTypesProvider } from "@/components/wiki-types-context";
import { getWikiTypes } from "@/lib/wiki-data";
import { getWorldChoiceLists } from "@/lib/choice-lists-data";
import { choiceEntries } from "@/lib/choice-lists";
import type { Character, Highlight, Post, Story } from "@/lib/types";

export async function generateMetadata({ params }: PageProps<"/characters/[id]">) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("characters").select("name").eq("id", id).maybeSingle<{ name: string }>();
  return { title: data?.name ?? "Charakter" };
}

export default async function CharacterProfilePage({
  params,
  searchParams,
}: PageProps<"/characters/[id]">) {
  const { id } = await params;
  const { tab: tabParam, ansicht } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: character } = await supabase
    .from("characters")
    .select("*, worlds(name, quote_enabled, status_enabled, review_characters)")
    .eq("id", id)
    .maybeSingle<Character>();

  if (!character) notFound();

  const isOwnerView = character.owner_id === user.id;
  // Bearbeiten (Profil, ChaBo, Geheimes): Besitzer:in, bei NPCs auch die Welt-Besitzerin
  const access = await getCharacterAccess(character, user.id);
  const canEdit = access.canEdit;
  const reviewStatus = (character as { review_status?: "pending" | "approved" | "rejected" }).review_status ?? "approved";
  const isWorldAdmin = access.worldAdminIds.includes(user.id);
  const mayReview = character.is_npc !== true && (isOwnerView || isWorldAdmin);
  // Ist „Neue Charaktere prüfen“ in der Welt aus, gibt es keine Marke („Genehmigt“ usw.) und keinen Zugang zur Prüfseite;
  // nur was noch offen ist (zur Prüfung, abgelehnt, offene Änderungsvorschläge) bleibt sichtbar, bis es erledigt ist.
  const reviewOn = (character.worlds as { review_characters?: boolean } | null | undefined)?.review_characters === true;
  const isNpcProfile = character.is_npc === true;
  // Frei: normaler Charakter, aber noch ohne Spieler:in; folgen und anschreiben ist dann sinnlos
  const isVacantProfile = character.vacant === true;
  const gone = Boolean(character.deleted_at);
  // Verstorben: grau, Lebensdaten unter dem Namen, nicht anschreibbar; nach dem Wiederbeleben bleibt eine Zeile als Vergangenheit
  const dead = Boolean(character.died_at);
  const deathInfo = parseDeathInfo(character.death_info);
  const pastDeath = dead ? null : pastDeathSummary(deathInfo);
  const tab = tabParam === "chabo" ? "chabo" : tabParam === "notizen" && isOwnerView ? "notizen" : "posts";
  const listView = ansicht === "liste";
  const nowIso = new Date().toISOString();

  let postsQuery = supabase
    .from("posts")
    .select(POST_SELECT)
    .eq("character_id", id)
    .lte("publish_at", nowIso)
    .order("pinned", { ascending: false })
    .order("created_at", { ascending: false });
  if (listView) postsQuery = postsQuery.limit(30);

  // Alles, was nicht voneinander abhängt, gleichzeitig laden: nacheinander dauerte ein Reiterwechsel mehrere Sekunden
  const activeWorldLoad = getActiveWorld(user.id);
  const activeCharacterLoad = activeWorldLoad.then((w) => (w ? getActiveCharacter(user.id, w.id) : null));
  const wikiAboutLoad = getWikiPagesAboutCharacter(character).catch(() => []);
  const [
    sheet,
    { data: posts },
    { count: publishedCount },
    activeWorld,
    activeCharacter,
    myCharacters,
    allBadges,
    wikiAbout,
    wikiTypes,
    choiceList,
    { data: activeStories },
    { data: highlightRows },
    { count: followerCount },
    { count: followingCount },
    { data: followRow },
    openProposals,
    diceEnabled,
    faceclaim,
    noteCount,
    connections,
  ] = await Promise.all([
    getCharacterSheet(id, canEdit),
    tab === "posts" ? postsQuery.returns<Post[]>() : Promise.resolve({ data: null }),
    supabase.from("posts").select("*", { count: "exact", head: true }).eq("character_id", id).lte("publish_at", nowIso),
    activeWorldLoad,
    activeCharacterLoad,
    activeWorldLoad.then(async (w) => (w ? (await getOwnCharacters(user.id, w.id)).map((c) => ({ id: c.id, name: c.name, avatar_url: c.avatar_url })) : [])),
    (isOwnerView ? syncCharacterBadges(character.id) : Promise.resolve()).then(() => getCharacterBadges(character.id)),
    wikiAboutLoad,
    wikiAboutLoad.then((pages) => (pages.length > 0 ? getWikiTypes(character.world_id).catch(() => []) : [])),
    getWorldChoiceLists(character.world_id)
      .catch(() => [])
      .then((lists) => choiceEntries(character.choices, lists)),
    supabase.from("stories").select("*").eq("character_id", id).gt("expires_at", nowIso).order("created_at", { ascending: true }).returns<Story[]>(),
    supabase.from("highlights").select("*, highlight_stories(position, stories(*))").eq("character_id", id).order("created_at", { ascending: true }).returns<Highlight[]>(),
    // Follow-Tabelle kann fehlen, solange die Migration nicht eingespielt ist: Fehler = 0 / nicht gefolgt.
    supabase.from("character_follows").select("*", { count: "exact", head: true }).eq("followed_id", id),
    supabase.from("character_follows").select("*", { count: "exact", head: true }).eq("follower_id", id),
    activeCharacterLoad.then(async (me) => (me ? await supabase.from("character_follows").select("followed_id").eq("follower_id", me.id).eq("followed_id", id).maybeSingle() : { data: null })),
    mayReview
      ? supabase.from("character_change_proposals").select("id", { count: "exact", head: true }).eq("character_id", id).eq("status", "open").then((r) => r.count ?? 0)
      : Promise.resolve(0),
    getWorldDiceEnabled(character.world_id),
    canEdit && !gone ? getFaceclaim(supabase, character.id, user.id) : Promise.resolve(null),
    gone ? Promise.resolve(0) : noteCountForTarget(supabase, user.id, "character", character.id),
    gone ? Promise.resolve([]) : connectionsForCharacter(supabase, user.id, character.id),
  ]);
  const showReview = mayReview && (reviewOn || reviewStatus !== "approved" || openProposals > 0);
  const badges = isOwnerView ? allBadges : visibleBadges(allBadges);
  // Nur für den offenen Reiter
  const chabo =
    tab === "chabo"
      ? await Promise.all([
          getWorldTalents(character.world_id),
          getWorldNatures(character.world_id),
          getWorldSpells(character.world_id),
          getBoundCharacters(supabase, id),
          getBloodMasters(supabase, character.world_id),
          getMentionableCharacters(user.id, character.world_id),
          canEdit ? fetchRandomLists(supabase, character.world_id) : Promise.resolve(undefined),
        ]).then(([talents, natures, spells, bound, bloodMasters, mentions, randomLists]) => ({ talents, natures, spells, bound, bloodMasters, mentions, randomLists }))
      : null;
  const notes = tab === "notizen" ? await notesForTarget(supabase, user.id, "character", character.id) : null;

  const isOwn = character.owner_id === user.id;
  const isActiveProfile = activeCharacter?.id === character.id;
  const canMessage = !isActiveProfile && !dead && activeWorld?.id === character.world_id;

  const baseGroup = {
    characterId: character.id,
    characterName: character.name,
    avatarUrl: character.avatar_url,
    canManage: isOwn,
  };
  const storyGroups: StoryGroup[] = activeStories?.length
    ? [{ ...baseGroup, key: "active", stories: activeStories }]
    : [];
  const highlightGroups: StoryGroup[] = (highlightRows ?? [])
    .map((h) => ({
      ...baseGroup,
      key: h.id,
      highlightId: h.id,
      label: h.title,
      stories: (h.highlight_stories ?? [])
        .sort((a, b) => a.position - b.position)
        .map((hs) => hs.stories)
        .filter((s): s is Story => Boolean(s)),
    }))
    .filter((g) => g.stories.length > 0);

  const profileHref = (tabId: string, list: boolean) => {
    const q = new URLSearchParams();
    if (tabId !== "posts") q.set("tab", tabId);
    if (list) q.set("ansicht", "liste");
    const qs = q.toString();
    return `/characters/${id}${qs ? `?${qs}` : ""}`;
  };

  const buttonBase = "flex flex-1 whitespace-nowrap items-center justify-center gap-2 rounded-lg px-4 py-1.5 text-sm font-semibold transition";

  return (
    <ProfileThemeWrapper
      theme={{ font: character.theme_font, accent: character.theme_accent, bg: character.theme_bg }}
    >
      <div className="mx-auto max-w-[935px] xl:max-w-[1040px] sm:px-4 sm:pt-6">
        <div className="relative h-32 overflow-hidden bg-gradient-to-br from-accent/40 to-accent-strong/40 sm:h-52 sm:rounded-2xl">
          {character.banner_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img loading="lazy" decoding="async" src={character.banner_url} alt="" className="h-full w-full object-cover" />
          )}
        </div>

        <div className="px-4 sm:px-6">
        <header>
          <div className="-mt-12 flex items-end gap-4 sm:-mt-16">
            <div className="shrink-0">
              {(() => {
                const avatar = (
                  <div className="h-[88px] w-[88px] overflow-hidden rounded-full bg-surface-2 sm:h-[128px] sm:w-[128px]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img loading="lazy" decoding="async" src={character.avatar_url || DEFAULT_AVATAR_URL} alt={character.name} className={`h-full w-full object-cover ${dead ? "grayscale" : ""}`} />
                  </div>
                );
                return (
                  <div className="relative">
                    {storyGroups.length > 0 ? (
                      <StoryLauncher groups={storyGroups} ringWidth={3} label="Story ansehen" viewerCharacterId={activeCharacter?.id}>
                        {avatar}
                      </StoryLauncher>
                    ) : (
                      <div className="rounded-full bg-app p-[4px]">
                        {character.avatar_url ? (
                          <ZoomableImage src={character.avatar_url} alt={character.name}>
                            {avatar}
                          </ZoomableImage>
                        ) : (
                          avatar
                        )}
                      </div>
                    )}
                    {character.owner_id === user.id ? (
                      <PresenceControl characterId={character.id} online={!!character.presence_online} placement="bottom-left" className="sm:bottom-1 sm:left-1" />
                    ) : (
                      <span className="absolute bottom-0 right-0 sm:bottom-1 sm:right-1">
                        <PresenceDot online={!!character.presence_online} overlay />
                      </span>
                    )}
                    {isActiveProfile && (
                      <Link
                        href="/stories/new"
                        aria-label="Neue Story erstellen"
                        className="absolute bottom-0.5 right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-app bg-accent-strong text-on-accent-strong sm:bottom-2 sm:right-2 sm:h-8 sm:w-8"
                      >
                        <Plus className="h-4 w-4" strokeWidth={3} />
                      </Link>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="ml-auto hidden gap-2 pb-1 sm:flex">
              {gone ? (canEdit ? <RestoreCharacterButton characterId={character.id} /> : null) : isActiveProfile ? (
                <Link href={`/characters/${character.id}/edit`} className={`${buttonBase} bg-surface-2 text-fg hover:bg-surface-3`}>
                  <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
                  Profil bearbeiten
                </Link>
              ) : (
                <>
                  {!isNpcProfile && !isVacantProfile && activeCharacter && activeWorld?.id === character.world_id && (
                    <FollowButton followerId={activeCharacter.id} followedId={character.id} initialFollowing={Boolean(followRow)} />
                  )}
                  {canMessage && !isNpcProfile && !isVacantProfile && (
                    <Link href={`/chats/mit/${character.id}`} prefetch={false} className={`${buttonBase} bg-surface-2 text-fg hover:bg-surface-3`}>
                      <MessageCircle className="h-3.5 w-3.5" strokeWidth={2} />
                      Nachricht
                    </Link>
                  )}
                  {canEdit && (
                    <Link href={`/characters/${character.id}/edit`} aria-label="Bearbeiten" className={`${buttonBase} flex-none bg-surface-2 text-fg hover:bg-surface-3`}>
                      <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
                    </Link>
                  )}
                </>
              )}
            </div>
          </div>

          <h1 className="mt-3 truncate text-xl font-semibold text-fg sm:text-2xl">{character.name}
            {isNpcProfile && <NpcBadge className="ml-2" />}
            {isVacantProfile && <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 align-middle text-xs font-medium text-accent">Frei</span>}
            {gone && <span className="ml-2 text-sm font-normal text-muted">Gelöscht</span>}
            {dead && <span className="ml-2 align-middle font-serif text-lg font-normal text-fg-soft" aria-label="verstorben">†</span>}
            {character.name_symbol && (
              <span className="ml-1.5 inline-block align-middle" >
                <EmojiText text={character.name_symbol} />
              </span>
            )}
          </h1>
          {showReview && <ReviewChip characterId={character.id} status={reviewStatus} openProposals={openProposals} admin={isWorldAdmin} />}
          {dead && <DeathRecord info={deathInfo} />}
          {pastDeath && <p className="mt-1 text-sm text-muted">{pastDeath}</p>}
          {character.quote && character.worlds?.quote_enabled !== false && <p className="mt-1 font-serif text-base italic text-fg-soft">„{character.quote}“</p>}
          <p className="text-sm text-muted">
            {character.username ? `@${character.username}` : isOwn ? "kein.nutzername" : null}
            {character.worlds?.name && <>{character.username || isOwn ? " · " : ""}in {character.worlds.name}</>}
          </p>
          {!gone && (
            <div className="-ml-1.5 mt-0.5 flex flex-wrap items-center gap-1">
              {faceclaim !== null && <FaceclaimButton characterId={character.id} initial={faceclaim} />}
              <TargetNotesButton kind="character" targetId={character.id} targetLabel={character.name} count={noteCount} />
            </div>
          )}
          {!gone && <CharacterConnections connections={connections} />}

          <div className="mt-4 flex gap-6 text-sm text-fg-soft">
            <span><b className="font-semibold text-fg">{publishedCount ?? 0}</b> {publishedCount === 1 ? "Beitrag" : "Beiträge"}</span>
            <Link href={`/characters/${character.id}/follows?tab=followers`} className="hover:opacity-70"><b className="font-semibold text-fg">{followerCount ?? 0}</b> Follower</Link>
            <Link href={`/characters/${character.id}/follows?tab=following`} className="hover:opacity-70"><b className="font-semibold text-fg">{followingCount ?? 0}</b> Gefolgt</Link>
          </div>

          {!gone && !dead && (canEdit ? <AvailabilityControl characterId={character.id} availability={character.availability ?? null} location={character.location ?? null} /> : <AvailabilityBadge className="mt-3" availability={character.availability ?? null} location={character.location ?? null} />)}

          {character.status_text && character.worlds?.status_enabled !== false && (
            <p className="mt-3 inline-block rounded-full bg-surface-2 px-3 py-1 text-sm text-fg-soft"><EmojiText text={character.status_text} /></p>
          )}

          {character.bio && (
            <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-fg">
              <EmojiText text={character.bio} />
            </p>
          )}

          {choiceList.length > 0 && (
            <dl className="mt-4 flex flex-wrap gap-2">
              {choiceList.map((c) => (
                <div key={c.label} className="rounded-full bg-surface-2 px-3 py-1 text-sm">
                  <dt className="mr-1.5 inline text-xs font-medium text-muted">{c.label}</dt>
                  <dd className="inline text-fg">{c.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {(character.custom_fields?.length ?? 0) > 0 && (
            <dl className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {character.custom_fields!.map((f, i) => (
                <div key={i} className="rounded-xl bg-surface-2 px-3 py-2.5">
                  <dt className="flex items-center gap-1.5 text-xs font-medium text-muted">
                    {f.icon && <EmojiText text={f.icon} />}
                    {f.title}
                  </dt>
                  <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm text-fg">
                    <EmojiText text={f.text} />
                  </dd>
                </div>
              ))}
            </dl>
          )}

          {wikiAbout.length > 0 && (
            <WikiTypesProvider types={wikiTypes}>
            <section aria-label="Im Wiki" className="mt-4">
              <h2 className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                <BookOpen className="h-3.5 w-3.5" strokeWidth={2} />
                Im Wiki
              </h2>
              <ul className="flex flex-wrap gap-1.5">
                {wikiAbout.map((w) => (
                  <li key={w.id}>
                    <Link
                      href={`/wiki/${w.id}`}
                      title={w.reason === "title" ? "Eigene Seite" : "Erwähnt in dieser Seite"}
                      className="flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 text-sm text-fg-soft transition hover:text-accent"
                    >
                      <WikiTypeIcon type={w.page_type} className="h-3.5 w-3.5" />
                      {w.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
            </WikiTypesProvider>
          )}

          <BadgeRow badges={badges} collectionHref={`/badges/sammlung/${character.id}`} editable={isOwn} />
        </header>

        <div className="mt-4 flex gap-2 sm:hidden">
          {gone ? (canEdit ? <RestoreCharacterButton characterId={character.id} /> : null) : isActiveProfile ? (
            <Link href={`/characters/${character.id}/edit`} className={`${buttonBase} bg-surface-2 text-fg hover:bg-surface-3`}>
              Profil bearbeiten
            </Link>
          ) : (
            <>
              {!isNpcProfile && !isVacantProfile && activeCharacter && activeWorld?.id === character.world_id && (
                <FollowButton followerId={activeCharacter.id} followedId={character.id} initialFollowing={Boolean(followRow)} />
              )}
              {canMessage && !isNpcProfile && !isVacantProfile && (
                <Link href={`/chats/mit/${character.id}`} prefetch={false} className={`${buttonBase} bg-surface-2 text-fg hover:bg-surface-3`}>
                  Nachricht
                </Link>
              )}
              {canEdit && (
                <Link href={`/characters/${character.id}/edit`} aria-label="Bearbeiten" className={`${buttonBase} flex-none bg-surface-2 text-fg hover:bg-surface-3`}>
                  <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
                </Link>
              )}
            </>
          )}
        </div>

        {(highlightGroups.length > 0 || isActiveProfile) && (
          <div className="mt-5 flex gap-4 overflow-x-auto pb-1">
            {highlightGroups.map((g, i) => {
              const cover = g.stories[0];
              return (
                <div key={g.key} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5">
                  <StoryLauncher groups={highlightGroups} startIndex={i} ringWidth={2} label={`Highlight ${g.label}`} viewerCharacterId={activeCharacter?.id}>
                    <span className="block h-14 w-14 overflow-hidden rounded-full bg-surface-2">
                      {cover.video_url ? (
                        <video src={`${cover.video_url}#t=0.1`} preload="metadata" muted playsInline className="h-full w-full object-cover" />
                      ) : cover.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img loading="lazy" decoding="async" src={cover.image_url} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <span
                          className="block h-full w-full"
                          style={{ background: storyBackground(cover.bg) }}
                        />
                      )}
                    </span>
                  </StoryLauncher>
                  <span className="w-full truncate text-center text-xs text-fg">{g.label}</span>
                </div>
              );
            })}
            {isActiveProfile && (
              <Link
                href={`/characters/${character.id}/highlights/new`}
                className="flex w-[72px] shrink-0 flex-col items-center gap-1.5"
              >
                <span className="flex h-[62px] w-[62px] items-center justify-center rounded-full border border-line bg-surface-2 text-fg-soft">
                  <Plus className="h-6 w-6" strokeWidth={2} />
                </span>
                <span className="text-xs text-fg-soft">Neu</span>
              </Link>
            )}
          </div>
        )}

        {character.sheet_url && !sheet && (
          <details open className="group mt-6 rounded-2xl border border-line">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
              Charakterbogen
              <ChevronDown className="h-4 w-4 text-muted transition group-open:rotate-180" strokeWidth={2} />
            </summary>
            <div className="px-2 pb-2">
              <CharacterSheetEmbed sheetUrl={character.sheet_url} />
            </div>
          </details>
        )}


        <CharacterTimeline character={character} />
        </div>

        <ProfileTabs
          active={tab}
          tabs={[
            { id: "posts", label: "Beiträge", href: profileHref("posts", listView), icon: <Grid3x3 className="hidden h-3.5 w-3.5 sm:block" strokeWidth={2} />, show: true },
            { id: "chabo", label: chaboLabel(diceEnabled), href: profileHref("chabo", listView), icon: <IdCard className="hidden h-3.5 w-3.5 sm:block" strokeWidth={2} />, show: Boolean(sheet) || canEdit },
            { id: "notizen", label: "Notizen", href: profileHref("notizen", listView), icon: <NotebookPen className="hidden h-3.5 w-3.5 sm:block" strokeWidth={2} />, show: isOwnerView },
          ].filter((t) => t.show)}
        >
        {tab === "notizen" ? (
          <ProfileNotes notes={notes ?? []} characterId={character.id} characterName={character.name} />
        ) : chabo ? (
          <div className="px-3 pb-24 pt-4 sm:px-0 lg:pb-10">
            {!character.is_npc && (
              <div className="mb-2 flex justify-end">
                <Link href={`/redaktion/verlauf?charakter=${character.id}`} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-muted transition hover:bg-surface-2 hover:text-fg">
                  <History className="h-3.5 w-3.5" strokeWidth={2} />
                  Änderungsverlauf
                </Link>
              </div>
            )}
            <Chabo key={id} diceEnabled={diceEnabled} talentDefs={chabo.talents} natureDefs={chabo.natures} spellTemplates={chabo.spells} characterId={id} characterName={character.name} profileImageUrl={character.avatar_url} initial={sheet} editable={canEdit} mentionCharacters={chabo.mentions} boundCharacters={chabo.bound} bloodMasters={chabo.bloodMasters} randomLists={chabo.randomLists} variant="panel" choices={choiceList} death={{ dead, info: deathInfo, scenes: [] }} />
          </div>
        ) : (
          <>
        <div className="flex justify-end gap-1 px-3 pt-2 sm:px-0" role="group" aria-label="Ansicht">
          <Link
            href={profileHref(tab, false)}
            replace
            scroll={false}
            aria-label="Raster"
            aria-current={!listView ? "true" : undefined}
            className={`rounded-md p-1.5 transition ${!listView ? "bg-surface-2 text-fg" : "text-muted hover:text-fg"}`}
          >
            <Grid3x3 className="h-4 w-4" strokeWidth={2} />
          </Link>
          <Link
            href={profileHref(tab, true)}
            replace
            scroll={false}
            aria-label="Liste"
            aria-current={listView ? "true" : undefined}
            className={`rounded-md p-1.5 transition ${listView ? "bg-surface-2 text-fg" : "text-muted hover:text-fg"}`}
          >
            <Rows3 className="h-4 w-4" strokeWidth={2} />
          </Link>
        </div>

        {posts?.length && listView && activeCharacter && activeWorld ? (
          <div className="mx-auto max-w-[470px] xl:max-w-[540px] 2xl:max-w-[600px] px-3 pb-24 pt-4 sm:px-0 lg:pb-10">
            {posts.map((post, i) => (
              <SocialPostCard
                key={post.id}
                post={toFeedPost(post, activeCharacter.id, activeWorld.id)}
                activeCharacterId={activeCharacter.id}
                myCharacters={myCharacters}
                tagHrefBase="/"
                priority={i === 0}
              />
            ))}
          </div>
        ) : posts?.length ? (
          <div className="grid grid-cols-3 gap-[3px] pb-24 sm:gap-1 lg:pb-10">
            {posts.map((post) => {
              const image = post.media_type === "image" ? post.media_url : post.media_type ? null : firstImageSrc(post.content);
              const multi = (post.media_urls?.length ?? 0) > 1;
              const replies = post.comments?.[0]?.count ?? 0;
              return (
                <Link
                  key={post.id}
                  href={`/posts/${post.id}`}
                  className="group relative block aspect-square overflow-hidden bg-surface-2"
                >
                  {post.media_type === "video" && post.media_url ? (
                    <PostMedia url={post.media_url} type="video" alt="" thumb className="h-full w-full object-cover" />
                  ) : image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img loading="lazy" decoding="async" src={image} alt={post.title || "Beitrag"} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full flex-col justify-center gap-1 overflow-hidden bg-surface-3 p-2 sm:p-4">
                      {post.title ? (
                        <>
                          <p className="line-clamp-3 font-serif text-sm leading-tight text-fg sm:text-xl">{post.title}</p>
                          <p className="line-clamp-3 hidden text-xs text-fg-soft sm:block">{stripHtml(post.content)}</p>
                        </>
                      ) : (
                        <p className="line-clamp-5 font-serif text-sm leading-tight text-fg sm:text-lg">{stripHtml(post.content)}</p>
                      )}
                    </div>
                  )}
                  {(post.pinned || multi) && (
                    <span className="absolute right-1.5 top-1.5 flex gap-1 text-white drop-shadow">
                      {post.pinned && <Pin className="h-4 w-4 fill-white" strokeWidth={1.5} aria-label="Angepinnt" />}
                      {multi && <Images className="h-4 w-4" strokeWidth={2} aria-label="Mehrere Fotos" />}
                    </span>
                  )}
                  <div className="absolute inset-0 hidden items-center justify-center gap-4 bg-black/40 text-sm font-semibold text-white opacity-0 transition group-hover:opacity-100 sm:flex">
                    <span className="flex items-center gap-1.5">
                      <MessageCircle className="h-5 w-5 fill-white" strokeWidth={0} />
                      {replies}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <p className="py-16 text-center text-muted">
            Noch keine Beiträge.
          </p>
        )}
          </>
        )}
        </ProfileTabs>
      </div>
    </ProfileThemeWrapper>
  );
}
