"use server";

import { canonicalLocation, placeKey } from "@/lib/location-link";
import { isMaskKey, maskIdFromKey, maskKey, type OwnMask, maskedRollValues } from "@/lib/scene-mask";
import { getOwnMasks, getWriterMask } from "@/lib/scene-mask-server";
import { autoNextTurn, type TurnEntry } from "@/lib/auto-turn";
import { lastOwnWriter, type ReminderEntry, type ReminderWriter } from "@/lib/turn-reminder";
import { cradleLabel, rollCradle, yesNoAnswer } from "@/lib/cradle";
import { syncCharacterBadges } from "@/lib/badges-server";
import { after } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { parseMusicLink } from "@/lib/scene-music";
import { ACTIVE_CHARACTER_COOKIE } from "@/lib/types";
import { getActiveWorld } from "@/lib/worlds";
import { sanitizePostHtml } from "@/lib/sanitize";
import { stripHtml } from "@/lib/strip-html";
import { buildSegments, NARRATOR_NAME, NARRATOR_SEGMENT_ID, segmentCharacterIds } from "@/lib/segments";
import { getOwnCharacters, getOwnNpcs } from "@/lib/active-character";
import { isEmptyRecap, recapToHtml } from "@/lib/recap-html";
import { extractHashtags } from "@/lib/hashtags";
import { notifyMentionedCharacterIds, createNotification, notifySceneMask } from "@/lib/notifications";
import { DEFAULT_AVATAR_URL } from "@/lib/default-avatar";
import { parseMentionedCharacterIdsFromHtml } from "@/lib/mentions";
import { isRateLimited } from "@/lib/rate-limit";
import { natureStateOf } from "@/lib/nature-stages";
import { attrsForStat, conditionText, formatModifier, rollModifier, type StoredCondition } from "@/lib/dice-conditions";
import { effectiveRollValue, rollSucceeds } from "@/lib/roll-rules";
import { getStatOptions } from "@/lib/charakterbogen-stats";
import { attrRows, normalizeSheet, talentRows, type SheetData } from "@/lib/sheet-rules";
import { natureHasMagic } from "@/lib/natures";
import { normalizeMagic } from "@/lib/magic";
import { drawPrice } from "@/lib/spell-price";
import { exhaustedModifier, isSpellStat, spellRoll } from "@/lib/spell-roll";
import { getCharacterNatures } from "@/lib/world-natures";
import { applyWound, ATTACK_TALENTS, attackStages, attackValue, canBite, AGAINST_MASTER, canThreaten, COMBAT_FACTOR, COMBAT_OUTCOME_SEP, defenseValue, DODGE_TALENT, hardnessOf, hitChance, isAttackTalent, isBound, isVampire, KNOCKED_OUT, masterPower, restBonus, restRule, RUNE, STAKE_BONUS, STAKE_TALENT, THREAT_PENALTY, THREAT_STAT, WOLF_ATTACK_BONUS, WOLF_FORM, WOLF_TALENTS, wolfPause, WOUND_LABELS, WOUND_LEVELS, WOUNDED, type Fighter, type RollSpecial } from "@/lib/combat";
import { DEFAULT_TALENTS, parseTalentConfig, talentSlug } from "@/lib/talents";
import { getLuckRemaining, sceneLuck } from "@/lib/luck-offer-server";
import { columnsFromDates, parsePageDates, type EventDate } from "@/lib/wiki-calendar";
import { readSceneTime, type SceneTimeInput } from "@/lib/scene-clock";
import { saveNewSceneTime } from "@/lib/scene-clock-data";
import { getWikiTypes } from "@/lib/wiki-data";
import { createTimelineEvent } from "@/app/wiki/actions";
import { loadWikiCalendar } from "@/lib/wiki-calendar-data";
import { permissionError } from "@/lib/world-permissions";
import { cleanNoticeText, sceneNoticeLink, sceneNoticeMessage } from "@/lib/scene-notice";
import { sceneRecipients } from "@/lib/scene-recipients";
import { fetchTrackTitle } from "@/lib/track-title";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

// Zeitpunkt der Szene aus dem Formular, geprüft gegen den Kalender der Welt.
async function readSceneDates(formData: FormData, worldId: string) {
  const calendar = await loadWikiCalendar(worldId);
  const g = (k: string) => String(formData.get(k) ?? "");
  const dates = parsePageDates(calendar, {
    start: { year: g("date_year"), month: g("date_month"), day: g("date_day") },
    end: { year: g("date_end_year"), month: g("date_end_month"), day: g("date_end_day") },
  });
  return "error" in dates ? { error: dates.error, columns: null } : { error: null, columns: columnsFromDates(dates) };
}

// „Zeit und Wetter“ beim Erstellen einer Szene, dazu das gewünschte Ereignis im Kalender (nur mit Tag)
async function readNewSceneTime(
  formData: FormData,
  worldId: string,
  title: string,
): Promise<{ error: string } | { time: SceneTimeInput; eventTitle: string | null; end: EventDate | null }> {
  const calendar = await loadWikiCalendar(worldId);
  const time = readSceneTime(calendar, (name) => String(formData.get(name) ?? ""));
  if ("error" in time) return time;
  const eventTitle = formData.has("event_title") ? String(formData.get("event_title") ?? "").trim().slice(0, 120) || title : null;
  if (eventTitle && !time.date) return { error: "Für ein Ereignis im Kalender braucht die Szene einen Tag." };
  // „bis“: letzter Tag der Szene (Szenen über mehrere Tage)
  const g = (k: string) => String(formData.get(k) ?? "").trim();
  const iso = /^(\d{4,6})-(\d{2})-(\d{2})$/.exec(g("scene_date_end"));
  const rawEnd = iso ? { year: iso[1], month: iso[2], day: iso[3] } : { year: g("date_end_year"), month: g("date_end_month"), day: g("date_end_day") };
  if (!rawEnd.year && !rawEnd.month && !rawEnd.day) return { time, eventTitle, end: null };
  const start = time.date ? { year: String(time.date.year), month: String(time.date.month), day: String(time.date.day) } : { year: "", month: "", day: "" };
  const dates = parsePageDates(calendar, { start, end: rawEnd });
  if ("error" in dates) return { error: dates.error === "Für ein Ende brauchst du auch einen Anfang." ? "Für „bis“ braucht die Szene auch einen ersten Tag." : dates.error };
  if (dates.end && (dates.end.month === null || dates.end.day === null)) return { error: "Bitte gib bei „bis“ Tag, Monat und Jahr an." };
  return { time, eventTitle, end: dates.end };
}

// Das Ereignis ist eine Wiki-Seite mit dem Tag der Szene, die auf die Szene verweist
async function createSceneEvent(worldId: string, storyPostId: string, title: string, date: NonNullable<SceneTimeInput["date"]>) {
  const fields = new FormData();
  fields.set("title", title);
  if ((await getWikiTypes(worldId)).some((t) => t.id === "ereignis")) fields.set("page_type", "ereignis");
  fields.set("date_year", String(date.year));
  fields.set("date_month", String(date.month));
  fields.set("date_day", String(date.day));
  fields.set("source_story_id", storyPostId);
  const error = await createTimelineEvent(null, fields);
  if (error) console.error("Ereignis zur Szene nicht angelegt:", error);
}

// Gibt es zu dem Ort schon eine Seite mit nur anderer Schreibweise (Apostroph, Groß- und Kleinschreibung), übernimmt die Szene deren Namen
async function canonicalPlaceName(supabase: SupabaseClient, worldId: string, location: string | null): Promise<string | null> {
  if (!location) return location;
  const { data } = await supabase.from("wiki_pages").select("title").eq("world_id", worldId).order("created_at", { ascending: true });
  return canonicalLocation((data ?? []).map((p) => p.title as string), location);
}

// Zu jedem bei einer Szene angegebenen Ort gibt es automatisch einen leeren Wiki-Eintrag
// (Kategorie "ort"), den man dann füllen kann - legt nichts doppelt an, Titel-Vergleich
// ist case-insensitiv.
async function ensureLocationWikiPage(
  supabase: SupabaseClient,
  worldId: string,
  userId: string,
  location: string | null,
) {
  const title = location?.trim();
  if (!title) return;
  // Egal in welchem Ordner oder welcher Kategorie: gibt es eine Seite mit diesem Titel oder Alternativnamen, nichts anlegen.
  const { data: existing } = await supabase.from("wiki_pages").select("title, aliases").eq("world_id", worldId);
  const wanted = placeKey(title);
  if ((existing ?? []).some((p) => placeKey(p.title) === wanted || ((p.aliases as string[] | null) ?? []).some((a) => placeKey(a) === wanted))) return;
  // Neue Orte landen im Ordner "Orte", falls es ihn gibt.
  const { data: folders } = await supabase.from("wiki_folders").select("id, name").eq("world_id", worldId).is("parent_id", null);
  const orte = (folders ?? []).find((f) => f.name.trim().toLowerCase() === "orte");
  await supabase.from("wiki_pages").insert({
    world_id: worldId,
    category: "ort",
    folder_id: orte?.id ?? null,
    title,
    content: "",
    created_by: userId,
  });
}

async function getActiveCharacterInWorld(userId: string, worldId: string) {
  const cookieStore = await cookies();
  const cookieId = cookieStore.get(ACTIVE_CHARACTER_COOKIE)?.value;

  const supabase = await createClient();

  if (cookieId) {
    const { data } = await supabase
      .from("characters")
      .select("id")
      .eq("id", cookieId)
      .eq("owner_id", userId)
      .eq("world_id", worldId)
      .is("deleted_at", null)
      .is("died_at", null)
      .maybeSingle();
    if (data) return data.id;
  }

  const { data: fallback } = await supabase
    .from("characters")
    .select("id")
    .eq("owner_id", userId)
    .eq("world_id", worldId)
    .is("deleted_at", null)
    .is("died_at", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  return fallback?.id ?? null;
}

// Der gewählte eigene Charakter (Feld "character_id"); ohne gültige Wahl der aktive Charakter.
async function resolveWriter(userId: string, worldId: string, chosenId: string) {
  if (chosenId) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("characters")
      .select("id")
      .eq("id", chosenId)
      .eq("owner_id", userId)
      .eq("world_id", worldId)
      .is("deleted_at", null)
      .is("died_at", null)
      .maybeSingle();
    if (data) return data.id;
  }
  return getActiveCharacterInWorld(userId, worldId);
}

