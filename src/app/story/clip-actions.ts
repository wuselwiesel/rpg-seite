"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { sendAccountMessage } from "@/app/redaktion/chat/actions";
import { MAX_CLIP_ENTRIES, buildQuote, loadEntryItems, pickExcerptItems } from "@/lib/clip-server";
import type { QuoteDraft, QuoteSource } from "@/lib/scene-quote";
import { sanitizePostHtml } from "@/lib/sanitize";
import { escapeHtml } from "@/lib/character-links";
import { stripHtmlKeepBreaks, type ClipItem } from "@/lib/clips";
import { buildClipsPdf } from "@/lib/clips-pdf";
import { exportFileName } from "@/lib/data-export";

// Ausschnitt aus den gewählten Nachrichten einer Szene speichern und in eine Sammlung pro Charakter legen.
export async function saveSceneClip(input: {
  storyPostId: string;
  entryIds: string[];
  title: string;
  note: string;
  characterIds: string[];
  collectionName: string;
  // Gleich auch als „Wichtiger Moment“ im Wiki für alle in der Welt zeigen
  publishToWiki?: boolean;
  // Nur markierte Textstellen statt ganzer Nachrichten (Nachrichten-ID → Text)
  excerpts?: Record<string, string>;
}): Promise<{ error: string } | { ok: true; clipId: string; wikiError?: string }> {
  const title = input.title.trim().slice(0, 120);
  const note = input.note.trim().slice(0, 1000);
  const collectionName = input.collectionName.trim().slice(0, 60);
  if (!title) return { error: "Bitte einen Titel angeben." };
  if (!collectionName) return { error: "Bitte eine Sammlung angeben." };
  if (input.characterIds.length === 0) return { error: "Bitte mindestens einen Charakter wählen." };
  if (input.entryIds.length === 0) return { error: "Keine Nachrichten gewählt." };
  if (input.entryIds.length > MAX_CLIP_ENTRIES) return { error: `Ein Ausschnitt kann höchstens ${MAX_CLIP_ENTRIES} Nachrichten enthalten.` };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };

  const [loaded, { data: scene }, { data: owned }] = await Promise.all([
    loadEntryItems(supabase, input.storyPostId, input.entryIds),
    supabase.from("story_posts").select("title").eq("id", input.storyPostId).maybeSingle<{ title: string }>(),
    supabase.from("characters").select("id").eq("owner_id", user.id).in("id", input.characterIds).is("deleted_at", null),
  ]);
  if (!scene) return { error: "Szene nicht gefunden." };
  if (!loaded.length) return { error: "Die gewählten Nachrichten wurden nicht gefunden." };
  let items = loaded;
  if (input.excerpts && Object.keys(input.excerpts).length > 0) {
    const picked = pickExcerptItems(loaded, input.excerpts);
    if ("error" in picked) return picked;
    items = picked.map((p) => ({ id: p.id, author: p.author, at: p.at, html: `<p>${escapeHtml(p.text.slice(0, 4000)).replace(/\n+/g, "<br>")}</p>` }));
  }
  const characterIds = (owned ?? []).map((c) => c.id);
  if (characterIds.length === 0) return { error: "Bitte nur eigene Charaktere wählen." };

  const { data: clip, error } = await supabase
    .from("scene_clips")
    .insert({ owner_id: user.id, story_post_id: input.storyPostId, scene_title: scene.title, title, note: note || null, items })
    .select("id")
    .single<{ id: string }>();
  if (error || !clip) return { error: error?.message ?? "Ausschnitt konnte nicht gespeichert werden." };

  // Je Charakter parallel einsortieren. Kein revalidatePath: Das würde die gerade offene (oft lange) Szene neu rendern und das Speichern ausbremsen;
  // die ChaBo-Seiten werden ohnehin bei jedem Aufruf frisch geladen.
  await Promise.all(
    characterIds.map(async (characterId) => {
      const collectionId = await ensureCollection(supabase, characterId, collectionName);
      if (!collectionId) return;
      const { count } = await supabase.from("clip_collection_items").select("clip_id", { count: "exact", head: true }).eq("collection_id", collectionId);
      await supabase.from("clip_collection_items").insert({ collection_id: collectionId, clip_id: clip.id, position: count ?? 0 });
    }),
  );

  if (input.publishToWiki) {
    const wiki = await publishClipToWiki(clip.id);
    if ("error" in wiki) return { ok: true, clipId: clip.id, wikiError: wiki.error };
  }
  return { ok: true, clipId: clip.id };
}

async function ensureCollection(supabase: Awaited<ReturnType<typeof createClient>>, characterId: string, name: string): Promise<string | null> {
  const { data: existing } = await supabase.from("clip_collections").select("id, name").eq("character_id", characterId).ilike("name", name.replace(/[\\%_]/g, (m) => `\\${m}`));
  const found = existing?.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (found) return found.id;
  const { count } = await supabase.from("clip_collections").select("id", { count: "exact", head: true }).eq("character_id", characterId);
  const { data: created } = await supabase.from("clip_collections").insert({ character_id: characterId, name, position: count ?? 0 }).select("id").single<{ id: string }>();
  return created?.id ?? null;
}