export async function createStoryPost(_prevState: string | null, formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  const rawContent = String(formData.get("content") ?? "").trim();
  const content = sanitizePostHtml(rawContent);

  const hasContent = stripHtml(content).length > 0 || content.includes("<img");
  if (!title || !hasContent) {
    return "Titel und Inhalt dürfen nicht leer sein.";
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";

  const activeWorld = await getActiveWorld(user.id);
  if (!activeWorld) return "Keine aktive Welt.";

  const characterId = await resolveWriter(user.id, activeWorld.id, String(formData.get("character_id") ?? "").trim());
  if (!characterId) return "Du brauchst zuerst einen Charakter in dieser Welt.";

  const tags = extractHashtags(`${title} ${stripHtml(content)}`);

  const newArcName = String(formData.get("new_arc_name") ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // Mehrere Handlungsstränge: bestehende per Auswahl, ein neuer über den Namen
  const arcIds: string[] = formData.getAll("arc_id").map(String).filter((v) => uuidRe.test(v));

  if (newArcName) {
    const { data: same } = await supabase.from("story_arcs").select("id, name").eq("world_id", activeWorld.id).ilike("name", newArcName.replace(/[\\%_]/g, (m) => `\\${m}`));
    const found = same?.find((a) => a.name.toLowerCase() === newArcName.toLowerCase());
    if (found) arcIds.push(found.id);
    else {
      const { data: arc, error: arcError } = await supabase
        .from("story_arcs")
        .insert({ world_id: activeWorld.id, name: newArcName, created_by: user.id })
        .select("id")
        .single();
      if (arcError || !arc) return arcError ? permissionError(arcError) : "Handlungsstrang konnte nicht erstellt werden.";
      arcIds.push(arc.id);
    }
  }
  const arcId: string | null = arcIds[0] ?? null;

  const location = await canonicalPlaceName(supabase, activeWorld.id, String(formData.get("location") ?? "").trim().slice(0, 80) || null);
  const sceneTime = await readNewSceneTime(formData, activeWorld.id, title);
  if ("error" in sceneTime) return sceneTime.error;
  const shortSummary = String(formData.get("short_summary") ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || null;

  const isPrivate = formData.get("is_private") === "on";
  const viewerCharacterIds = formData.getAll("viewer_character_id").map(String).filter(Boolean);
  // „Mit dabei“: nur Charaktere dieser Welt (keine Dopplung, nicht die Schreibende selbst)
  const castNarrator = formData.get("narrator") === "on";
  const castWanted = Array.from(new Set(formData.getAll("cast_character_id").map(String).filter((id) => id && (castNarrator || id !== characterId)))).slice(0, 40);
  const { data: castRows } = castWanted.length
    ? await supabase.from("characters").select("id").in("id", castWanted).eq("world_id", activeWorld.id).is("deleted_at", null)
    : { data: [] as { id: string }[] };
  const castIds = (castRows ?? []).map((c) => c.id);

  const { data, error } = await supabase
    .from("story_posts")
    .insert({
      world_id: activeWorld.id,
      character_id: characterId,
      arc_id: arcId,
      title,
      content,
      tags,
      is_private: isPrivate,
      location,
      short_summary: shortSummary,
      ...columnsFromDates({ start: sceneTime.time.date, end: sceneTime.end }),
      narrator: formData.get("narrator") === "on",
    })
    .select("id")
    .single();

  if (error || !data) return error ? permissionError(error) : "Szene konnte nicht erstellt werden.";

  await saveNewSceneTime(supabase, data.id, sceneTime.time);
  if (sceneTime.eventTitle && sceneTime.time.date) await createSceneEvent(activeWorld.id, data.id, sceneTime.eventTitle, sceneTime.time.date);

  if (arcIds.length > 0) await supabase.rpc("set_scene_arcs", { p_story_post_id: data.id, p_arc_ids: arcIds });

  // Wer mit dabei ist, darf eine geheime Szene auch sehen
  const allowedViewers = Array.from(new Set([...viewerCharacterIds, ...castIds]));
  if (isPrivate && allowedViewers.length > 0) {
    await supabase
      .from("story_post_viewers")
      .insert(allowedViewers.map((viewerId) => ({ story_post_id: data.id, character_id: viewerId })));
  }

  if (castIds.length > 0) {
    await supabase.from("story_post_cast").insert(castIds.map((castId) => ({ story_post_id: data.id, character_id: castId })));
    await notifyMentionedCharacterIds(castIds, user.id, characterId, `/story/${data.id}`, "hat eine Szene mit dir begonnen", formData.get("narrator") === "on");
  }

  // Alle anderen in der Welt erfahren von der neuen Szene (geheime Szenen nur über „Mit dabei“/Zuschauer:innen)
  if (!isPrivate) {
    const [{ data: members }, { data: castOwners }, { data: writer }] = await Promise.all([
      supabase.from("world_members").select("user_id").eq("world_id", activeWorld.id),
      castIds.length ? supabase.from("characters").select("owner_id").in("id", castIds) : Promise.resolve({ data: [] as { owner_id: string }[] }),
      supabase.from("characters").select("name, avatar_url").eq("id", characterId).maybeSingle(),
    ]);
    const skip = new Set([user.id, ...(castOwners ?? []).map((c) => c.owner_id)]);
    const narratorScene = formData.get("narrator") === "on";
    await Promise.all(
      (members ?? [])
        .filter((m) => !skip.has(m.user_id))
        .map((m) =>
          createNotification(supabase, {
            userId: m.user_id,
            type: "new_scene",
            actorName: narratorScene ? "Erzähler:in" : (writer?.name ?? "Jemand"),
            actorAvatarUrl: narratorScene ? null : (writer?.avatar_url ?? null),
            link: `/story/${data.id}`,
            message: `hat eine neue Szene begonnen: „${title}“`,
          }),
        ),
    );
  }

  if (location) await ensureLocationWikiPage(supabase, activeWorld.id, user.id, location);

  revalidatePath("/story");
  revalidatePath("/wiki");
  redirect(`/story/${data.id}`);
}

// Wer ist als Nächstes dran? Explizit gewählt oder automatisch: die Person, die zuletzt vor der
// Schreibenden geschrieben hat (Erzähler:in-Beiträge und Kapitel zählen nicht), im selben Strang (lib/auto-turn.ts).
async function assignNextTurn(
  supabase: SupabaseClient,
  storyPostId: string,
  writerCharacterId: string,
  choice: string,
  // Weitere eigene Figuren, die in derselben Nachricht gesprochen haben: sie sind nicht „als Nächstes dran“
  alsoOwnIds: string[] = [],
  // Strang, in dem geschrieben wird (null = Hauptstrang)
  branchId: string | null = null,
): Promise<string | null> {
  if (choice === "__none__") {
    await supabase.rpc("set_story_turn", { p_story_post_id: storyPostId, p_character_id: null });
    return null;
  }
  let nextId: string | null = null;
  if (choice && choice !== writerCharacterId) {
    nextId = choice;
  } else {
    const [{ data: post }, { data: entries }] = await Promise.all([
      supabase.from("story_posts").select("character_id, created_at, narrator").eq("id", storyPostId).maybeSingle(),
      supabase.from("story_entries").select("character_id, mask_id, created_at, kind, branch_id").eq("story_post_id", storyPostId),
    ]);
    nextId = autoNextTurn(post, (entries ?? []) as TurnEntry[], [writerCharacterId, ...alsoOwnIds], branchId);
  }
  await setTurn(supabase, storyPostId, nextId);
  return nextId;
}

// Zug auf einen Charakter oder ein verborgenes Profil („mask:…“) setzen
async function setTurn(supabase: SupabaseClient, storyPostId: string, id: string | null) {
  return id && isMaskKey(id)
    ? supabase.rpc("set_story_turn_mask", { p_story_post_id: storyPostId, p_mask: maskIdFromKey(id) })
    : supabase.rpc("set_story_turn", { p_story_post_id: storyPostId, p_character_id: id });
}

// Name, unter dem die Szene in Benachrichtigungen steht: der Titel der Szene (Kapitel innerhalb der Szene ändern daran nichts).
async function sceneNotificationTitle(_supabase: SupabaseClient, _storyPostId: string, sceneTitle: string): Promise<string> {
  return sceneTitle;
}

// Benachrichtigt die Person, die als Nächstes dran ist ("<Schreibende> wartet auf dich").
async function notifyTurn(
  supabase: SupabaseClient,
  storyPostId: string,
  title: string,
  writerUserId: string,
  writerCharacterId: string,
  turnCharacterId: string,
  neutralActor = false,
  // Schreibende Person ist verborgen: nur der Name des Profils, kein Bild
  hiddenName: string | null = null,
  // Beitrag im Handlungsstrang: Meldung nennt ihn hinter dem Szenentitel („Szene“ · „Strang“); null = Hauptstrang
  branchId: string | null = null,
) {
  let where = `„${title}“`;
  if (branchId) {
    const { data: branch } = await supabase.from("scene_branches").select("name").eq("id", branchId).eq("story_post_id", storyPostId).maybeSingle<{ name: string }>();
    if (branch?.name) where += ` · „${branch.name}“`;
  }
  const { data: writer } = await supabase.from("characters").select("name, avatar_url").eq("id", writerCharacterId).maybeSingle();
  const actorName = neutralActor ? "Erzähler:in" : (hiddenName ?? writer?.name ?? "Jemand");
  const actorAvatarUrl = neutralActor || hiddenName ? null : (writer?.avatar_url ?? null);
  // Ein verborgenes Profil ist dran: die Datenbank stellt die Meldung zu, ohne zu verraten, wem
  if (isMaskKey(turnCharacterId)) {
    await notifySceneMask(supabase, { maskId: maskIdFromKey(turnCharacterId), type: "turn", actorName, actorAvatarUrl, message: `wartet in ${where} auf dich` });
    return;
  }
  const { data: target } = await supabase.from("characters").select("owner_id, name").eq("id", turnCharacterId).maybeSingle();
  if (!target || target.owner_id === writerUserId) return;
  await createNotification(supabase, {
    userId: target.owner_id,
    type: "turn",
    actorName,
    actorAvatarUrl,
    // strang=: öffnet den Strang (Kennung oder „main“); Szenen ohne Stränge ignorieren den Zusatz
    link: `/story/${storyPostId}?as=${turnCharacterId}&ziel=ende&strang=${branchId ?? "main"}`,
    message: `wartet in ${where} auf dich`,
    recipientName: target.name,
  });
}

// Gebündelte Nachricht (eigene Charaktere, Rollen und Erzählung gemischt): Abschnitte aus dem Formular prüfen und zu einem Text zusammensetzen.
// Nur eigene Charaktere dieser Welt, jeder Abschnitt braucht Text; bei nur einem Abschnitt entsteht eine normale Nachricht.
// Verborgene Charaktere stehen nur mit Kennung und Bezeichnung ihres Profils im Text, nie mit dem echten Namen.
async function bundleFromForm(
  formData: FormData,
  userId: string,
  worldId: string,
  masks: OwnMask[],
  // Beim Bearbeiten: Charaktere, die in dieser Nachricht schon offen stehen (bleiben offen)
  openIds: ReadonlySet<string> = new Set(),
  // Beim Bearbeiten: wem die ganze Nachricht gehört (verborgenes Profil oder Charakter)
  editing: { maskId: string | null; characterId: string | null } | null = null,
  // Neu angelegte oder wiederverwendete NPCs dieser Nachricht (Erzähler-Modus): Kennung → Name
  npcs: ReadonlyMap<string, string> = new Map(),
  // firstId null: die Nachricht besteht nur aus Erzählung
): Promise<{ error: string } | { content: string; firstId: string | null; ids: string[]; maskIds: string[] } | null> {
  const raw = formData.get("segments");
  if (typeof raw !== "string" || !raw) return null;
  let parsed: { character_id?: unknown; html?: unknown }[];
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: "Die gebündelte Nachricht konnte nicht gelesen werden." };
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 8) return { error: "Eine gebündelte Nachricht hat 1 bis 8 Abschnitte." };
  const own = [...(await getOwnCharacters(userId, worldId)), ...(await getOwnNpcs(userId, worldId))];
  const parts: { id: string; name: string; html: string; characterId: string | null; maskId: string | null }[] = [];
  for (const p of parsed) {
    if (p.character_id === NARRATOR_SEGMENT_ID) {
      const html = sanitizePostHtml(String(p.html ?? "").trim());
      if (stripHtml(html) || html.includes("<img")) parts.push({ id: NARRATOR_SEGMENT_ID, name: NARRATOR_NAME, html, characterId: null, maskId: null });
      continue;
    }
    const chosen = masks.find((m) => m.id === p.character_id);
    const character = own.find((c) => c.id === (chosen?.characterId ?? p.character_id)) ?? (typeof p.character_id === "string" && npcs.has(p.character_id) ? { id: p.character_id, name: npcs.get(p.character_id) as string } : undefined);
    if (!character) return { error: "Du kannst nur mit deinen eigenen Charakteren schreiben." };
    const mask = chosen ?? (openIds.has(character.id) ? undefined : masks.find((m) => m.characterId === character.id));
    const html = sanitizePostHtml(String(p.html ?? "").trim());
    if (!stripHtml(html) && !html.includes("<img")) continue;
    parts.push({ id: mask?.id ?? character.id, name: mask?.label ?? character.name, html, characterId: character.id, maskId: mask?.id ?? null });
  }
  if (parts.length === 0) return { error: "Text darf nicht leer sein." };
  const firstId = parts.find((p) => p.characterId)?.characterId ?? null;
  // Neu geschrieben macht die Datenbank eine einzelne Nachricht selbst anonym. Beim Bearbeiten bleibt die Abschnitts-Form,
  // wenn der übrige Abschnitt nicht dem gehört, dem die Nachricht gehört (sonst stünde er unter falschem Namen).
  const plainSingle =
    parts.length === 1 && (!editing || (parts[0].maskId ? parts[0].maskId === editing.maskId : parts[0].characterId === editing.characterId));
  const content =
    firstId === null
      ? parts.map((p) => p.html).join("")
      : plainSingle
        ? parts[0].html
        : sanitizePostHtml(buildSegments(parts.map(({ id, name, html }) => ({ id, name, html }))));
  return {
    content,
    firstId,
    ids: Array.from(new Set(parts.flatMap((p) => (p.characterId ? [p.characterId] : [])))),
    maskIds: Array.from(new Set(parts.flatMap((p) => (p.maskId ? [p.maskId] : [])))),
  };
}

// Strang aus dem Formular (leer = Hauptstrang); die Datenbank prüft, dass er zur Szene gehört
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function branchIdFrom(formData: FormData): string | null {
  const v = String(formData.get("branch_id") ?? "").trim();
  return UUID.test(v) ? v : null;
}

const NPC_NAME_MAX = 60;

// „Als Erzähler:in“ mit Name: legt einen eigenen NPC an (oder nimmt den gleichnamigen eigenen wieder), damit einmalige Rollen später wieder wählbar sind.
// Ein neu hochgeladenes Bild ersetzt das alte. Die Welt-Admins bekommen dafür keine Meldung, das wären zu viele für Nebenrollen.
async function ensureOwnNpc(supabase: SupabaseClient, userId: string, worldId: string, name: string, avatarUrl: string): Promise<{ id: string } | { error: string }> {
  const pattern = name.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data: existing } = await supabase
    .from("characters")
    .select("id, avatar_url")
    .eq("world_id", worldId)
    .eq("owner_id", userId)
    .eq("is_npc", true)
    .is("deleted_at", null)
    .ilike("name", pattern)
    .limit(1)
    .maybeSingle<{ id: string; avatar_url: string | null }>();
  // Das Standardbild gilt nicht als gewähltes Bild: ein vorhandenes eigenes Bild des NPCs bleibt
  const chosen = avatarUrl && avatarUrl !== DEFAULT_AVATAR_URL ? avatarUrl : "";
  if (existing) {
    const next = chosen || existing.avatar_url || DEFAULT_AVATAR_URL;
    if (next !== existing.avatar_url) await supabase.from("characters").update({ avatar_url: next }).eq("id", existing.id);
    return { id: existing.id };
  }
  const { data, error } = await supabase
    .from("characters")
    .insert({ owner_id: userId, world_id: worldId, name, avatar_url: chosen || DEFAULT_AVATAR_URL, is_npc: true, species: "mensch", choices: {}, vacant: false, claimable: false })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) return { error: error?.message ?? "Der NPC konnte nicht angelegt werden." };
  return { id: data.id };
}

// Abschnitte „als Erzähler:in“: mit Namen wird die Rolle als eigener NPC gespeichert (neu oder gleichnamig wiederverwendet),
// ohne Namen ist es reine Erzählung. Schreibt die Kennungen in die Abschnitte im Formular zurück.
async function prepareNarratorRows(supabase: SupabaseClient, userId: string, worldId: string, formData: FormData): Promise<{ error: string } | { npcs: Map<string, string> }> {
  const unreadable = { error: "Die gebündelte Nachricht konnte nicht gelesen werden." };
  let rows: { character_id?: unknown; html?: unknown; narrator?: unknown; npc_name?: unknown; npc_avatar_url?: unknown }[];
  try {
    rows = JSON.parse(String(formData.get("segments")));
  } catch {
    return unreadable;
  }
  if (!Array.isArray(rows)) return unreadable;
  // Vor dem Anlegen prüfen, damit eine überlange Anfrage keine NPCs hinterlässt
  if (rows.length === 0 || rows.length > 8) return { error: "Eine gebündelte Nachricht hat 1 bis 8 Abschnitte." };
  const npcs = new Map<string, string>();
  for (const r of rows) {
    if (!r?.narrator) continue;
    r.character_id = NARRATOR_SEGMENT_ID;
    const name = String(r.npc_name ?? "").replace(/\s+/g, " ").trim().slice(0, NPC_NAME_MAX);
    if (!name || (!stripHtml(String(r.html ?? "")) && !String(r.html ?? "").includes("<img"))) continue;
    const made = await ensureOwnNpc(supabase, userId, worldId, name, String(r.npc_avatar_url ?? "").trim());
    if ("error" in made) return made;
    npcs.set(made.id, name);
    r.character_id = made.id;
  }
  formData.set("segments", JSON.stringify(rows));
  return { npcs };
}

export async function createStoryEntry(
  storyPostId: string,
  worldId: string,
  _prevState: string | null,
  formData: FormData,
) {
  const isBundle = typeof formData.get("segments") === "string" && formData.get("segments") !== "";
  const rawContent = String(formData.get("content") ?? "").trim();
  let content = sanitizePostHtml(rawContent);
  if (!isBundle && !stripHtml(content)) return "Text darf nicht leer sein.";
  const narrator = formData.get("narrator") === "on";
  const nextChoice = String(formData.get("next_character_id") ?? "").trim();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";

  let characterId = await resolveWriter(user.id, worldId, String(formData.get("character_id") ?? "").trim());
  if (!characterId) return "Du brauchst zuerst einen Charakter in dieser Welt.";

  // Erzähler-Modus mit Name (und Bild): Rolle für ein, zwei Auftritte. Wird als eigener NPC gespeichert, der Beitrag gehört ihm.
  let asNpc = false;
  const npcName = narrator ? String(formData.get("npc_name") ?? "").replace(/\s+/g, " ").trim().slice(0, NPC_NAME_MAX) : "";
  if (npcName) {
    const made = await ensureOwnNpc(supabase, user.id, worldId, npcName, String(formData.get("npc_avatar_url") ?? "").trim());
    if ("error" in made) return made.error;
    characterId = made.id;
    asNpc = true;
  }

  // Gebündelt: mehrere Abschnitte in einer Nachricht; sie gehört dem ersten Abschnitt mit Charakter oder Rolle
  let bundledIds: string[] = [];
  let bundledMaskIds: string[] = [];
  // Reine Erzählung (kein Charakter, keine benannte Rolle): wird als Erzähler:in-Beitrag gespeichert
  let narration = narrator && !asNpc;
  const ownMasks = await getOwnMasks(supabase, storyPostId);
  if (isBundle) {
    const prepared = await prepareNarratorRows(supabase, user.id, worldId, formData);
    if ("error" in prepared) return prepared.error;
    const bundle = await bundleFromForm(formData, user.id, worldId, ownMasks, new Set(), null, prepared.npcs);
    if (bundle && "error" in bundle) return bundle.error;
    if (bundle) {
      content = bundle.content;
      characterId = bundle.firstId ?? characterId;
      narration = bundle.firstId === null;
      bundledIds = bundle.ids;
      bundledMaskIds = bundle.maskIds;
    }
  }

  const mask = ownMasks.find((m) => m.characterId === characterId) ?? null;

  if (await isRateLimited(supabase, "story_entries", mask ? "mask_id" : "character_id", mask?.id ?? characterId, 10, 15)) {
    return "Zu viele Beiträge in kurzer Zeit. Kurz warten und nochmal versuchen.";
  }

  // Feste Kennung je Absenden: Eine Wiederholung nach einer Netzstörung legt den Beitrag nicht doppelt an
  const clientId = String(formData.get("client_id") ?? "");
  const entryId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId) ? clientId : null;
  const { error } = await supabase
    .from("story_entries")
    .insert({ ...(entryId ? { id: entryId } : {}), story_post_id: storyPostId, character_id: characterId, content, kind: narration ? "narrator" : "entry", branch_id: branchIdFrom(formData) });

  if (error?.code === "23505" && entryId) return null;
  if (error) return error.message;

  await notifyMentionedCharacterIds(
    parseMentionedCharacterIdsFromHtml(content),
    user.id,
    characterId,
    `/story/${storyPostId}`,
    "hat dich in der Story erwähnt",
    narration,
    mask?.label ?? null,
  );

  await afterWriting(supabase, storyPostId, user.id, characterId, nextChoice, true, narration, [...bundledIds, ...bundledMaskIds.map(maskKey)], branchIdFrom(formData));
  // Kampf: Rune und Drohung (Jagdgesicht) gelten nur bis zum nächsten eigenen Beitrag
  if (!narration) await endUntilNextPost(supabase, storyPostId, [characterId, ...bundledIds]);

  after(() => {
    // Verborgene Beiträge zählen erst nach dem Enttarnen (sonst verriete ein neues Badge den Charakter)
    for (const id of new Set([characterId, ...bundledIds])) if (!ownMasks.some((m) => m.characterId === id)) void syncCharacterBadges(id);
  });
  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/story");
  return null;
}

// Nach jedem Beitrag (Fortsetzung, Wurf, Kapitel): Zug weitergeben und Bescheid sagen.
async function afterWriting(
  supabase: SupabaseClient,
  storyPostId: string,
  userId: string,
  characterId: string,
  nextChoice: string,
  notify = true,
  neutralActor = false,
  alsoOwnIds: string[] = [],
  branchId: string | null = null,
) {
  const { data: before } = await supabase
    .from("story_posts")
    .select("title, turn_character_id, turn_mask_id")
    .eq("id", storyPostId)
    .maybeSingle();
  const own = await getOwnMasks(supabase, storyPostId);
  const mask = own.find((m) => m.characterId === characterId) ?? null;
  const chosen = own.find((m) => m.characterId === nextChoice);
  const [next] = await Promise.all([
    assignNextTurn(supabase, storyPostId, characterId, chosen ? maskKey(chosen.id) : nextChoice, mask ? [...alsoOwnIds, maskKey(mask.id)] : alsoOwnIds, branchId),
    // Kampf: fällige Erholungen in der Szene auswürfeln (zählt geschriebene Nachrichten; ohne Kampf passiert nichts)
    supabase.rpc("combat_finish_rests", { p_story: storyPostId }),
  ]);
  const previous = before?.turn_mask_id ? maskKey(before.turn_mask_id as string) : before?.turn_character_id;
  if (notify && next && next !== previous && before) {
    await notifyTurn(supabase, storyPostId, await sceneNotificationTitle(supabase, storyPostId, before.title), userId, characterId, next, neutralActor, mask?.label ?? null, branchId);
  }
}

// Neues Kapitel = neue Szene: legt die Folgeszene an (Titel, Anfangstext, Datum/Zeit im Kalender, Ort), schließt die alte Szene ab und
// gibt ihr auf Wunsch die Zusammenfassung. Die neue Szene erbt Handlungsstrang und Geheim-Einstellung der alten.
export async function startNextScene(previousId: string, formData: FormData): Promise<{ error: string } | { id: string }> {
  const title = String(formData.get("title") ?? "").trim().slice(0, 100);
  const content = sanitizePostHtml(String(formData.get("content") ?? "").trim());
  if (!title) return { error: "Gib der neuen Szene einen Titel." };
  if (stripHtml(content).length === 0 && !content.includes("<img")) return { error: "Schreib einen Anfangstext für die neue Szene." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };

  const { data: prev } = await supabase
    .from("story_posts")
    .select("id, world_id, arc_id, is_private, locked, character_id")
    .eq("id", previousId)
    .maybeSingle();
  if (!prev) return { error: "Szene nicht gefunden." };
  const { data: existing } = await supabase.from("story_posts").select("id").eq("previous_story_id", previousId).maybeSingle();
  if (existing) return { error: "Zu dieser Szene gibt es schon eine Folgeszene." };

  const characterId = await resolveWriter(user.id, prev.world_id, String(formData.get("character_id") ?? "").trim());
  if (!characterId) return { error: "Du brauchst zuerst einen Charakter in dieser Welt." };

  if (await getWriterMask(supabase, previousId, characterId)) return { error: "Dieser Charakter ist hier verborgen. Enttarne ihn zuerst oder beginne die neue Szene mit einem anderen." };

  const location = await canonicalPlaceName(supabase, prev.world_id, String(formData.get("location") ?? "").trim().slice(0, 80) || null);
  const sceneTime = await readNewSceneTime(formData, prev.world_id, title);
  if ("error" in sceneTime) return { error: sceneTime.error };

  const recapHtml = sanitizePostHtml(recapToHtml(String(formData.get("recap") ?? "")));
  if (recapHtml.length > 30000) return { error: "Die Zusammenfassung ist zu lang." };

  const { data: created, error } = await supabase
    .from("story_posts")
    .insert({
      world_id: prev.world_id,
      character_id: characterId,
      arc_id: prev.arc_id,
      title,
      content,
      tags: extractHashtags(`${title} ${stripHtml(content)}`),
      is_private: prev.is_private,
      location,
      short_summary: String(formData.get("short_summary") ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || null,
      previous_story_id: previousId,
      ...columnsFromDates({ start: sceneTime.time.date, end: sceneTime.end }),
    })
    .select("id")
    .single();
  if (error || !created) return { error: error?.code === "23505" ? "Zu dieser Szene gibt es schon eine Folgeszene." : (error?.message ?? "Szene konnte nicht erstellt werden.") };

  const { error: finishError } = await supabase.rpc("finish_scene_for_next", {
    p_previous: previousId,
    p_next: created.id,
    p_recap: isEmptyRecap(recapHtml) ? "" : recapHtml,
  });
  if (finishError) {
    // Ohne Abschluss der alten Szene gäbe es eine verwaiste Folgeszene
    await supabase.from("story_posts").delete().eq("id", created.id);
    return { error: finishError.message === "Keine Berechtigung" ? "Nur wer in dieser Szene mitgespielt hat, kann ein neues Kapitel beginnen." : finishError.message };
  }

  await saveNewSceneTime(supabase, created.id, sceneTime.time);
  if (sceneTime.eventTitle && sceneTime.time.date) await createSceneEvent(prev.world_id, created.id, sceneTime.eventTitle, sceneTime.time.date);

  // Die Folgeszene gehört zu denselben Handlungssträngen
  {
    const { data: prevArcs } = await supabase.from("story_post_arcs").select("arc_id").eq("story_post_id", previousId).order("created_at");
    const ids = (prevArcs ?? []).map((a) => a.arc_id as string);
    if (ids.length > 0) await supabase.rpc("set_scene_arcs", { p_story_post_id: created.id, p_arc_ids: prev.arc_id ? [prev.arc_id, ...ids.filter((x) => x !== prev.arc_id)] : ids });
  }

  // Geheime Szene: dieselben Charaktere dürfen auch die Folgeszene sehen
  if (prev.is_private) {
    const { data: viewers } = await supabase.from("story_post_viewers").select("character_id").eq("story_post_id", previousId);
    const ids = new Set((viewers ?? []).map((v) => v.character_id as string));
    ids.add(prev.character_id);
    ids.delete(characterId);
    if (ids.size > 0) await supabase.from("story_post_viewers").insert([...ids].map((cid) => ({ story_post_id: created.id, character_id: cid })));
  }

  if (location) await ensureLocationWikiPage(supabase, prev.world_id, user.id, location);

  after(() => syncCharacterBadges(characterId));
  revalidatePath("/story");
  revalidatePath(`/story/${previousId}`);
  revalidatePath("/wiki");
  revalidatePath("/wiki/zeitleiste");
  revalidatePath("/wiki/kalender");
  return { id: created.id };
}

// Kapitel-Marke in einer Szene bearbeiten: Name, Zusammenfassung („Was ist bisher geschehen?“) und Datum im Kalender der Welt.
// Das dürfen die Schreibende, die Autor:in der Szene und die Welt-Besitzer:in (RLS-Policies auf story_entries).
export async function updateChapter(entryId: string, storyPostId: string, formData: FormData): Promise<string | null> {
  const title = String(formData.get("title") ?? "").trim().slice(0, 100);
  const summary = String(formData.get("summary") ?? "").trim().slice(0, 1500);
  const label = String(formData.get("label") ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!title) return "Gib dem Kapitel einen Namen.";
  // Zusammenfassung je Strang: Felder „summary_branch_<Strang-ID>“, leere entfallen
  const perBranch: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    const m = /^summary_branch_([0-9a-f-]{36})$/i.exec(key);
    const text = typeof value === "string" ? value.trim().slice(0, 1500) : "";
    if (m && text && Object.keys(perBranch).length < 20) perBranch[m[1]] = text;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { data: post } = await supabase.from("story_posts").select("world_id").eq("id", storyPostId).maybeSingle();
  if (!post) return "Szene nicht gefunden.";
  const sceneDates = await readSceneDates(formData, post.world_id);
  if (sceneDates.error !== null) return sceneDates.error;
  const c = sceneDates.columns;

  const { error, count } = await supabase
    .from("story_entries")
    .update(
      {
        content: title,
        chapter_title: title,
        chapter_summary: summary || null,
        chapter_label: label || null,
        chapter_branch_summaries: Object.keys(perBranch).length > 0 ? perBranch : null,
        event_year: c.event_year,
        event_month: c.event_month,
        event_day: c.event_day,
      },
      { count: "exact" },
    )
    .eq("id", entryId)
    .eq("story_post_id", storyPostId)
    .eq("kind", "chapter");
  if (error) return error.message;
  if (!count) return "Keine Berechtigung dafür.";

  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/wiki/zeitleiste");
  revalidatePath("/wiki/kalender");
  return null;
}

// Neues Kapitel INNERHALB der Szene: am Ende (beforeEntryId null) oder unmittelbar vor einer Nachricht (nachträgliches Einteilen).
// Alle Mitspielenden dürfen das; Stelle und Rechte prüft die Datenbank (RPC insert_scene_chapter).
export async function insertChapter(storyPostId: string, beforeEntryId: string | null, formData: FormData): Promise<string | null> {
  const title = String(formData.get("title") ?? "").trim().slice(0, 100);
  const summary = String(formData.get("summary") ?? "").trim().slice(0, 1500);
  const label = String(formData.get("label") ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!title) return "Gib dem Kapitel einen Namen.";
  if (beforeEntryId !== null && !/^[0-9a-f-]{36}$/i.test(beforeEntryId)) return "Nachricht nicht gefunden.";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { data: post } = await supabase.from("story_posts").select("world_id").eq("id", storyPostId).maybeSingle();
  if (!post) return "Szene nicht gefunden.";
  const sceneDates = await readSceneDates(formData, post.world_id);
  if (sceneDates.error !== null) return sceneDates.error;
  const c = sceneDates.columns;

  const { error } = await supabase.rpc("insert_scene_chapter", {
    p_story_post_id: storyPostId,
    p_before_entry: beforeEntryId,
    p_title: title,
    p_label: label,
    p_summary: summary,
    p_year: c.event_year,
    p_month: c.event_month,
    p_day: c.event_day,
  });
  if (error) {
    const known = ["Keine Berechtigung", "Nachricht nicht gefunden", "Vor einem Kapitel kann kein weiteres beginnen", "Kein Charakter in dieser Welt", "Die Nachrichten liegen zeitlich zu dicht beieinander"];
    const reason = known.find((k) => error.message.includes(k));
    return reason ? `${reason}.` : "Das Kapitel konnte nicht angelegt werden.";
  }
  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/wiki/zeitleiste");
  revalidatePath("/wiki/kalender");
  return null;
}

// Ankündigung am Ende der Szene („Ein neuer Tag“): nur Überschrift und Beschreibung. Alle Mitspielenden dürfen das (RPC insert_scene_announcement).
export async function insertAnnouncement(storyPostId: string, formData: FormData): Promise<string | null> {
  const title = String(formData.get("title") ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  const text = String(formData.get("text") ?? "").trim().slice(0, 600);
  if (!title) return "Gib der Ankündigung eine Überschrift.";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { error } = await supabase.rpc("insert_scene_announcement", { p_story_post_id: storyPostId, p_title: title, p_text: text });
  if (error) {
    const known = ["Keine Berechtigung", "Kein Charakter in dieser Welt", "Szene nicht gefunden"];
    const reason = known.find((k) => error.message.includes(k));
    return reason ? `${reason}.` : "Die Ankündigung konnte nicht angelegt werden.";
  }
  revalidatePath(`/story/${storyPostId}`);
  return null;
}

// Ankündigung ändern: wer sie angelegt hat, die Autor:in der Szene und die Welt-Besitzer:in (Kapitel-Policies auf story_entries)
export async function updateAnnouncement(entryId: string, storyPostId: string, formData: FormData): Promise<string | null> {
  const title = String(formData.get("title") ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  const text = String(formData.get("text") ?? "").trim().slice(0, 600);
  if (!title) return "Gib der Ankündigung eine Überschrift.";
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("story_entries")
    .update({ content: title, chapter_title: title, chapter_summary: text || null }, { count: "exact" })
    .eq("id", entryId)
    .eq("story_post_id", storyPostId)
    .eq("kind", "chapter")
    .eq("is_announcement", true);
  if (error) return error.message;
  if (!count) return "Keine Berechtigung dafür.";
  revalidatePath(`/story/${storyPostId}`);
  return null;
}

// Name und Bezeichnung von Kapitel 1 (dem Szenenanfang); leer = „Anfang“
export async function setChapterOne(storyPostId: string, formData: FormData): Promise<string | null> {
  const title = String(formData.get("title") ?? "").trim().slice(0, 100);
  const label = String(formData.get("label") ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { error } = await supabase.rpc("set_scene_chapter_one", { p_story_post_id: storyPostId, p_title: title, p_label: label });
  if (error) return error.message.includes("Keine Berechtigung") ? "Keine Berechtigung dafür." : "Das konnte nicht gespeichert werden.";
  revalidatePath(`/story/${storyPostId}`);
  return null;
}

// Ältere Kapitel-Marke in einer Szene zur eigenen Szene machen (RPC chapter_to_scene): Name und Datum des Kapitels werden Titel und Datum der
// neuen Szene, die Beiträge nach der Marke ziehen um, die alte Szene wird abgeschlossen.
export async function chapterToScene(entryId: string, storyPostId: string): Promise<{ error: string } | { id: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };
  const { data: mark } = await supabase.from("story_entries").select("created_at").eq("id", entryId).maybeSingle();
  const { count: hidden } = await supabase
    .from("story_entries")
    .select("id", { count: "exact", head: true })
    .eq("story_post_id", storyPostId)
    .gte("created_at", mark?.created_at ?? "1970-01-01")
    .or("mask_id.not.is.null,roll_target_mask_id.not.is.null");
  if (hidden) return { error: "Ab diesem Kapitel gibt es verborgene Nachrichten. Sie lassen sich erst nach dem Enttarnen in eine eigene Szene verschieben." };
  const { data, error } = await supabase.rpc("chapter_to_scene", { p_entry: entryId });
  if (error || !data) return { error: error?.message === "Keine Berechtigung" ? "Das dürfen nur die Autor:in der Szene, die Schreibende des Kapitels und die Welt-Besitzer:in." : (error?.message ?? "Umwandeln hat nicht geklappt.") };
  revalidatePath("/story");
  revalidatePath(`/story/${storyPostId}`);
  revalidatePath(`/story/${data}`);
  revalidatePath("/wiki/zeitleiste");
  revalidatePath("/wiki/kalender");
  return { id: data as string };
}

// Die vorherige Szene (Kapitel-Verknüpfung) nachträglich ändern oder lösen (null). Das dürfen die Autor:in und die Welt-Besitzer:in.
export async function setPreviousScene(storyPostId: string, previousId: string | null): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";

  const { error, count } = await supabase
    .from("story_posts")
    .update({ previous_story_id: previousId }, { count: "exact" })
    .eq("id", storyPostId);
  if (error) return error.code === "23505" ? "Diese Szene hat schon eine Folgeszene." : error.message;
  if (!count) return "Keine Berechtigung dafür.";

  revalidatePath("/story");
  revalidatePath(`/story/${storyPostId}`);
  if (previousId) revalidatePath(`/story/${previousId}`);
  return null;
}

// Zusammenfassung einer Szene schreiben, ändern oder (leer) entfernen.
export async function setSceneRecap(storyPostId: string, text: string): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  // Formatierter Text: bereinigt speichern; ohne Inhalt (nur leere Absätze) wird die Zusammenfassung entfernt.
  const html = sanitizePostHtml(recapToHtml(text));
  if (html.length > 30000) return "Die Zusammenfassung ist zu lang.";
  const { error } = await supabase.rpc("set_scene_recap", { p_story_post_id: storyPostId, p_text: isEmptyRecap(html) ? "" : html });
  if (error) return error.message;
  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/story");
  return null;
}

// Zug manuell setzen ("Als Nächstes: …") oder freigeben (null).
export async function setStoryTurn(storyPostId: string, characterId: string | null): Promise<string | null> {
  const supabase = await createClient();
  const { error } = await setTurn(supabase, storyPostId, characterId);
  if (error) return error.message;
  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/story");
  return null;
}

// Absender der Erinnerung: wer in der Szene zuletzt von den eigenen Charakteren geschrieben hat; erst wenn noch keiner
// geschrieben hat, der gerade ausgewählte.
async function reminderWriter(supabase: SupabaseClient, storyPostId: string, userId: string, worldId: string): Promise<ReminderWriter> {
  const [{ data: recent }, own] = await Promise.all([
    supabase
      .from("story_entries")
      .select("kind, mask_id, branch_id, character:characters!story_entries_character_id_fkey(name, avatar_url, owner_id)")
      .eq("story_post_id", storyPostId)
      .order("created_at", { ascending: false })
      .limit(100)
      .returns<ReminderEntry[]>(),
    getOwnMasks(supabase, storyPostId),
  ]);
  const last = lastOwnWriter(recent ?? [], userId, own);
  if (last) return last;
  const actor = await getActiveCharacterInWorld(userId, worldId);
  const hidden = actor ? await getWriterMask(supabase, storyPostId, actor) : null;
  if (hidden) return { name: hidden.label, avatarUrl: null, branchId: null };
  const { data: writer } = actor ? await supabase.from("characters").select("name, avatar_url").eq("id", actor).maybeSingle() : { data: null };
  return { name: writer?.name ?? "Jemand", avatarUrl: writer?.avatar_url ?? null, branchId: null };
}

// Push-Erinnerung an die Person, die dran ist (höchstens alle 30 Minuten pro Szene).
export async function sendTurnReminder(storyPostId: string): Promise<{ ok: boolean; message: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Nicht angemeldet." };

  const { data: post } = await supabase
    .from("story_posts")
    .select("title, world_id, turn_character_id, turn_mask_id")
    .eq("id", storyPostId)
    .maybeSingle();
  if (post?.turn_mask_id) {
    const own = await getOwnMasks(supabase, storyPostId);
    if (own.some((m) => m.id === post.turn_mask_id)) return { ok: false, message: "Du bist selbst dran." };
    const { data: allowed } = await supabase.rpc("touch_turn_reminder", { p_story_post_id: storyPostId });
    if (!allowed) return { ok: false, message: "Du hast vor Kurzem schon erinnert. Warte ein bisschen." };
    const sender = await reminderWriter(supabase, storyPostId, user.id, post.world_id);
    await notifySceneMask(supabase, {
      maskId: post.turn_mask_id,
      type: "turn",
      actorName: sender.name,
      actorAvatarUrl: sender.avatarUrl,
      message: `wartet in „${post.title}“ auf dich`,
    });
    return { ok: true, message: "Erinnerung gesendet." };
  }
  if (!post?.turn_character_id) return { ok: false, message: "Gerade ist niemand dran." };

  const { data: target } = await supabase
    .from("characters")
    .select("owner_id, name")
    .eq("id", post.turn_character_id)
    .maybeSingle();
  if (!target) return { ok: false, message: "Charakter nicht gefunden." };
  if (target.owner_id === user.id) return { ok: false, message: "Du bist selbst dran." };

  const { data: allowed } = await supabase.rpc("touch_turn_reminder", { p_story_post_id: storyPostId });
  if (!allowed) return { ok: false, message: "Du hast vor Kurzem schon erinnert. Warte ein bisschen." };

  const sender = await reminderWriter(supabase, storyPostId, user.id, post.world_id);
  let where = `„${await sceneNotificationTitle(supabase, storyPostId, post.title)}“`;
  if (sender.branchId) {
    const { data: branch } = await supabase.from("scene_branches").select("name").eq("id", sender.branchId).maybeSingle<{ name: string }>();
    if (branch?.name) where += ` · „${branch.name}“`;
  }
  await createNotification(supabase, {
    userId: target.owner_id,
    type: "turn",
    actorName: sender.name,
    actorAvatarUrl: sender.avatarUrl,
    link: `/story/${storyPostId}?as=${post.turn_character_id}&ziel=ende&strang=${sender.branchId ?? "main"}`,
    message: `wartet in ${where} auf dich`,
    recipientName: target.name,
  });
  return { ok: true, message: `Erinnerung an ${target.name} gesendet.` };
}

// Hinweis an die Mitspielenden einer Szene mit frei geschriebenem Text, jederzeit (auch wenn die anderen schon weitergeschrieben haben).
// Empfänger:innen sind die Besitzer:innen der Charaktere, die in der Szene schreiben oder „mit dabei“ sind (ohne dich); `characterIds` grenzt das ein.
export async function sendSceneNotice(
  storyPostId: string,
  input: { text: string; characterIds?: string[] },
): Promise<{ ok: boolean; message: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Nicht angemeldet." };

  const text = cleanNoticeText(input.text);
  if (!text) return { ok: false, message: "Bitte einen Text eingeben." };

  const { data: post } = await supabase.from("story_posts").select("title, world_id, character_id").eq("id", storyPostId).maybeSingle();
  if (!post) return { ok: false, message: "Szene nicht gefunden." };
  const actorId = await getActiveCharacterInWorld(user.id, post.world_id);
  if (!actorId) return { ok: false, message: "Du brauchst einen Charakter in dieser Welt." };

  const picked = input.characterIds ?? [];
  const maskIds = picked.filter(isMaskKey).map(maskIdFromKey);
  const characterIds = picked.filter((id) => !isMaskKey(id));
  const byOwner = picked.length && !characterIds.length ? new Map<string, { id: string; name: string }[]>() : await sceneRecipients(supabase, storyPostId, post.character_id, user.id, characterIds);
  if (byOwner.size === 0 && maskIds.length === 0) return { ok: false, message: "Es gibt niemanden, der benachrichtigt werden kann." };

  // Drosselung; solange die Migration noch nicht eingespielt ist (Funktion fehlt), geht es ohne Drosselung durch
  const { data: allowed, error: limitError } = await supabase.rpc("touch_scene_notice", { p_story_post_id: storyPostId });
  if (!limitError && !allowed) return { ok: false, message: "Gerade eben wurde schon ein Hinweis gesendet. Kurz warten." };
  if (limitError && limitError.code !== "PGRST202") return { ok: false, message: limitError.message };

  const { data: actorRow } = await supabase.from("characters").select("name, avatar_url").eq("id", actorId).maybeSingle();
  const hidden = await getWriterMask(supabase, storyPostId, actorId);
  const actor = hidden ? { name: hidden.label, avatar_url: null } : actorRow;
  const title = await sceneNotificationTitle(supabase, storyPostId, post.title);
  const message = sceneNoticeMessage(title, text);

  await Promise.all(
    [...byOwner.entries()].map(([ownerId, chars]) =>
      createNotification(supabase, {
        userId: ownerId,
        type: "scene_notice",
        actorName: actor?.name ?? "Jemand",
        actorAvatarUrl: actor?.avatar_url ?? null,
        link: sceneNoticeLink(storyPostId, chars[0].id),
        message,
        recipientName: chars.map((c) => c.name).join(", "),
      }),
    ),
  );
  await Promise.all(
    maskIds.map((maskId) =>
      notifySceneMask(supabase, { maskId, type: "scene_notice", actorName: actor?.name ?? "Jemand", actorAvatarUrl: actor?.avatar_url ?? null, message }),
    ),
  );
  const count = byOwner.size + maskIds.length;
  return { ok: true, message: count === 1 ? "Hinweis gesendet." : `Hinweis an ${count} Empfänger gesendet.` };
}

// Hintergrundbild einer Szene (wie Ort/Zeit: alle Mitspielenden der Welt, RPC set_scene_ambience). Musik steht in scene_tracks.
export async function updateSceneAmbience(storyPostId: string, imageUrl: string): Promise<string | null> {
  const image = imageUrl.trim();
  const music = "";
  if (image && !image.startsWith(`${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""}/storage/`)) return "Dieses Bild kann nicht verwendet werden.";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { error } = await supabase.rpc("set_scene_ambience", { p_story_post_id: storyPostId, p_image: image, p_music: music });
  if (error) return error.message === "Keine Berechtigung" ? "Das dürfen nur Mitspielende dieser Welt (bei geheimen Szenen nur, wer sie sehen darf)." : error.message;
  revalidatePath(`/story/${storyPostId}`);
  return null;
}

// Musikliste einer Szene: Titel hinzufügen (alle Mitspielenden, RPC add_scene_track) und entfernen (RLS: wer ihn hinzugefügt hat, Autor:in, Welt-Admins)
export async function addSceneTrack(storyPostId: string, url: string, title: string): Promise<string | null> {
  const link = url.trim();
  if (!parseMusicLink(link)) return "Bitte einen Link zu YouTube, Spotify, SoundCloud oder einer Audiodatei (mp3, ogg, wav, m4a) angeben.";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  // Ohne eigenen Namen den Titel bei Spotify/YouTube/SoundCloud nachschlagen (damit „hört gerade …“ etwas Lesbares zeigt)
  const typed = title.replace(/\s+/g, " ").trim().slice(0, 80);
  const name = typed || (await fetchTrackTitle(link)) || "";
  const { error } = await supabase.rpc("add_scene_track", { p_story_post_id: storyPostId, p_url: link, p_title: name });
  if (error) {
    if (error.message === "Keine Berechtigung") return "Das dürfen nur Mitspielende dieser Welt (bei geheimen Szenen nur, wer sie sehen darf).";
    if (error.message === "Zu viele Titel") return "Mehr als 30 Titel pro Szene gehen nicht.";
    return error.message;
  }
  revalidatePath(`/story/${storyPostId}`);
  return null;
}

export async function removeSceneTrack(trackId: string, storyPostId: string): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { error, count } = await supabase.from("scene_tracks").delete({ count: "exact" }).eq("id", trackId);
  if (error) return error.message;
  if (!count) return "Den Titel darf nur entfernen, wer ihn hinzugefügt hat, die Autor:in der Szene oder ein Admin.";
  revalidatePath(`/story/${storyPostId}`);
  return null;
}