export async function createClipCollection(characterId: string, name: string): Promise<string | null> {
  const trimmed = name.trim().slice(0, 60);
  if (!trimmed) return "Bitte einen Namen angeben.";
  const supabase = await createClient();
  const id = await ensureCollection(supabase, characterId, trimmed);
  if (!id) return "Sammlung konnte nicht angelegt werden.";
  revalidatePath(`/characters/${characterId}`);
  return null;
}

export async function renameClipCollection(collectionId: string, name: string): Promise<string | null> {
  const trimmed = name.trim().slice(0, 60);
  if (!trimmed) return "Bitte einen Namen angeben.";
  const supabase = await createClient();
  const { error, count } = await supabase.from("clip_collections").update({ name: trimmed }, { count: "exact" }).eq("id", collectionId);
  if (error) return error.code === "23505" ? "So eine Sammlung gibt es schon." : error.message;
  return count ? null : "Keine Berechtigung.";
}

// Sammlung löschen; Ausschnitte, die dann in keiner Sammlung mehr liegen, werden mitgelöscht (sonst wären sie unsichtbar)
export async function deleteClipCollection(collectionId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data: items } = await supabase.from("clip_collection_items").select("clip_id").eq("collection_id", collectionId);
  const { error } = await supabase.from("clip_collections").delete().eq("id", collectionId);
  if (error) return error.message;
  const clipIds = (items ?? []).map((i) => i.clip_id as string);
  if (clipIds.length) {
    const { data: still } = await supabase.from("clip_collection_items").select("clip_id").in("clip_id", clipIds);
    const keep = new Set((still ?? []).map((i) => i.clip_id as string));
    const orphans = clipIds.filter((id) => !keep.has(id));
    if (orphans.length) await supabase.from("scene_clips").delete().in("id", orphans);
  }
  return null;
}

export async function removeClipFromCollection(collectionId: string, clipId: string): Promise<string | null> {
  const supabase = await createClient();
  const { error } = await supabase.from("clip_collection_items").delete().eq("collection_id", collectionId).eq("clip_id", clipId);
  if (error) return error.message;
  // Liegt der Ausschnitt jetzt nirgends mehr, wird er gelöscht (sonst wäre er unsichtbar)
  const { count } = await supabase.from("clip_collection_items").select("clip_id", { count: "exact", head: true }).eq("clip_id", clipId);
  if (!count) await supabase.from("scene_clips").delete().eq("id", clipId);
  return null;
}

// Ausschnitt ganz löschen (aus allen Sammlungen)
export async function deleteClip(clipId: string): Promise<string | null> {
  const supabase = await createClient();
  const { error } = await supabase.from("scene_clips").delete().eq("id", clipId);
  return error ? error.message : null;
}

export async function updateClip(clipId: string, title: string, note: string): Promise<string | null> {
  const t = title.trim().slice(0, 120);
  if (!t) return "Bitte einen Titel angeben.";
  const supabase = await createClient();
  const { error, count } = await supabase.from("scene_clips").update({ title: t, note: note.trim().slice(0, 1000) || null }, { count: "exact" }).eq("id", clipId);
  if (error) return error.message;
  return count ? null : "Keine Berechtigung.";
}

// Vorschau eines Zitats für den Szenen-Chat (Nachrichten oder Ausschnitt)
export async function previewSceneQuote(source: QuoteSource): Promise<QuoteDraft | { error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };
  const quote = await buildQuote(supabase, source);
  if ("error" in quote) return quote;
  return { source, quote };
}

// Gespeicherten Ausschnitt als Zitat in den Chat seiner Szene schicken
export async function shareClipToSceneChat(clipId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data: clip } = await supabase.from("scene_clips").select("story_post_id").eq("id", clipId).maybeSingle<{ story_post_id: string | null }>();
  if (!clip) return "Ausschnitt nicht gefunden.";
  if (!clip.story_post_id) return "Die Szene gibt es nicht mehr.";
  const { data: chatId, error } = await supabase.rpc("open_scene_chat", { p_story_post_id: clip.story_post_id });
  if (error || !chatId) return error?.message === "Keine Berechtigung" ? "Der Chat ist nur für Mitspielende dieser Szene." : (error?.message ?? "Der Chat konnte nicht geöffnet werden.");
  return sendAccountMessage(chatId as string, "", undefined, null, null, { clipId });
}

const dateTime = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

// Ausschnitt als Wiki-Seite der Art „Wichtiger Moment“ für alle in der Welt zeigen (feste Kopie des Wortlauts; der private Ausschnitt bleibt unverändert).
export async function publishClipToWiki(clipId: string): Promise<{ error: string } | { ok: true; pageId: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };

  const { data: clip } = await supabase
    .from("scene_clips")
    .select("id, title, note, scene_title, story_post_id, items, wiki_page_id")
    .eq("id", clipId)
    .maybeSingle<{ id: string; title: string; note: string | null; scene_title: string; story_post_id: string | null; items: ClipItem[]; wiki_page_id: string | null }>();
  if (!clip) return { error: "Ausschnitt nicht gefunden." };
  if (clip.wiki_page_id) {
    const { data: existing } = await supabase.from("wiki_pages").select("id").eq("id", clip.wiki_page_id).maybeSingle();
    if (existing) return { ok: true, pageId: existing.id };
  }
  if (!clip.story_post_id) return { error: "Die Szene gibt es nicht mehr." };

  const { data: scene } = await supabase.from("story_posts").select("world_id, is_private").eq("id", clip.story_post_id).maybeSingle<{ world_id: string; is_private: boolean }>();
  if (!scene) return { error: "Die Szene gibt es nicht mehr." };
  if (scene.is_private) return { error: "Aus geheimen Szenen kann nichts ins Wiki." };

  // Die Seitenart gibt es in jeder Welt; falls sie gelöscht wurde, wird sie wieder angelegt
  const { data: type } = await supabase.from("wiki_types").select("id").eq("world_id", scene.world_id).eq("id", "wichtiger_moment").maybeSingle();
  if (!type) {
    const { error: typeError } = await supabase.from("wiki_types").insert({
      world_id: scene.world_id,
      id: "wichtiger_moment",
      label: "Wichtiger Moment",
      plural: "Wichtige Momente",
      icon: "🔖",
      color: "gold",
      hint: "Ausschnitte aus Szenen für alle",
      fields: ["Szene"],
      outline: [],
      portrait: false,
      sort_order: 8,
      created_by: user.id,
    });
    if (typeError && typeError.code !== "23505") return { error: typeError.message };
  }

  const content = sanitizePostHtml(
    clip.items.map((i) => `<h3>${escapeHtml(i.author)}</h3><p><em>${escapeHtml(dateTime.format(new Date(i.at)))}</em></p>${i.html}`).join(""),
  );
  const { data: page, error } = await supabase
    .from("wiki_pages")
    .insert({
      world_id: scene.world_id,
      category: "sonstiges",
      title: clip.title,
      lead: clip.note?.replace(/\s+/g, " ").trim().slice(0, 300) || null,
      content,
      page_type: "wichtiger_moment",
      fields: clip.scene_title ? [{ icon: "", title: "Szene", text: clip.scene_title.slice(0, 300) }] : [],
      source_story_id: clip.story_post_id,
      created_by: user.id,
    })
    .select("id")
    .single<{ id: string }>();
  if (error || !page) return { error: error?.message ?? "Wiki-Seite konnte nicht angelegt werden." };

  await supabase.from("scene_clips").update({ wiki_page_id: page.id }).eq("id", clip.id);
  revalidatePath("/wiki", "layout");
  return { ok: true, pageId: page.id };
}

const pdfDate = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

// Markierte Nachrichten oder Textstellen einer Szene gleich als PDF holen (ohne sie vorher zu speichern); der Browser lädt die Datei herunter
export async function exportSelectionPdf(source: { storyPostId: string; entryIds: string[]; excerpts?: Record<string, string> }): Promise<{ error: string } | { file: string; base64: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };
  if (!/^[0-9a-f-]{36}$/i.test(source.storyPostId) || source.entryIds.length === 0) return { error: "Keine Auswahl." };
  const { data: scene } = await supabase.from("story_posts").select("title").eq("id", source.storyPostId).maybeSingle<{ title: string }>();
  if (!scene) return { error: "Szene nicht gefunden." };
  const items = await loadEntryItems(supabase, source.storyPostId, source.entryIds);
  if (items.length === 0) return { error: "Die gewählten Nachrichten wurden nicht gefunden." };
  const excerpts = source.excerpts && Object.keys(source.excerpts).length > 0 ? source.excerpts : null;
  let pdfItems: { author: string; at: string; text: string; quote?: boolean }[];
  if (excerpts) {
    const picked = pickExcerptItems(items, excerpts);
    if ("error" in picked) return picked;
    pdfItems = picked.map((p) => ({ author: p.author, at: pdfDate.format(new Date(p.at)), text: p.text, quote: true }));
  } else {
    pdfItems = items.map((i) => ({ author: i.author, at: pdfDate.format(new Date(i.at)), text: stripHtmlKeepBreaks(i.html) }));
  }
  const bytes = await buildClipsPdf({
    title: scene.title,
    subtitle: excerpts ? "Ausgewählte Textstellen" : "Ausgewählte Nachrichten",
    clips: [{ title: "", meta: "", note: null, items: pdfItems }],
  });
  return { file: exportFileName(`${scene.title}_Auswahl`, "pdf"), base64: Buffer.from(bytes).toString("base64") };
}