export async function updateStoryMeta(
  storyPostId: string,
  location: string,
  inWorldTime: string,
  dateForm: FormData,
): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";

  const { data: post } = await supabase.from("story_posts").select("world_id").eq("id", storyPostId).maybeSingle();
  if (!post) return "Szene nicht gefunden.";
  const sceneDates = await readSceneDates(dateForm, post.world_id);
  if (sceneDates.error !== null) return sceneDates.error;

  const trimmedLocation = await canonicalPlaceName(supabase, post.world_id, location.trim().slice(0, 80) || null);
  const c = sceneDates.columns;
  // Ort, Zeit, Datum und Kurzbeschreibung dürfen alle ändern, die in der Welt mitspielen (RPC set_scene_meta)
  const { error } = await supabase.rpc("set_scene_meta", {
    p_story_post_id: storyPostId,
    p_location: trimmedLocation ?? "",
    p_in_world_time: inWorldTime.trim().slice(0, 80),
    p_short_summary: String(dateForm.get("short_summary") ?? "").replace(/\s+/g, " ").trim().slice(0, 300),
    p_year: c.event_year,
    p_month: c.event_month,
    p_day: c.event_day,
    p_end_year: c.event_end_year,
    p_end_month: c.event_end_month,
    p_end_day: c.event_end_day,
  });
  if (error) return error.message === "Keine Berechtigung" ? "Das dürfen nur Mitspielende dieser Welt (bei geheimen Szenen nur, wer sie sehen darf)." : error.message;

  if (trimmedLocation) await ensureLocationWikiPage(supabase, post.world_id, user.id, trimmedLocation);

  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/story");
  revalidatePath("/wiki");
  revalidatePath("/wiki/zeitleiste");
  revalidatePath("/wiki/kalender");
  return null;
}

// „Noch ohne Tag“ im Kalender: nur den Tag setzen, alles andere an Szene oder Kapitel bleibt. chapterId null = die Szene.
export async function setDayFromCalendar(storyPostId: string, chapterId: string | null, formData: FormData): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { data: post } = await supabase
    .from("story_posts")
    .select("world_id, location, in_world_time, short_summary")
    .eq("id", storyPostId)
    .maybeSingle();
  if (!post) return "Szene nicht gefunden.";
  const sceneDates = await readSceneDates(formData, post.world_id);
  if (sceneDates.error !== null) return sceneDates.error;
  const c = sceneDates.columns;
  if (c.event_year == null) return "Bitte einen Tag wählen.";

  if (chapterId) {
    const { error, count } = await supabase
      .from("story_entries")
      .update({ event_year: c.event_year, event_month: c.event_month, event_day: c.event_day }, { count: "exact" })
      .eq("id", chapterId)
      .eq("story_post_id", storyPostId)
      .eq("kind", "chapter");
    if (error) return error.message;
    if (!count) return "Keine Berechtigung dafür.";
  } else {
    const { error } = await supabase.rpc("set_scene_meta", {
      p_story_post_id: storyPostId,
      p_location: post.location ?? "",
      p_in_world_time: post.in_world_time ?? "",
      p_short_summary: post.short_summary ?? "",
      p_year: c.event_year,
      p_month: c.event_month,
      p_day: c.event_day,
      p_end_year: null,
      p_end_month: null,
      p_end_day: null,
    });
    if (error) return error.message === "Keine Berechtigung" ? "Das dürfen nur Mitspielende dieser Welt." : "Das konnte nicht gespeichert werden.";
  }

  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/story");
  revalidatePath("/wiki/zeitleiste");
  revalidatePath("/wiki/kalender");
  return null;
}

// Titel, Text und Erzähler-Modus der eigenen Szene ändern (RLS: nur Autor:in bzw. Welt-Besitzer:in).
export async function updateStoryPost(
  storyPostId: string,
  _prevState: string | null,
  formData: FormData,
) {
  const title = String(formData.get("title") ?? "").trim();
  const content = sanitizePostHtml(String(formData.get("content") ?? "").trim());
  const hasContent = stripHtml(content).length > 0 || content.includes("<img");
  if (!title || !hasContent) return "Titel und Inhalt dürfen nicht leer sein.";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";

  const { error, count } = await supabase
    .from("story_posts")
    .update(
      {
        title,
        content,
        tags: extractHashtags(`${title} ${stripHtml(content)}`),
        narrator: formData.get("narrator") === "on",
      },
      { count: "exact" },
    )
    .eq("id", storyPostId);

  if (error) return error.message;
  if (!count) return "Nur die Autor:in kann die Szene bearbeiten.";

  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/story");
  return null;
}

export async function deleteStoryPost(storyPostId: string): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";

  const { error, count } = await supabase.from("story_posts").delete({ count: "exact" }).eq("id", storyPostId);
  if (error) return error.message;
  if (!count) return "Nur die Autor:in kann die Szene löschen.";

  revalidatePath("/story");
  redirect("/story");
}

export async function updateStoryEntry(
  entryId: string,
  storyPostId: string,
  _prevState: string | null,
  formData: FormData,
) {
  const isBundle = typeof formData.get("segments") === "string" && formData.get("segments") !== "";
  const rawContent = String(formData.get("content") ?? "").trim();
  let content = sanitizePostHtml(rawContent);
  if (!isBundle && !stripHtml(content)) return "Text darf nicht leer sein.";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";

  // Gebündelte Nachricht bearbeiten: Abschnitte neu zusammensetzen
  let onlyNarration = false;
  if (isBundle) {
    const { data: entryRow } = await supabase
      .from("story_entries")
      .select("content, character_id, mask_id, story_posts(world_id)")
      .eq("id", entryId)
      .maybeSingle<{ content: string; character_id: string | null; mask_id: string | null; story_posts: { world_id: string } | null }>();
    if (!entryRow?.story_posts?.world_id) return "Nachricht nicht gefunden.";
    const openIds = new Set([...segmentCharacterIds(entryRow.content), ...(entryRow.character_id ? [entryRow.character_id] : [])]);
    const prepared = await prepareNarratorRows(supabase, user.id, entryRow.story_posts.world_id, formData);
    if ("error" in prepared) return prepared.error;
    const bundle = await bundleFromForm(formData, user.id, entryRow.story_posts.world_id, await getOwnMasks(supabase, storyPostId), openIds, { maskId: entryRow.mask_id, characterId: entryRow.character_id }, prepared.npcs);
    if (!bundle) return "Text darf nicht leer sein.";
    if ("error" in bundle) return bundle.error;
    content = bundle.content;
    onlyNarration = bundle.firstId === null;
  }

  const { error } = await supabase
    .from("story_entries")
    .update({ content, updated_at: new Date().toISOString(), ...(onlyNarration ? { kind: "narrator" } : {}), ...(formData.has("branch_id") ? { branch_id: branchIdFrom(formData) } : {}) })
    .eq("id", entryId);

  if (error) return error.message;

  revalidatePath(`/story/${storyPostId}`);
  return null;
}

// Einzelne Nachricht als Spoiler markieren oder die Marke entfernen (wer die Nachricht bearbeiten darf, per RLS).
export async function setEntrySpoiler(entryId: string, storyPostId: string, value: boolean): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { error, count } = await supabase.from("story_entries").update({ is_spoiler: value }, { count: "exact" }).eq("id", entryId);
  if (error) return error.message;
  if (!count) return "Keine Berechtigung dafür.";
  revalidatePath(`/story/${storyPostId}`);
  return null;
}

export async function deleteStoryEntry(entryId: string, storyPostId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";

  const { error, count } = await supabase
    .from("story_entries")
    .delete({ count: "exact" })
    .eq("id", entryId);

  if (error) return error.message;
  if (!count) return "Eintrag konnte nicht gelöscht werden.";

  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/story/wuerfe");
  return null;
}

const ALLOWED_DICE = [4, 6, 8, 10, 12, 20, 100];

// success: Ergebnis der Probe (null = freier Wurf ohne Wert); fehlt bei Fehlern
// entryId: der neue Eintrag, dorthin springt die Szene nach dem Würfeln
export type DiceRollState = { error: string | null; luckRemaining: number | null; success?: boolean | null; entryId?: string };

type RollParams = {
  characterId: string;
  label: string;
  statName: string | null;
  value: number | null;
  bonus: number;
  die: number;
  targetCharacterId: string | null;
  branchId?: string | null;
  // Angriff mit einem Kampftalent auf einen Charakter (lib/combat.ts): wolf = in Wolfsgestalt, stake = Pflock oder Feuer,
  // threat = vom Ziel per Jagdgesicht bedroht
  combat?: CombatInfo | null;
  // Häkchen im Formular: Pflock oder Feuer (Waffenkampf), Jagdgesicht (Charisma des Blutadels)
  special?: RollSpecial | null;
};
type CombatInfo = { targetId: string; wolf: boolean; stake: boolean; threat: boolean; againstMaster: boolean };

// Wurde ein Wert aus dem Charakterbogen übernommen (statName), zählt immer der Bogen des schreibenden Charakters,
// nie ein Wert aus dem Browser (zum Beispiel vom zuvor gewählten Charakter). null = Charakter hat keinen ChaBo (alter Bogen-Link), dann gilt der Wert aus dem Formular.
async function sheetStatValue(supabase: SupabaseClient, worldId: string, characterId: string, statName: string): Promise<{ value: number } | { error: string } | null> {
  // Zauber: der Wert des Zweigs aus dem Bogen der Hexe
  if (isSpellStat(statName)) {
    const magic = await loadMagicSheet(supabase, characterId);
    const spell = magic ? spellRoll(magic, statName) : null;
    return spell ? { value: spell.value } : { error: `„${statName}“ steht nicht im Charakterbogen dieses Charakters.` };
  }
  const { data: sheet } = await supabase.from("character_sheets").select("data").eq("character_id", characterId).maybeSingle<{ data: unknown }>();
  if (!sheet) return null;
  const { data: world } = await supabase.from("worlds").select("talent_config").eq("id", worldId).maybeSingle<{ talent_config: unknown }>();
  const options = getStatOptions(normalizeSheet(sheet.data, world?.talent_config ? parseTalentConfig(world.talent_config) : undefined));
  const option = options.find((o) => o.name === statName);
  if (!option) return { error: `„${statName}“ steht nicht im Charakterbogen dieses Charakters.` };
  return { value: option.value };
}

// Was die Zustände des Charakters an dieser Probe ändern (je nach Attribut oder Talent), samt Text für den Eintrag
async function conditionEffect(supabase: SupabaseClient, characterId: string, statName: string | null, spellAttrs: string[] | null = null): Promise<{ text: string | null; modifier: number }> {
  const { data: rows } = await supabase.from("character_conditions").select("condition_id, level").eq("character_id", characterId).returns<StoredCondition[]>();
  if (!rows?.length) return { text: null, modifier: 0 };
  let attrs = spellAttrs ?? attrsForStat(statName, DEFAULT_TALENTS);
  if (statName && !spellAttrs) {
    // Welten können eigene Talente haben
    const { data: character } = await supabase.from("characters").select("worlds(talent_config)").eq("id", characterId).maybeSingle<{ worlds: { talent_config: unknown } | null }>();
    const config = character?.worlds?.talent_config;
    if (config) attrs = attrsForStat(statName, parseTalentConfig(config));
  }
  const { data: sheet } = await supabase.from("character_sheets").select("data").eq("character_id", characterId).maybeSingle<{ data: unknown }>();
  return { text: conditionText(rows), modifier: rollModifier(rows, attrs, natureStateOf(sheet?.data)) };
}

// Bogen einer Hexe (Natur mit Magie) mit den Naturen der Welt; null, wenn es keinen Bogen gibt oder der Charakter nicht zaubern kann
async function loadMagicSheet(supabase: SupabaseClient, characterId: string): Promise<SheetData | null> {
  const { data: sheet } = await supabase.from("character_sheets").select("data").eq("character_id", characterId).maybeSingle<{ data: unknown }>();
  if (!sheet) return null;
  const natures = await getCharacterNatures(characterId);
  const data = normalizeSheet(sheet.data, undefined, natures);
  return natureHasMagic(natures, data.race) ? data : null;
}

// Was Magie an einer Probe ändert: beim Zauber die Erschwernis (Stufe und Erfahrung), bei jeder anderen Probe „ausgelaugt“ (0 Kraft)
type MagicEffect = { modifier: number; text: string | null; spellAttrs: string[] | null; cost: number; max: number; price: boolean; level: number; branch: string };
const NO_MAGIC: MagicEffect = { modifier: 0, text: null, spellAttrs: null, cost: 0, max: 0, price: false, level: 0, branch: "" };
async function magicEffect(supabase: SupabaseClient, characterId: string, statName: string | null): Promise<MagicEffect> {
  const magic = await loadMagicSheet(supabase, characterId);
  if (!magic) return NO_MAGIC;
  if (isSpellStat(statName)) {
    const spell = spellRoll(magic, statName);
    return spell ? { modifier: spell.penalty, text: `Stufe ${spell.spell.level}`, spellAttrs: spell.attrs, cost: spell.cost, max: spell.max, price: spell.price, level: spell.spell.level, branch: spell.spell.branch } : NO_MAGIC;
  }
  const modifier = exhaustedModifier(magic);
  return modifier ? { ...NO_MAGIC, modifier, text: "ausgelaugt" } : NO_MAGIC;
}

// Magiekraft abziehen (nach einem Zauberwurf). Der Bogen wird nur um die verbrauchte Kraft ergänzt, alles andere bleibt, wie es ist.
async function spendMagic(supabase: SupabaseClient, characterId: string, cost: number, max: number) {
  const { data: sheet } = await supabase.from("character_sheets").select("data").eq("character_id", characterId).maybeSingle<{ data: unknown }>();
  if (!sheet || !sheet.data || typeof sheet.data !== "object") return;
  const raw = sheet.data as Record<string, unknown>;
  const magic = normalizeMagic(raw.magic);
  const { error } = await supabase
    .from("character_sheets")
    .update({ data: { ...raw, magic: { ...magic, used: Math.min(max, magic.used + cost) } }, updated_at: new Date().toISOString() })
    .eq("character_id", characterId);
  if (error) return;
  revalidatePath(`/characters/${characterId}`);
  revalidatePath(`/characters/${characterId}/chabo`);
}

// Für die Anzeige im Würfeln-Formular, bevor überhaupt gewürfelt wurde.
export async function getLuckPointsRemaining(
  storyPostId: string,
  characterId: string,
  luckMax: number,
): Promise<number | null> {
  if (!Number.isFinite(luckMax) || luckMax < 0 || luckMax > 99) return null;
  const supabase = await createClient();
  return getLuckRemaining(supabase, storyPostId, characterId, luckMax);
}

// Ziel eines Wurfs: ein verborgenes Profil („mask:…“ oder ein eigener verborgener Charakter) oder ein Charakter der Welt
async function resolveRollTarget(
  supabase: SupabaseClient,
  storyPostId: string,
  worldId: string,
  raw: string,
): Promise<{ characterId: string | null; maskId: string | null; name: string; ownerId: string | null } | null> {
  const own = (await getOwnMasks(supabase, storyPostId)).find((m) => m.characterId === raw || maskKey(m.id) === raw);
  if (own) return { characterId: null, maskId: own.id, name: own.label, ownerId: null };
  if (isMaskKey(raw)) {
    const { data } = await supabase.from("scene_masks").select("id, label").eq("id", maskIdFromKey(raw)).eq("story_post_id", storyPostId).maybeSingle();
    return data ? { characterId: null, maskId: data.id, name: data.label, ownerId: null } : null;
  }
  const { data } = await supabase.from("characters").select("world_id, owner_id, name").eq("id", raw).maybeSingle<{ world_id: string; owner_id: string; name: string }>();
  return data && data.world_id === worldId ? { characterId: raw, maskId: null, name: data.name, ownerId: data.owner_id } : null;
}

// Meldung an die Person, auf deren Charakter oder Profil gewürfelt wurde
async function notifyRollTarget(
  supabase: SupabaseClient,
  storyPostId: string,
  target: { maskId: string | null; name: string; ownerId: string | null },
  actor: { name: string; avatar_url: string | null } | null,
  message: string,
) {
  if (target.maskId) {
    await notifySceneMask(supabase, { maskId: target.maskId, type: "roll", actorName: actor?.name ?? "Jemand", actorAvatarUrl: actor?.avatar_url ?? null, message });
    return;
  }
  if (!target.ownerId) return;
  await createNotification(supabase, {
    userId: target.ownerId,
    type: "roll",
    actorName: actor?.name ?? "Jemand",
    actorAvatarUrl: actor?.avatar_url ?? null,
    link: `/story/${storyPostId}`,
    recipientName: target.name,
    message,
  });
}

// ---- Kampf (lib/combat.ts, docs/vorschlag-bloodlines.md) ----

// Stufe eines Zustands am Charakter (null = hat ihn nicht)
async function conditionLevel(supabase: SupabaseClient, characterId: string, conditionId: string): Promise<string | null> {
  const { data } = await supabase.from("character_conditions").select("level").eq("character_id", characterId).eq("condition_id", conditionId).maybeSingle<{ level: string }>();
  return data?.level ?? null;
}

async function raceOf(supabase: SupabaseClient, characterId: string): Promise<string> {
  const { data } = await supabase.from("character_sheets").select("data").eq("character_id", characterId).maybeSingle<{ data: unknown }>();
  return natureStateOf(data?.data).race;
}

// Natur, Rang und Meister aus dem Bogen (Kampfmacht)
async function natureOf(supabase: SupabaseClient, characterId: string): Promise<{ race: string; rank: string; status: string; master: string; bound: number }> {
  const [{ data }, { count }] = await Promise.all([
    supabase.from("character_sheets").select("data").eq("character_id", characterId).maybeSingle<{ data: unknown }>(),
    supabase.from("character_sheets").select("character_id", { count: "exact", head: true }).eq("data->>natureMaster", characterId).eq("data->>race", "blgeb"),
  ]);
  const state = natureStateOf(data?.data);
  const raw = (data?.data as { natureMaster?: unknown } | null)?.natureMaster;
  const master = typeof raw === "string" ? raw : "";
  // Die Macht des Meisters folgt aus seinem Rang im Blutadel (außer bei Abtrünnigen)
  let rank = state.rank;
  if (state.race === "blgeb" && master && rank !== "abtruennig") {
    const { data: sheet } = await supabase.from("character_sheets").select("data").eq("character_id", master).maybeSingle<{ data: unknown }>();
    const of = natureStateOf(sheet?.data);
    if (of.race === "bladel") rank = masterPower(of.rank);
  }
  return { race: state.race, rank, status: state.status, master, bound: count ?? 0 };
}

async function characterName(supabase: SupabaseClient, characterId: string): Promise<{ name: string; owner_id: string | null; avatar_url: string | null }> {
  const { data } = await supabase.from("characters").select("name, owner_id, avatar_url").eq("id", characterId).maybeSingle<{ name: string; owner_id: string | null; avatar_url: string | null }>();
  return data ?? { name: "Jemand", owner_id: null, avatar_url: null };
}

// Folgen-Text der Datenbank: beim Trinken steht dabei, wer trinkt
const namedDrinker = (text: string, attackerName: string) => text.replace(/(^|; )trinkt:/, `$1${attackerName} trinkt:`);

const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Kampfunfähig: nur noch Würfe auf Selbstbeherrschung
async function knockedOutError(supabase: SupabaseClient, characterId: string, statName: string | null): Promise<string | null> {
  if (statName === "Selbstbeherrschung") return null;
  return (await conditionLevel(supabase, characterId, KNOCKED_OUT)) ? "Dein Charakter ist kampfunfähig: Würfe gehen nur noch auf Selbstbeherrschung." : null;
}

// Angriff vorbereiten: nur mit Kampftalent gegen einen (nicht verborgenen) anderen Charakter. null = kein Angriff, sondern ein normaler Wurf.
async function prepareAttack(
  supabase: SupabaseClient,
  storyPostId: string,
  worldId: string,
  characterId: string,
  statName: string | null,
  targetRaw: string | null,
  special: RollSpecial | null = null,
): Promise<{ error: string } | { combat: CombatInfo } | null> {
  if (!isAttackTalent(statName)) return null;
  // Ein Angriff trifft immer einen anderen Charakter der Welt (keine Maske, nicht sich selbst)
  const noTarget = { error: "Ein Angriff braucht ein Ziel: Wähle bei „Wen trifft der Angriff?“ einen Charakter." };
  if (!targetRaw || isMaskKey(targetRaw) || targetRaw === characterId) return noTarget;
  const [{ data: target }, targetDown, [{ data: retreat }, { data: ownAttack }], resting, attacker, { data: wolf }, { count: threats }] = await Promise.all([
    supabase.from("characters").select("id, name, world_id").eq("id", targetRaw).maybeSingle<{ id: string; name: string; world_id: string }>(),
    conditionLevel(supabase, targetRaw, KNOCKED_OUT),
    // Nach einem Rückzug ist der Kampf vorbei, bis der Charakter selbst wieder angreift
    Promise.all([
      supabase.from("story_entries").select("created_at").eq("story_post_id", storyPostId).eq("character_id", targetRaw).eq("combat_kind", "retreat").order("created_at", { ascending: false }).limit(1).maybeSingle<{ created_at: string }>(),
      supabase.from("combat_attacks").select("created_at").eq("story_post_id", storyPostId).eq("attacker_id", targetRaw).order("created_at", { ascending: false }).limit(1).maybeSingle<{ created_at: string }>(),
    ]),
    openRest(supabase, characterId),
    natureOf(supabase, characterId),
    supabase.from("character_conditions").select("created_at").eq("character_id", characterId).eq("condition_id", WOLF_FORM).maybeSingle<{ created_at: string }>(),
    supabase.from("combat_threats").select("id", { count: "exact", head: true }).eq("story_post_id", storyPostId).eq("source_id", targetRaw).eq("target_id", characterId),
  ]);
  if (!target || target.world_id !== worldId) return noTarget;
  if (targetDown) return { error: `${target.name} ist kampfunfähig.` };
  if (retreat && (!ownAttack || ownAttack.created_at < retreat.created_at)) return { error: `${target.name} hat sich aus dem Kampf zurückgezogen.` };
  if (resting) return { error: "Dein Charakter erholt sich gerade und kann nicht angreifen." };
  const attackerRace = attacker.race;
  if (statName === "Biss" && !canBite(attackerRace)) return { error: "Beißen können nur Vampire, Lykanthropen und Hybride." };
  // Wolfsgestalt: keine Waffen; bei „Erste Verwandlungen“ erst nach einer geschriebenen Nachricht angreifen
  if (wolf && statName === STAKE_TALENT) return { error: "In Wolfsgestalt gehen keine Waffen." };
  if (wolf) {
    const pause = wolfPause(attackerRace, attacker.status);
    if (pause > 0) {
      const { count } = await supabase
        .from("story_entries")
        .select("id", { count: "exact", head: true })
        .eq("story_post_id", storyPostId)
        .gt("created_at", wolf.created_at)
        .is("roll_label", null)
        .is("combat_kind", null)
        .or("kind.is.null,kind.neq.chapter");
      if ((count ?? 0) < pause) return { error: "Die erste Verwandlung braucht Zeit: Angreifen geht erst nach der nächsten geschriebenen Nachricht in der Szene." };
    }
  }
  return {
    combat: { targetId: target.id, wolf: !!wolf, stake: special === "pflock" && statName === STAKE_TALENT, threat: (threats ?? 0) > 0, againstMaster: isBound(attackerRace) && attacker.master === target.id },
  };
}

// Rune und Drohung enden mit dem nächsten eigenen geschriebenen Beitrag
async function endUntilNextPost(supabase: SupabaseClient, storyPostId: string, characterIds: string[]) {
  const ids = characterIds.filter(Boolean);
  if (!ids.length) return;
  await Promise.all([
    supabase.from("character_conditions").delete().in("character_id", ids).eq("condition_id", RUNE),
    supabase.from("combat_threats").delete().eq("story_post_id", storyPostId).in("target_id", ids),
  ]);
}

// Rune: der Meister macht alle Würfe seines Gebundenen schwerer, bis dieser wieder einen Beitrag schreibt
export async function activateRune(storyPostId: string, boundId: string): Promise<{ error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };
  const { data: master, error: rpcError } = await supabase.rpc("combat_activate_rune", { p_story: storyPostId, p_bound: boundId });
  if (rpcError || !master) return { error: rpcError?.message ?? "Die Rune ließ sich nicht aktivieren." };
  const bound = await characterName(supabase, boundId);
  await supabase.from("story_entries").insert({
    story_post_id: storyPostId,
    character_id: master as string,
    content: `<p><em>aktiviert die Rune von ${escapeHtml(bound.name)}: alle Würfe um 2 schwerer (im Kampf um 10) bis zum nächsten eigenen Beitrag.</em></p>`,
    combat_kind: "rune",
  });
  if (bound.owner_id && bound.owner_id !== user.id) {
    const me = await characterName(supabase, master as string);
    await createNotification(supabase, {
      userId: bound.owner_id,
      type: "roll",
      actorName: me.name,
      actorAvatarUrl: me.avatar_url,
      link: `/story/${storyPostId}`,
      recipientName: bound.name,
      message: "hat deine Rune aktiviert (alle Würfe −2 bis zu deinem nächsten Beitrag)",
    });
  }
  revalidatePath(`/story/${storyPostId}`);
  return { error: null };
}

type AttackRow = { entry_id: string; story_post_id: string; attacker_id: string; target_id: string; talent: string; margin: number; stages: number; status: string; created_at: string };

async function loadAttack(supabase: SupabaseClient, entryId: string): Promise<AttackRow | null> {
  const { data } = await supabase.from("combat_attacks").select("*").eq("entry_id", entryId).maybeSingle<AttackRow>();
  return data;
}

async function ownsCharacter(supabase: SupabaseClient, userId: string, characterId: string): Promise<boolean> {
  const { data } = await supabase.from("characters").select("id").eq("id", characterId).eq("owner_id", userId).is("deleted_at", null).is("died_at", null).maybeSingle();
  return !!data;
}

// Laufende Erholung des Charakters (höchstens eine), samt Szene
async function openRest(supabase: SupabaseClient, characterId: string): Promise<{ id: string; story_post_id: string } | null> {
  const { data } = await supabase.from("combat_rests").select("id, story_post_id").eq("character_id", characterId).eq("status", "open").maybeSingle<{ id: string; story_post_id: string }>();
  return data;
}

// Erholen: der Charakter setzt in dieser Szene ein paar Nachrichten aus, danach würfelt die Datenbank auf Konstitution (combat_finish_rests)
export async function startRest(storyPostId: string, characterId: string): Promise<{ error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };
  if (!(await ownsCharacter(supabase, user.id, characterId))) return { error: "Nur für eigene Charaktere." };
  const [wounded, knocked] = await Promise.all([conditionLevel(supabase, characterId, WOUNDED), conditionLevel(supabase, characterId, KNOCKED_OUT)]);
  if (!wounded && !knocked) return { error: "Erholen geht nur, wenn der Charakter verletzt ist." };
  if (await openRest(supabase, characterId)) return { error: "Dein Charakter erholt sich schon." };
  const { data: scene } = await supabase.from("story_posts").select("world_id").eq("id", storyPostId).maybeSingle<{ world_id: string }>();
  if (!scene) return { error: "Szene nicht gefunden." };
  const fromSheet = await sheetStatValue(supabase, scene.world_id, characterId, "Konstitution");
  if (!fromSheet || "error" in fromSheet) return { error: "Konstitution steht nicht im Charakterbogen." };
  const race = await raceOf(supabase, characterId);
  const cond = await conditionEffect(supabase, characterId, "Konstitution");
  const target = Math.max(1, effectiveRollValue(fromSheet.value, restBonus(race, await conditionLevel(supabase, characterId, "blutdurst")) + cond.modifier, 20));
  const needed = restRule(race).needed;
  const { error: restError } = await supabase.from("combat_rests").insert({ story_post_id: storyPostId, character_id: characterId, needed, target });
  if (restError) return { error: restError.message.includes("combat_rests_one_open") ? "Dein Charakter erholt sich schon." : restError.message };
  const { error } = await supabase.from("story_entries").insert({
    story_post_id: storyPostId,
    character_id: characterId,
    content: `<p><em>erholt sich (${needed} ${needed === 1 ? "Nachricht" : "Nachrichten"}, danach Erholungswurf auf Konstitution ${target}).</em></p>`,
    combat_kind: "rest",
  });
  if (error) return { error: error.message };
  revalidatePath(`/story/${storyPostId}`);
  return { error: null };
}

// Werte eines Charakters für den Kampf: Talente und Körperkraft aus dem Bogen, Wesen, Rang und Gebundene
async function loadFighter(supabase: SupabaseClient, worldId: string, characterId: string): Promise<{ fighter: Fighter; talent: (name: string) => number }> {
  const [{ data: sheet }, { data: world }, nature] = await Promise.all([
    supabase.from("character_sheets").select("data").eq("character_id", characterId).maybeSingle<{ data: unknown }>(),
    supabase.from("worlds").select("talent_config").eq("id", worldId).maybeSingle<{ talent_config: unknown }>(),
    natureOf(supabase, characterId),
  ]);
  const data = sheet ? normalizeSheet(sheet.data, world?.talent_config ? parseTalentConfig(world.talent_config) : undefined) : null;
  const totals = data ? new Map(talentRows(data).map((t) => [t.slug, t.total])) : new Map<string, number | null>();
  return {
    fighter: { race: nature.race, status: nature.status, rank: nature.rank, bound: nature.bound, strength: data ? (attrRows(data).find((r) => r.code === "KK")?.total ?? null) : null },
    talent: (name) => totals.get(talentSlug(name)) ?? 0,
  };
}

// Abwehr und Härte eines Ziels (Zustände fünffach eingerechnet)
async function defenseAgainst(supabase: SupabaseClient, worldId: string, targetId: string): Promise<{ defense: number; hardness: number; race: string }> {
  const [{ fighter, talent }, cond] = await Promise.all([loadFighter(supabase, worldId, targetId), conditionEffect(supabase, targetId, DODGE_TALENT)]);
  return { defense: defenseValue(talent(DODGE_TALENT), fighter).total + cond.modifier * COMBAT_FACTOR, hardness: hardnessOf(fighter), race: fighter.race };
}

// Alles, was zum Angriffswert dazukommt, mit Text für den Eintrag
async function attackModifiers(supabase: SupabaseClient, characterId: string, statName: string, combat: CombatInfo | null, targetRace: string) {
  const [cond, magic] = await Promise.all([conditionEffect(supabase, characterId, statName), magicEffect(supabase, characterId, statName)]);
  const wolf = combat?.wolf && WOLF_TALENTS.includes(statName) ? WOLF_ATTACK_BONUS : 0;
  const threat = combat?.threat ? THREAT_PENALTY : 0;
  const master = combat?.againstMaster ? AGAINST_MASTER : 0;
  const stake = !!combat?.stake && isVampire(targetRace);
  const texts = [
    cond.text,
    magic.text,
    wolf ? `Angriff in Wolfsgestalt ${formatModifier(wolf)}` : null,
    threat ? `Jagdgesicht ${formatModifier(threat)}` : null,
    master ? `gegen den eigenen Meister ${formatModifier(master)}` : null,
    stake ? `Pflock oder Feuer ${formatModifier(STAKE_BONUS)}` : null,
  ];
  return { modifier: (cond.modifier + magic.modifier) * COMBAT_FACTOR + wolf + threat + master + (stake ? STAKE_BONUS : 0), text: texts.filter(Boolean).join(", ") || null, stake, wolf: wolf > 0 };
}

// Stand von „Verletzt“ vor einem Treffer, für den Glückspunkt: 0 bis 4, +10 wenn schon kampfunfähig, +20 wenn der Glückspunkt genutzt ist
const woundStep = (level: string | null): number => (level ? WOUND_LEVELS.indexOf(level as (typeof WOUND_LEVELS)[number]) + 1 : 0);

const woundText = (wound: { level: string | null; knockedOut: boolean }) => (wound.knockedOut ? "kampfunfähig" : `Verletzt ${WOUND_LABELS[wound.level ?? "leicht"].toLowerCase()}`);

// Angriff: nur wer angreift, würfelt (W100 + Angriff gegen Abwehr, abzüglich Härte); der Treffer steht sofort fest
async function performAttack(
  supabase: SupabaseClient,
  userId: string,
  storyPostId: string,
  params: RollParams,
  combat: CombatInfo,
  luckRemaining: number | null,
  spentLuck: boolean,
): Promise<DiceRollState> {
  const { characterId, label, branchId } = params;
  const statName = params.statName as string;
  const mask = await getWriterMask(supabase, storyPostId, characterId);
  if (await isRateLimited(supabase, "story_entries", mask ? "mask_id" : "character_id", mask?.id ?? characterId, 10, 15)) {
    return { error: "Zu viele Würfe in kurzer Zeit. Kurz warten und nochmal versuchen.", luckRemaining: null };
  }
  const { data: scene } = await supabase.from("story_posts").select("world_id").eq("id", storyPostId).maybeSingle<{ world_id: string }>();
  const target = scene ? await resolveRollTarget(supabase, storyPostId, scene.world_id, combat.targetId) : null;
  if (!scene || !target?.characterId) return { error: "Ungültiges Ziel.", luckRemaining: null };
  const targetId = target.characterId;

  const [attacker, against, rest] = await Promise.all([loadFighter(supabase, scene.world_id, characterId), defenseAgainst(supabase, scene.world_id, targetId), openRest(supabase, targetId)]);
  const value = attackValue(statName, attacker.talent(statName), attacker.fighter).total;
  const mods = await attackModifiers(supabase, characterId, statName, combat, against.race);
  const resting = rest?.story_post_id === storyPostId;

  const result = 1 + Math.floor(Math.random() * 100);
  const stages = attackStages({ roll: result, value: value + mods.modifier, defense: against.defense, hardness: against.hardness, ignoreHardness: mods.stake, extra: mods.wolf ? 1 : 0, sure: resting });
  const [before, knockedBefore] = await Promise.all([conditionLevel(supabase, targetId, WOUNDED), conditionLevel(supabase, targetId, KNOCKED_OUT)]);
  const wound = stages > 0 ? applyWound(before, stages) : null;

  const total = value + mods.modifier + result;
  const numbers = `Abwehr ${against.defense}${against.hardness && !mods.stake ? `, Härte ${against.hardness}` : ""}`;
  let outcome = `${numbers}: ${wound ? `getroffen, ${woundText(wound)}` : "abgewehrt"}${resting ? " (in der Erholung)" : ""}`;
  const conditionLine = (end: string) => (mask ? null : mods.text ? `${mods.text}${COMBAT_OUTCOME_SEP}${end}` : end);
  const verb = spentLuck ? "setzt einen Glückspunkt ein und würfelt erneut auf" : "würfelt auf";
  const shown = mask ? { value: null, bonus: 0 } : { value, bonus: mods.modifier };

  const { data: inserted, error } = await supabase.from("story_entries").insert({
    story_post_id: storyPostId,
    character_id: characterId,
    combat_kind: "attack",
    content: `${verb} „${label}“: ${result} + ${value + mods.modifier} = ${total} (W100) – ${wound ? "getroffen" : "abgewehrt"}`,
    roll_label: label,
    roll_stat_name: statName,
    roll_value: shown.value,
    roll_bonus: shown.bonus !== 0 ? shown.bonus : null,
    roll_die: 100,
    roll_result: result,
    roll_success: stages > 0,
    roll_target_character_id: targetId,
    roll_luck_remaining: luckRemaining,
    roll_condition: conditionLine(outcome),
    branch_id: branchId ?? null,
  }).select("id").single<{ id: string }>();
  if (error || !inserted) return { error: error?.message ?? "Der Wurf ließ sich nicht speichern.", luckRemaining: null };

  const { error: attackError } = await supabase.from("combat_attacks").insert({
    entry_id: inserted.id,
    story_post_id: storyPostId,
    attacker_id: characterId,
    target_id: targetId,
    talent: label.slice(0, 30),
    stat: statName,
    margin: woundStep(before) + (knockedBefore ? 10 : 0),
    stages: Math.max(1, stages),
  });
  if (attackError) return { error: attackError.message, luckRemaining: null };
  if (stages > 0) {
    const { error: strikeError } = await supabase.rpc("combat_strike", { p_entry: inserted.id });
    if (strikeError) return { error: `Der Treffer ließ sich nicht eintragen: ${strikeError.message}`, luckRemaining: null };
    // Folgen für andere (Trinken, Hybridgift, geteilter Schmerz, Blut von Halbsterblichen)
    const { data: more } = await supabase.rpc("combat_after_hit", { p_entry: inserted.id });
    if (more) {
      outcome += `; ${namedDrinker(more as string, (await characterName(supabase, characterId)).name)}`;
      await supabase.from("story_entries").update({ roll_condition: conditionLine(outcome) }).eq("id", inserted.id);
    }
  } else {
    await supabase.from("combat_attacks").update({ status: "blocked", dealt: 0, resolved_at: new Date().toISOString() }).eq("entry_id", inserted.id);
  }

  await afterWriting(supabase, storyPostId, userId, characterId, targetId, false, false, [], branchId ?? null);
  if (targetId !== characterId) {
    const { data: actorRow } = await supabase.from("characters").select("name, avatar_url").eq("id", characterId).maybeSingle();
    const actor = mask ? { name: mask.label, avatar_url: null } : actorRow;
    await notifyRollTarget(supabase, storyPostId, target, actor, wound ? `hat dich mit „${label}“ getroffen (${woundText(wound)})` : `hat dich mit „${label}“ angegriffen und nicht verletzt`);
  }
  revalidatePath(`/story/${storyPostId}`);
  return { error: null, luckRemaining, success: stages > 0, entryId: inserted.id };
}

export type CombatPreview = { values: Record<string, number>; target: null | { defense: number; hardness: number; chance: Record<string, number> } };

// Für das Würfelformular: Angriffswerte des eigenen Charakters und, mit Ziel, Abwehr, Härte und Trefferchance (Zustände eingerechnet)
export async function getCombatPreview(storyPostId: string, characterId: string, targetId: string | null, stake = false): Promise<CombatPreview | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const [owns, { data: scene }] = await Promise.all([
    ownsCharacter(supabase, user.id, characterId),
    supabase.from("story_posts").select("world_id").eq("id", storyPostId).maybeSingle<{ world_id: string }>(),
  ]);
  if (!owns || !scene) return null;
  const aim = targetId && !isMaskKey(targetId) && targetId !== characterId ? targetId : null;
  const names = ATTACK_TALENTS;
  const [me, foe] = await Promise.all([
    loadFighter(supabase, scene.world_id, characterId),
    aim
      ? Promise.all([
          defenseAgainst(supabase, scene.world_id, aim),
          conditionLevel(supabase, characterId, WOLF_FORM),
          natureOf(supabase, characterId),
          supabase.from("combat_threats").select("id", { count: "exact", head: true }).eq("story_post_id", storyPostId).eq("source_id", aim).eq("target_id", characterId),
          openRest(supabase, aim),
        ])
      : Promise.resolve(null),
  ]);
  const values: Record<string, number> = Object.fromEntries(names.map((n) => [n, attackValue(n, me.talent(n), me.fighter).total]));
  if (!aim || !foe) return { values, target: null };
  const [against, wolf, attacker, { count: threats }, rest] = foe;
  const combat: CombatInfo = { targetId: aim, wolf: !!wolf, stake, threat: (threats ?? 0) > 0, againstMaster: isBound(attacker.race) && attacker.master === aim };
  const resting = rest?.story_post_id === storyPostId;
  const chance = Object.fromEntries(
    await Promise.all(
      names.map(async (n) => {
        const mods = await attackModifiers(supabase, characterId, n, { ...combat, stake: stake && n === STAKE_TALENT }, against.race);
        return [n, hitChance({ value: values[n] + mods.modifier, defense: against.defense, hardness: against.hardness, ignoreHardness: mods.stake, extra: mods.wolf ? 1 : 0, sure: resting })] as const;
      }),
    ),
  );
  return { values, target: { defense: against.defense, hardness: against.hardness, chance } };
}

// Glückspunkt: Wer getroffen wurde, lässt den Angriff neu würfeln. Die Verletzung aus dem Treffer wird zurückgenommen und neu ausgerechnet.
// Nur für den letzten Treffer gegen den Charakter und nur einmal; Folgen wie Trinken oder geteilter Schmerz bleiben.
// Glückspunkte, die ein Charakter in dieser Szene noch hat (aus Glück im Charakterbogen)
export async function rerollHit(entryId: string): Promise<{ error: string | null; entryId?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };
  const attack = await loadAttack(supabase, entryId);
  if (!attack || attack.status !== "hit" || attack.margin >= 20) return { error: "Für diesen Treffer geht das nicht mehr." };
  const defenderId = attack.target_id;
  if (!(await ownsCharacter(supabase, user.id, defenderId))) return { error: "Nur wer getroffen wurde, kann das." };
  const { count: later } = await supabase.from("combat_attacks").select("entry_id", { count: "exact", head: true }).eq("target_id", defenderId).eq("status", "hit").gt("created_at", attack.created_at);
  if (later) return { error: "Danach gab es schon einen weiteren Treffer." };

  const [{ data: scene }, { data: original }] = await Promise.all([
    supabase.from("story_posts").select("world_id").eq("id", attack.story_post_id).maybeSingle<{ world_id: string }>(),
    supabase.from("story_entries").select("roll_value, roll_bonus, roll_die, roll_result, roll_condition").eq("id", entryId).maybeSingle<{ roll_value: number | null; roll_bonus: number | null; roll_die: number | null; roll_result: number | null; roll_condition: string | null }>(),
  ]);
  if (!scene || original?.roll_value == null || original.roll_result == null || original.roll_die !== 100) return { error: "Für diesen Treffer geht das nicht." };
  const current = await sceneLuck(supabase, attack.story_post_id, defenderId);
  if (current <= 0) return { error: "Keine Glückspunkte mehr in dieser Szene." };

  // Zuerst den Glückspunkt am Angriff festhalten: so geht es nur einmal
  const { data: claimed } = await supabase.from("combat_attacks").update({ margin: attack.margin + 20 }).eq("entry_id", entryId).eq("margin", attack.margin).select("entry_id");
  if (!claimed?.length) return { error: "Für diesen Treffer geht das nicht mehr." };

  // Verletzung aus dem Treffer zurücknehmen
  const beforeStep = attack.margin % 10;
  const before = beforeStep > 0 ? WOUND_LEVELS[beforeStep - 1] : null;
  const conditions = () => supabase.from("character_conditions");
  if (before) await conditions().upsert({ character_id: defenderId, condition_id: WOUNDED, level: before }, { onConflict: "character_id,condition_id" });
  else await conditions().delete().eq("character_id", defenderId).eq("condition_id", WOUNDED);
  if (attack.margin < 10) await conditions().delete().eq("character_id", defenderId).eq("condition_id", KNOCKED_OUT);

  const against = await defenseAgainst(supabase, scene.world_id, defenderId);
  // Was beim ersten Wurf galt, steht an dessen Zeile: Pflock, Wolfsgestalt (eine Stufe mehr) und Erholung (trifft sicher)
  const had = (text: string) => !!original.roll_condition?.includes(text);
  const stake = had("Pflock oder Feuer");
  const value = original.roll_value + (original.roll_bonus ?? 0);
  // Ein Glückspunkt schadet nie: Es zählt der niedrigere der beiden Angriffswürfe
  const rolled = 1 + Math.floor(Math.random() * 100);
  const result = Math.min(rolled, original.roll_result);
  const stages = attackStages({ roll: result, value, defense: against.defense, hardness: against.hardness, ignoreHardness: stake, extra: had("Angriff in Wolfsgestalt") ? 1 : 0, sure: had("(in der Erholung)") });
  const wound = stages > 0 ? applyWound(before, stages) : null;
  if (wound) {
    await conditions().upsert({ character_id: defenderId, condition_id: WOUNDED, level: wound.level }, { onConflict: "character_id,condition_id" });
    if (wound.knockedOut) await conditions().upsert({ character_id: defenderId, condition_id: KNOCKED_OUT, level: "leicht" }, { onConflict: "character_id,condition_id" });
  }
  await supabase.from("combat_attacks").update({ status: stages > 0 ? "hit" : "blocked", dealt: stages, resolved_at: new Date().toISOString() }).eq("entry_id", entryId);

  const attacker = await characterName(supabase, attack.attacker_id);
  const numbers = `Abwehr ${against.defense}${against.hardness && !stake ? `, Härte ${against.hardness}` : ""}`;
  const outcome = `Neu gewürfelt: ${rolled}. ${numbers}: ${wound ? `getroffen, ${woundText(wound)}` : "abgewehrt"}`;
  const newEntryId = crypto.randomUUID();
  const { error } = await supabase.from("story_entries").insert({
    id: newEntryId,
    story_post_id: attack.story_post_id,
    character_id: defenderId,
    combat_kind: "defense",
    content: `setzt einen Glückspunkt ein, ${escapeHtml(attacker.name)} würfelt neu (${rolled}), es zählt ${result} + ${value} = ${result + value} (W100) – ${wound ? "getroffen" : "abgewehrt"}`,
    roll_label: "Glückspunkt",
    roll_value: original.roll_value,
    roll_bonus: original.roll_bonus,
    roll_die: 100,
    roll_result: result,
    roll_success: stages === 0,
    roll_target_character_id: attack.attacker_id,
    roll_luck_remaining: current - 1,
    roll_condition: outcome,
  });
  if (error) return { error: error.message };
  await afterWriting(supabase, attack.story_post_id, user.id, defenderId, attack.attacker_id, false);
  if (attacker.owner_id && attacker.owner_id !== user.id) {
    const me = await characterName(supabase, defenderId);
    await createNotification(supabase, {
      userId: attacker.owner_id,
      type: "roll",
      actorName: me.name,
      actorAvatarUrl: me.avatar_url,
      link: `/story/${attack.story_post_id}`,
      recipientName: attacker.name,
      message: `hat mit einem Glückspunkt deinen Angriff neu würfeln lassen (${wound ? woundText(wound) : "abgewehrt"})`,
    });
  }
  revalidatePath(`/story/${attack.story_post_id}`);
  return { error: null, entryId: newEntryId };
}

// Rückzug: beendet den Kampf an dieser Stelle. Offene Angriffe von und gegen den Charakter in der Szene verfallen.
export async function retreatFromCombat(entryId: string): Promise<{ error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };
  const attack = await loadAttack(supabase, entryId);
  if (!attack) return { error: "Angriff nicht gefunden." };
  const ownTarget = await ownsCharacter(supabase, user.id, attack.target_id);
  const characterId = ownTarget ? attack.target_id : (await ownsCharacter(supabase, user.id, attack.attacker_id)) ? attack.attacker_id : null;
  if (!characterId) return { error: "Nur wer am Kampf beteiligt ist, kann sich zurückziehen." };
  const now = new Date().toISOString();
  await supabase.from("combat_attacks").update({ status: "void", resolved_at: now }).eq("story_post_id", attack.story_post_id).eq("status", "open").eq("target_id", characterId);
  await supabase.from("combat_attacks").update({ status: "void", resolved_at: now }).eq("story_post_id", attack.story_post_id).eq("status", "open").eq("attacker_id", characterId);
  const { error } = await supabase.from("story_entries").insert({
    story_post_id: attack.story_post_id,
    character_id: characterId,
    content: "<p><em>zieht sich zurück. Der Kampf endet hier.</em></p>",
    combat_kind: "retreat",
  });
  if (error) return { error: error.message };
  const otherId = characterId === attack.target_id ? attack.attacker_id : attack.target_id;
  const other = await characterName(supabase, otherId);
  if (other.owner_id && other.owner_id !== user.id) {
    const me = await characterName(supabase, characterId);
    await createNotification(supabase, {
      userId: other.owner_id,
      type: "roll",
      actorName: me.name,
      actorAvatarUrl: me.avatar_url,
      link: `/story/${attack.story_post_id}`,
      recipientName: other.name,
      message: "hat sich aus dem Kampf zurückgezogen",
    });
  }
  revalidatePath(`/story/${attack.story_post_id}`);
  return { error: null };
}

// Treffen lassen: Das Ziel hat nicht geantwortet (nach 12 Stunden oder 3 Beiträgen); der Angriff trifft ohne Abwehr
export async function forceCombatHit(entryId: string): Promise<{ error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };
  const attack = await loadAttack(supabase, entryId);
  if (!attack || attack.status !== "open") return { error: "Dieser Angriff ist schon entschieden." };
  const error = await applyForcedHit(supabase, user.id, attack, "ohne Abwehr");
  if (error) return { error };
  revalidatePath(`/story/${attack.story_post_id}`);
  return { error: null };
}

// Treffer ohne Abwehr eintragen (Datenbankfunktion rechnet „Verletzt“ beim Ziel hoch); how: „ohne Abwehr“ oder „während der Erholung“
async function applyForcedHit(supabase: SupabaseClient, userId: string, attack: Pick<AttackRow, "entry_id" | "story_post_id" | "attacker_id" | "target_id" | "talent">, how: string): Promise<string | null> {
  const { data: level, error: rpcError } = await supabase.rpc("combat_force_hit", { p_entry: attack.entry_id });
  if (rpcError) return rpcError.message;
  if (!level) return "Dieser Angriff ist schon entschieden.";
  const target = await characterName(supabase, attack.target_id);
  const result = level === KNOCKED_OUT ? "ist kampfunfähig" : `Verletzt ${WOUND_LABELS[level as string]?.toLowerCase() ?? level}`;
  const { data: rawMore } = await supabase.rpc("combat_after_hit", { p_entry: attack.entry_id });
  const more = rawMore ? namedDrinker(rawMore as string, (await characterName(supabase, attack.attacker_id)).name) : null;
  await supabase.from("story_entries").insert({
    story_post_id: attack.story_post_id,
    character_id: attack.attacker_id,
    content: `<p><em>„${escapeHtml(attack.talent)}“ trifft ${escapeHtml(target.name)} ${escapeHtml(how)}: ${escapeHtml(result)}${more ? `; ${escapeHtml(more)}` : ""}.</em></p>`,
    combat_kind: "hit",
  });
  if (target.owner_id && target.owner_id !== userId) {
    const me = await characterName(supabase, attack.attacker_id);
    await createNotification(supabase, {
      userId: target.owner_id,
      type: "roll",
      actorName: me.name,
      actorAvatarUrl: me.avatar_url,
      link: `/story/${attack.story_post_id}`,
      recipientName: target.name,
      message: `hat dich ${how} getroffen (${result})`,
    });
  }
  return null;
}

// Würfelt, legt den story_entries-Eintrag an und benachrichtigt ein etwaiges Ziel - genutzt sowohl
// vom normalen Wurf als auch vom Glücks-Reroll (identische Parameter, neuer Zufallswurf).
async function performDiceRoll(
  supabase: SupabaseClient,
  userId: string,
  storyPostId: string,
  params: RollParams,
  luckRemaining: number | null,
  spentLuck: boolean,
  // Zauberwurf: kostet Magiekraft (ein Glücks-Reroll desselben Wurfs kostet nichts mehr)
  chargeSpell = false,
): Promise<DiceRollState> {
  const { characterId, label, statName, value, die, targetCharacterId } = params;
  if (params.combat) return performAttack(supabase, userId, storyPostId, params, params.combat, luckRemaining, spentLuck);
  const mask = await getWriterMask(supabase, storyPostId, characterId);

  if (await isRateLimited(supabase, "story_entries", mask ? "mask_id" : "character_id", mask?.id ?? characterId, 10, 15)) {
    return { error: "Zu viele Würfe in kurzer Zeit. Kurz warten und nochmal versuchen.", luckRemaining: null };
  }

  // Zustände des Charakters (z. B. betrunken und verletzt): der Server rechnet sie bei jeder Probe selbst ein,
  // damit niemand sie weglassen oder ändern kann
  const sceneLoad = Promise.resolve(supabase.from("story_posts").select("world_id").eq("id", storyPostId).maybeSingle());
  const magicFx = value === null ? NO_MAGIC : await magicEffect(supabase, characterId, statName);
  const conditions = value === null ? { text: null, modifier: 0 } : await conditionEffect(supabase, characterId, statName, magicFx.spellAttrs);
  const effect = {
    text: [conditions.text, magicFx.text].filter(Boolean).join(", ") || null,
    modifier: conditions.modifier + magicFx.modifier,
  };
  const total = params.bonus + effect.modifier;

  const result = 1 + Math.floor(Math.random() * die);
  // Bonus/Malus (Erschwernis/Erleichterung) wirkt auf den Zielwert, nicht auf den Wurf selbst -
  // positiver Bonus erleichtert die Probe (höherer Wert = leichter zu unterwürfeln).
  // Beim W20 ist die 20 immer ein Misserfolg, die 1 immer ein Erfolg, der Zielwert höchstens 19 (siehe roll-rules).
  const effectiveValue = value === null ? null : effectiveRollValue(value, total, die);
  const success = effectiveValue === null ? null : rollSucceeds(result, effectiveValue, die);
  // Verborgener Charakter: weder die Zustände noch ihr Anteil am Wert erscheinen im Eintrag
  // Der Preis eines Zaubers wird jetzt gezogen, wo Erfolg oder Misserfolg feststeht (bei Misserfolg etwas härter)
  const price = magicFx.price && success !== null ? drawPrice({ level: magicFx.level, branch: magicFx.branch, failed: !success }) : null;
  const condition = mask ? null : [effect.text, price ? `Preis: ${price}` : null].filter(Boolean).join(", ") || null;
  const shown = mask && effectiveValue !== null ? maskedRollValues(effectiveValue, params.bonus) : { value, bonus: total };

  const verb = spentLuck ? "setzt einen Glückspunkt ein und würfelt erneut auf" : "würfelt auf";
  const what = `„${label}“${condition ? ` (${condition})` : ""}`;
  const content =
    value === null
      ? `${verb} ${what}: ${result} (W${die})`
      : `${verb} ${what}: ${result}/${effectiveValue}${shown.bonus !== 0 ? ` (${shown.value}${shown.bonus > 0 ? "+" : ""}${shown.bonus})` : ""} (W${die}) – ${success ? "Erfolg" : "Misserfolg"}`;

  const { data: scene } = await sceneLoad;
  const target = targetCharacterId && scene ? await resolveRollTarget(supabase, storyPostId, scene.world_id, targetCharacterId) : null;
  if (targetCharacterId && !target) return { error: "Ungültiges Ziel.", luckRemaining: null };

  // Jagdgesicht: Charisma des Blutadels gegen einen Charakter; gelingt es, greift der Bedrohte ihn schwerer an
  const threatens = params.special === "jagdgesicht" && statName === THREAT_STAT && !!success && !!target?.characterId && target.characterId !== characterId && canThreaten(await raceOf(supabase, characterId));
  const shownCondition = mask ? null : [condition, params.special === "jagdgesicht" && statName === THREAT_STAT ? `Jagdgesicht${threatens ? `: ${target?.name} greift bis zum nächsten eigenen Beitrag mit −10 an` : ""}` : null].filter(Boolean).join(", ") || null;

  const entryId = crypto.randomUUID();
  const { error } = await supabase.from("story_entries").insert({
    id: entryId,
    story_post_id: storyPostId,
    character_id: characterId,
    content,
    roll_label: label,
    roll_stat_name: statName,
    roll_value: shown.value,
    roll_bonus: shown.bonus !== 0 ? shown.bonus : null,
    roll_die: die,
    roll_result: result,
    roll_success: success,
    roll_target_character_id: target?.characterId ?? null,
    ...(target?.maskId ? { roll_target_mask_id: target.maskId } : {}),
    roll_luck_remaining: luckRemaining,
    roll_condition: shownCondition,
    branch_id: params.branchId ?? null,
  });
  if (!error && threatens && target?.characterId) {
    await supabase.from("combat_threats").delete().eq("story_post_id", storyPostId).eq("source_id", characterId).eq("target_id", target.characterId);
    await supabase.from("combat_threats").insert({ story_post_id: storyPostId, source_id: characterId, target_id: target.characterId });
  }

  if (error) return { error: error.message, luckRemaining: null };

  if (chargeSpell && magicFx.cost > 0) await spendMagic(supabase, characterId, magicFx.cost, magicFx.max);

  // Bei einem Wurf auf jemanden gibt es schon die Wurf-Benachrichtigung.
  const targetKey = target?.maskId ? maskKey(target.maskId) : (target?.characterId ?? "");
  await afterWriting(supabase, storyPostId, userId, characterId, targetKey, !target, false, [], params.branchId ?? null);

  if (target && target.characterId !== characterId) {
    const { data: actorRow } = await supabase.from("characters").select("name, avatar_url").eq("id", characterId).maybeSingle();
    const actor = mask ? { name: mask.label, avatar_url: null } : actorRow;
    const message =
      success === null
        ? `hat auf „${label}“ gegen dich gewürfelt`
        : success
          ? `hat erfolgreich auf „${label}“ gegen dich gewürfelt`
          : `hat auf „${label}“ gegen dich gewürfelt – ohne Erfolg`;
    await notifyRollTarget(supabase, storyPostId, target, actor, message);
  }

  revalidatePath(`/story/${storyPostId}`);
  return { error: null, luckRemaining, success, entryId };
}

export async function createDiceRoll(
  storyPostId: string,
  worldId: string,
  _prevState: DiceRollState | null,
  formData: FormData,
): Promise<DiceRollState> {
  const label = String(formData.get("label") ?? "").trim();
  const statName = String(formData.get("stat_name") ?? "").trim().slice(0, 60) || null;
  // Werte kommen nur aus dem Charakterbogen (kein frei eingetragener Wert, kein eigener Bonus); ohne Wert wird nur der reine
  // Würfelwurf angezeigt, ohne Erfolg/Misserfolg-Auswertung. Die Zustände des Charakters kommen in performDiceRoll dazu.
  const rawValue = statName ? String(formData.get("value") ?? "").trim() : "";
  const value = rawValue === "" ? null : Number(rawValue);
  const bonus = 0;
  const die = Number(formData.get("die"));
  const targetCharacterId = String(formData.get("target_character_id") ?? "").trim() || null;
  const rawSpecial = String(formData.get("combat_special") ?? "");
  const special: RollSpecial | null = rawSpecial === "pflock" || rawSpecial === "jagdgesicht" ? rawSpecial : null;
  const rawLuckMax = String(formData.get("luck_max") ?? "").trim();
  const luckMax = rawLuckMax === "" ? null : Number(rawLuckMax);

  if (!label) return { error: "Bitte angeben, worauf du würfelst.", luckRemaining: null };
  if (value !== null && (!Number.isFinite(value) || value < 0 || value > 999))
    return { error: "Ungültiger Wert.", luckRemaining: null };
  if (!ALLOWED_DICE.includes(die)) return { error: "Ungültiger Würfel.", luckRemaining: null };
  if (luckMax !== null && (!Number.isFinite(luckMax) || luckMax < 0 || luckMax > 99))
    return { error: "Ungültiger Glückswert.", luckRemaining: null };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet.", luckRemaining: null };
  const [{ data: diceWorld }, characterId] = await Promise.all([
    supabase.from("worlds").select("dice_enabled").eq("id", worldId).maybeSingle<{ dice_enabled: boolean | null }>(),
    resolveWriter(user.id, worldId, String(formData.get("character_id") ?? "").trim()),
  ]);
  if (diceWorld?.dice_enabled === false) return { error: "Würfeln ist in dieser Welt ausgeschaltet.", luckRemaining: null };
  if (!characterId) return { error: "Du brauchst zuerst einen Charakter in dieser Welt.", luckRemaining: null };

  const [knocked, attack, fromSheet] = await Promise.all([
    value !== null || statName ? knockedOutError(supabase, characterId, statName) : Promise.resolve(null),
    prepareAttack(supabase, storyPostId, worldId, characterId, statName, targetCharacterId, special),
    statName ? sheetStatValue(supabase, worldId, characterId, statName) : Promise.resolve(null),
  ]);
  if (knocked) return { error: knocked, luckRemaining: null };
  if (attack && "error" in attack) return { error: attack.error, luckRemaining: null };
  if (fromSheet && "error" in fromSheet) return { error: fromSheet.error, luckRemaining: null };

  const rollValue = fromSheet ? fromSheet.value : value;
  const casting = isSpellStat(statName);
  // Ein Zauber kostet Magiekraft; reicht sie nicht, gibt es keinen Wurf
  if (casting && statName) {
    const magic = await loadMagicSheet(supabase, characterId);
    const spell = magic ? spellRoll(magic, statName) : null;
    if (!spell) return { error: `„${statName}“ steht nicht im Charakterbogen dieses Charakters.`, luckRemaining: null };
    if (spell.left < spell.cost) return { error: `Zu wenig Magiekraft: „${spell.spell.name}“ kostet ${spell.cost}, übrig sind ${spell.left} von ${spell.max}.`, luckRemaining: null };
  }

  const luckRemaining = luckMax === null ? null : await getLuckRemaining(supabase, storyPostId, characterId, luckMax);

  return performDiceRoll(
    supabase,
    user.id,
    storyPostId,
    { characterId, label, statName, value: rollValue, bonus, die, targetCharacterId, branchId: branchIdFrom(formData), combat: attack?.combat ?? null, special },
    luckRemaining,
    false,
    casting,
  );
}

// Ja/Nein-Wurf („Schicksalsfrage“): kein Zahlenwurf, nur die Antwort Ja oder Nein. Offen erscheint er wie ein normaler Wurf in der Szene
// (und gibt wie jeder Beitrag den Zug weiter); geheim ist er per Zeilenregel nur für die Person sichtbar, der die würfelnde Figur gehört,
// und löst weder Meldungen noch einen Wechsel der Reihenfolge aus.
export type YesNoRollState = { error: string | null; answer?: boolean | null; secret?: boolean; entryId?: string };

export async function createYesNoRoll(
  storyPostId: string,
  worldId: string,
  _prevState: YesNoRollState | null,
  formData: FormData,
): Promise<YesNoRollState> {
  const label = String(formData.get("label") ?? "").trim().slice(0, 200);
  if (!label) return { error: "Bitte die Frage angeben." };
  return postYesNoRoll(storyPostId, worldId, formData, label, Math.random() < 0.5);
}

// Schicksalswiege: Schwangerschaftszufall mit oder ohne Verhütung (lib/cradle.ts)
export async function createCradleRoll(
  storyPostId: string,
  worldId: string,
  _prevState: YesNoRollState | null,
  formData: FormData,
): Promise<YesNoRollState> {
  const choice = String(formData.get("contraception") ?? "");
  if (choice !== "ja" && choice !== "nein") return { error: "Bitte angeben, ob verhütet wurde." };
  const isProtected = choice === "ja";
  const vampire = formData.get("vampire") === "on";
  const pregnantId = String(formData.get("pregnant_character_id") ?? "").trim();
  if (!pregnantId) return { error: "Bitte auswählen, wer schwanger werden könnte." };
  return postYesNoRoll(storyPostId, worldId, formData, cradleLabel(isProtected, vampire), rollCradle(isProtected, vampire), pregnantId);
}

// Gemeinsamer Teil: Rechte prüfen, Wurf in die Szene schreiben
async function postYesNoRoll(
  storyPostId: string,
  worldId: string,
  formData: FormData,
  label: string,
  answer: boolean,
  targetId: string | null = null,
): Promise<YesNoRollState> {
  const secret = formData.get("secret") === "on";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };
  const { data: diceWorld } = await supabase.from("worlds").select("dice_enabled").eq("id", worldId).maybeSingle<{ dice_enabled: boolean | null }>();
  if (diceWorld?.dice_enabled === false) return { error: "Würfeln ist in dieser Welt ausgeschaltet." };

  const characterId = await resolveWriter(user.id, worldId, String(formData.get("character_id") ?? "").trim());
  if (!characterId) return { error: "Du brauchst zuerst einen Charakter in dieser Welt." };

  const mask = await getWriterMask(supabase, storyPostId, characterId);
  if (await isRateLimited(supabase, "story_entries", mask ? "mask_id" : "character_id", mask?.id ?? characterId, 10, 15)) {
    return { error: "Zu viele Würfe in kurzer Zeit. Kurz warten und nochmal versuchen." };
  }

  const target = targetId ? await resolveRollTarget(supabase, storyPostId, worldId, targetId) : null;
  if (targetId && !target) return { error: "Ungültiger Charakter." };

  const content = `würfelt${secret ? " geheim" : ""} auf „${label}“${target ? ` für ${target.name}` : ""}: ${yesNoAnswer(label, answer)}`;
  const entryId = crypto.randomUUID();
  const { error } = await supabase.from("story_entries").insert({
    id: entryId,
    story_post_id: storyPostId,
    character_id: characterId,
    content,
    roll_label: label,
    roll_kind: "yesno",
    roll_secret: secret,
    roll_die: 2,
    roll_result: answer ? 1 : 2,
    roll_success: answer,
    roll_target_character_id: target?.characterId ?? null,
    ...(target?.maskId ? { roll_target_mask_id: target.maskId } : {}),
    branch_id: branchIdFrom(formData),
  });
  if (error) return { error: error.message };

  if (!secret) await afterWriting(supabase, storyPostId, user.id, characterId, "", true, false, [], branchIdFrom(formData));

  // Gehört der Charakter jemand anderem, bekommt die Person Bescheid (nicht bei geheimen Würfen, die sieht sie nicht)
  if (!secret && target && target.ownerId !== user.id) {
    const { data: actorRow } = await supabase.from("characters").select("name, avatar_url").eq("id", characterId).maybeSingle();
    const actor = mask ? { name: mask.label, avatar_url: null } : actorRow;
    await notifyRollTarget(supabase, storyPostId, target, actor, `hat die Schicksalswiege für dich befragt: ${yesNoAnswer(label, answer)}`);
  }

  revalidatePath(`/story/${storyPostId}`);
  return { error: null, answer, secret, entryId };
}

// Glückspunkt einsetzen: derselbe Wurf (gleicher Wert/Würfel/Ziel) wird noch einmal gewürfelt,
// nur solange in dieser Szene für diesen Charakter noch Glückspunkte übrig sind.
export async function rerollWithLuck(
  storyPostId: string,
  worldId: string,
  params: RollParams & { luckMax: number },
): Promise<DiceRollState> {
  const { luckMax, ...given } = params;
  // Wie beim ersten Wurf: Wert nur aus dem Charakterbogen, kein eigener Bonus
  const rollParams = { ...given, bonus: 0 };
  if (!Number.isFinite(luckMax) || luckMax < 1 || luckMax > 99) return { error: "Ungültiger Glückswert.", luckRemaining: null };
  if (!ALLOWED_DICE.includes(rollParams.die)) return { error: "Ungültiger Würfel.", luckRemaining: null };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet.", luckRemaining: null };
  const { data: diceWorld } = await supabase.from("worlds").select("dice_enabled").eq("id", worldId).maybeSingle<{ dice_enabled: boolean | null }>();
  if (diceWorld?.dice_enabled === false) return { error: "Würfeln ist in dieser Welt ausgeschaltet.", luckRemaining: null };

  const characterId = await resolveWriter(user.id, worldId, rollParams.characterId);
  if (!characterId) return { error: "Du brauchst zuerst einen Charakter in dieser Welt.", luckRemaining: null };

  const current = await getLuckRemaining(supabase, storyPostId, characterId, luckMax);
  if (current <= 0) return { error: "Keine Glückspunkte mehr übrig.", luckRemaining: 0 };

  let rollValue = rollParams.statName ? rollParams.value : null;
  if (rollParams.statName) {
    const fromSheet = await sheetStatValue(supabase, worldId, characterId, rollParams.statName);
    if (fromSheet && "error" in fromSheet) return { error: fromSheet.error, luckRemaining: null };
    if (fromSheet) rollValue = fromSheet.value;
  }

  const knocked = await knockedOutError(supabase, characterId, rollParams.statName);
  if (knocked) return { error: knocked, luckRemaining: null };
  const special: RollSpecial | null = rollParams.special === "pflock" || rollParams.special === "jagdgesicht" ? rollParams.special : null;
  const attack = await prepareAttack(supabase, storyPostId, worldId, characterId, rollParams.statName, rollParams.targetCharacterId, special);
  if (attack && "error" in attack) return { error: attack.error, luckRemaining: null };

  return performDiceRoll(supabase, user.id, storyPostId, { ...rollParams, characterId, value: rollValue, combat: attack?.combat ?? null, special }, current - 1, true);
}

// Anpinnen/Archivieren: Moderationswerkzeuge für Welt-Owner. Sperren/Entsperren ("Abschließen"/
// "Fortsetzen") darf zusätzlich die Autor:in der Szene selbst (RLS erlaubt das bereits für alle
// drei Flags, siehe story_posts_update_author) - die Sichtbarkeit der Buttons steuert die UI.
export async function toggleStoryPostFlag(
  storyPostId: string,
  flag: "pinned" | "locked" | "archived" | "is_spoiler",
  value: boolean,
): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";

  // Beim Abschließen/Fortsetzen immer den Zug löschen: Abgeschlossen heißt niemand ist mehr
  // dran (die Story-Übersicht berechnet "Du bist dran" rein aus turn_character_id, unabhängig
  // von locked); beim Fortsetzen verhindert es, dass ein veralteter Zug sofort wieder aufblitzt.
  const update: Record<string, unknown> = { [flag]: value };
  if (flag === "locked") {
    update.turn_character_id = null;
    update.turn_set_at = null;
  }

  const { error, count } = await supabase
    .from("story_posts")
    .update(update, { count: "exact" })
    .eq("id", storyPostId);

  if (error) return error.message;
  if (!count) return "Keine Berechtigung dafür.";

  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/story");
  return null;
}

export async function toggleStoryBookmark(storyPostId: string): Promise<{ error: string | null; bookmarked: boolean }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet.", bookmarked: false };

  const { data: existing } = await supabase
    .from("story_bookmarks")
    .select("id")
    .eq("user_id", user.id)
    .eq("story_post_id", storyPostId)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase.from("story_bookmarks").delete().eq("id", existing.id);
    if (error) return { error: error.message, bookmarked: true };
    revalidatePath("/story");
    return { error: null, bookmarked: false };
  }

  const { error } = await supabase
    .from("story_bookmarks")
    .insert({ user_id: user.id, story_post_id: storyPostId });
  if (error) return { error: error.message, bookmarked: false };

  revalidatePath("/story");
  return { error: null, bookmarked: true };
}

// „Mit dabei“ einer Szene nachträglich ändern (nur die Autor:in): Neue werden benachrichtigt, bei geheimen Szenen dürfen sie die Szene sehen.
export async function setSceneCast(storyPostId: string, castCharacterIds: string[]): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";

  const { data: post } = await supabase
    .from("story_posts")
    .select("id, world_id, character_id, is_private, narrator, characters!story_posts_character_id_fkey(owner_id)")
    .eq("id", storyPostId)
    .maybeSingle<{ id: string; world_id: string; character_id: string; is_private: boolean; narrator: boolean; characters: { owner_id: string } | null }>();
  if (!post) return "Szene nicht gefunden.";
  if (post.characters?.owner_id !== user.id) return "Nur die Autor:in der Szene kann das ändern.";

  const wanted = Array.from(new Set(castCharacterIds.filter((id) => id && (post.narrator || id !== post.character_id)))).slice(0, 40);
  const { data: valid } = wanted.length ? await supabase.from("characters").select("id").in("id", wanted).eq("world_id", post.world_id).is("deleted_at", null) : { data: [] as { id: string }[] };
  const nextIds = (valid ?? []).map((c) => c.id);

  const { data: current } = await supabase.from("story_post_cast").select("character_id").eq("story_post_id", storyPostId);
  const have = new Set((current ?? []).map((r) => r.character_id as string));
  const toAdd = nextIds.filter((id) => !have.has(id));
  const toRemove = Array.from(have).filter((id) => !nextIds.includes(id));

  if (toRemove.length) {
    const { error } = await supabase.from("story_post_cast").delete().eq("story_post_id", storyPostId).in("character_id", toRemove);
    if (error) return error.message;
  }
  if (toAdd.length) {
    const { error } = await supabase.from("story_post_cast").insert(toAdd.map((id) => ({ story_post_id: storyPostId, character_id: id })));
    if (error) return error.message;
    if (post.is_private) {
      await supabase.from("story_post_viewers").upsert(toAdd.map((id) => ({ story_post_id: storyPostId, character_id: id })), { onConflict: "story_post_id,character_id", ignoreDuplicates: true });
    }
    await notifyMentionedCharacterIds(toAdd, user.id, post.character_id, `/story/${storyPostId}`, "hat eine Szene mit dir begonnen", post.narrator);
  }

  revalidatePath(`/story/${storyPostId}`);
  return null;
}

// Handlungsstränge einer Szene nachträglich setzen (mehrere möglich, leer = keiner); mit `newArcName` wird zusätzlich ein neuer Strang angelegt (oder ein gleichnamiger genutzt).
export async function setSceneArcs(storyPostId: string, arcIds: string[], newArcName?: string): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { data: post } = await supabase.from("story_posts").select("id, world_id").eq("id", storyPostId).maybeSingle<{ id: string; world_id: string }>();
  if (!post) return "Szene nicht gefunden.";

  const next = [...new Set(arcIds.filter(Boolean))];
  const name = (newArcName ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (name) {
    const { data: same } = await supabase.from("story_arcs").select("id, name").eq("world_id", post.world_id).ilike("name", name.replace(/[\\%_]/g, (m) => `\\${m}`));
    const found = same?.find((a) => a.name.toLowerCase() === name.toLowerCase());
    if (found) {
      if (!next.includes(found.id)) next.push(found.id);
    } else {
      const { data: created, error } = await supabase.from("story_arcs").insert({ world_id: post.world_id, name, created_by: user.id }).select("id").single<{ id: string }>();
      if (error || !created) return error ? (error.code === "23505" ? "Einen Handlungsstrang mit diesem Namen gibt es schon." : permissionError(error)) : "Handlungsstrang konnte nicht erstellt werden.";
      next.push(created.id);
    }
  }
  if (next.length > 12) return "Eine Szene kann höchstens zu 12 Handlungssträngen gehören.";

  // Alle Mitspielenden der Welt dürfen die Handlungsstränge setzen, auch bei fremden und abgeschlossenen Szenen (RPC set_scene_arcs)
  const { error } = await supabase.rpc("set_scene_arcs", { p_story_post_id: storyPostId, p_arc_ids: next });
  if (error) return error.message === "Keine Berechtigung" ? "Das dürfen nur Mitspielende dieser Welt (bei geheimen Szenen nur, wer sie sehen darf)." : error.message;
  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/story");
  return null;
}

// Anonymes Schreibprofil für einen eigenen Charakter in dieser Szene anlegen oder ändern
export async function saveSceneMask(storyPostId: string, characterId: string, label: string, color: string): Promise<{ error: string } | { id: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_scene_mask", { p_story_post_id: storyPostId, p_character_id: characterId, p_label: label, p_color: color });
  if (error || typeof data !== "string") return { error: error?.message ?? "Speichern hat nicht geklappt." };
  revalidatePath(`/story/${storyPostId}`);
  return { id: data };
}

// Enttarnen: alle Beiträge des Profils gehören sichtbar zum Charakter
export async function revealSceneMask(storyPostId: string, maskId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data: characterId, error } = await supabase.rpc("reveal_scene_mask", { p_mask: maskId });
  if (error) return error.message;
  if (typeof characterId === "string") after(() => syncCharacterBadges(characterId));
  revalidatePath(`/story/${storyPostId}`);
  revalidatePath("/story");
  return null;
}
