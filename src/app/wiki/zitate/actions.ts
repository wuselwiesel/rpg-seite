"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { loadEntryItems, pickExcerptItems } from "@/lib/clip-server";
import { MAX_QUOTE_ITEMS, MAX_QUOTE_NOTE, cleanCollectionName, quoteItemsFromEntries, quoteItemsFromExcerpts } from "@/lib/wiki-quotes";

type Client = Awaited<ReturnType<typeof createClient>>;

// Sammlung der Welt mit diesem Namen (Groß- und Kleinschreibung egal) oder neu angelegt
async function ensureQuoteCollection(supabase: Client, worldId: string, userId: string, name: string): Promise<{ id: string } | { error: string }> {
  const { data: existing } = await supabase.from("wiki_quote_collections").select("id, name").eq("world_id", worldId);
  const found = existing?.find((c) => (c.name as string).toLowerCase() === name.toLowerCase());
  if (found) return { id: found.id as string };
  const { data: created, error } = await supabase
    .from("wiki_quote_collections")
    .insert({ world_id: worldId, name, position: existing?.length ?? 0, created_by: userId })
    .select("id")
    .single<{ id: string }>();
  if (error || !created) {
    // Gleichzeitig angelegt: dann gibt es sie jetzt
    if (error?.code === "23505") {
      const { data: again } = await supabase.from("wiki_quote_collections").select("id, name").eq("world_id", worldId);
      const hit = again?.find((c) => (c.name as string).toLowerCase() === name.toLowerCase());
      if (hit) return { id: hit.id as string };
    }
    return { error: error?.code === "42501" ? "Du darfst im Wiki hier nichts anlegen." : (error?.message ?? "Sammlung konnte nicht angelegt werden.") };
  }
  return { id: created.id };
}

// Markierte Textstellen oder ganze Nachrichten einer Szene als Zitat ins Wiki der Welt legen (für alle sichtbar, nicht aus geheimen Szenen).
export async function saveWikiQuote(input: {
  storyPostId: string;
  entryIds: string[];
  // Nur markierte Textstellen statt ganzer Nachrichten (Nachrichten-ID → Text)
  excerpts?: Record<string, string>;
  collectionName: string;
  note: string;
}): Promise<{ error: string } | { ok: true }> {
  const name = cleanCollectionName(input.collectionName);
  if (!name) return { error: "Bitte eine Sammlung angeben." };
  if (!/^[0-9a-f-]{36}$/i.test(input.storyPostId) || input.entryIds.length === 0) return { error: "Keine Auswahl." };
  if (input.entryIds.length > MAX_QUOTE_ITEMS) return { error: `Ein Zitat kann höchstens ${MAX_QUOTE_ITEMS} Nachrichten enthalten.` };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Nicht angemeldet." };

  const { data: scene } = await supabase.from("story_posts").select("title, world_id, is_private").eq("id", input.storyPostId).maybeSingle<{ title: string; world_id: string; is_private: boolean }>();
  if (!scene) return { error: "Szene nicht gefunden." };
  if (scene.is_private) return { error: "Aus geheimen Szenen kann nichts ins Wiki." };

  const loaded = await loadEntryItems(supabase, input.storyPostId, input.entryIds);
  if (!loaded.length) return { error: "Die gewählten Nachrichten wurden nicht gefunden." };
  let items;
  if (input.excerpts && Object.keys(input.excerpts).length > 0) {
    const picked = pickExcerptItems(loaded, input.excerpts);
    if ("error" in picked) return picked;
    items = quoteItemsFromExcerpts(picked);
  } else {
    items = quoteItemsFromEntries(loaded);
  }
  if (items.length === 0) return { error: "Da steht kein Text zum Speichern." };

  const collection = await ensureQuoteCollection(supabase, scene.world_id, user.id, name);
  if ("error" in collection) return collection;

  const { error } = await supabase.from("wiki_quotes").insert({
    world_id: scene.world_id,
    collection_id: collection.id,
    story_post_id: input.storyPostId,
    scene_title: scene.title,
    entry_ids: loaded.map((i) => i.id),
    items,
    note: input.note.trim().slice(0, MAX_QUOTE_NOTE) || null,
    created_by: user.id,
  });
  if (error) return { error: error.code === "42501" ? "Du darfst im Wiki hier nichts anlegen." : error.message };
  revalidatePath("/wiki/zitate");
  return { ok: true };
}

export async function createQuoteCollection(worldId: string, name: string): Promise<string | null> {
  const clean = cleanCollectionName(name);
  if (!clean) return "Bitte einen Namen angeben.";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const r = await ensureQuoteCollection(supabase, worldId, user.id, clean);
  if ("error" in r) return r.error;
  revalidatePath("/wiki/zitate");
  return null;
}

export async function renameQuoteCollection(collectionId: string, name: string): Promise<string | null> {
  const clean = cleanCollectionName(name);
  if (!clean) return "Bitte einen Namen angeben.";
  const supabase = await createClient();
  const { error, count } = await supabase.from("wiki_quote_collections").update({ name: clean }, { count: "exact" }).eq("id", collectionId);
  if (error) return error.code === "23505" ? "So eine Sammlung gibt es schon." : error.message;
  if (!count) return "Das darf nur, wer die Sammlung angelegt hat, oder die Leitung der Welt.";
  revalidatePath("/wiki/zitate");
  return null;
}

// Löscht auch alle Zitate darin
export async function deleteQuoteCollection(collectionId: string): Promise<string | null> {
  const supabase = await createClient();
  const { error, count } = await supabase.from("wiki_quote_collections").delete({ count: "exact" }).eq("id", collectionId);
  if (error) return error.message;
  if (!count) return "Das darf nur, wer die Sammlung angelegt hat, oder die Leitung der Welt.";
  revalidatePath("/wiki/zitate");
  return null;
}

export async function deleteWikiQuote(quoteId: string): Promise<string | null> {
  const supabase = await createClient();
  const { error, count } = await supabase.from("wiki_quotes").delete({ count: "exact" }).eq("id", quoteId);
  if (error) return error.message;
  if (!count) return "Das darf nur, wer das Zitat gespeichert hat, oder die Leitung der Welt.";
  revalidatePath("/wiki/zitate");
  return null;
}

export async function moveWikiQuote(quoteId: string, collectionId: string): Promise<string | null> {
  const supabase = await createClient();
  const { error, count } = await supabase.from("wiki_quotes").update({ collection_id: collectionId }, { count: "exact" }).eq("id", quoteId);
  if (error) return error.message;
  if (!count) return "Das darf nur, wer das Zitat gespeichert hat, oder die Leitung der Welt.";
  revalidatePath("/wiki/zitate");
  return null;
}

export async function updateWikiQuoteNote(quoteId: string, note: string): Promise<string | null> {
  const supabase = await createClient();
  const { error, count } = await supabase.from("wiki_quotes").update({ note: note.trim().slice(0, MAX_QUOTE_NOTE) || null }, { count: "exact" }).eq("id", quoteId);
  if (error) return error.message;
  if (!count) return "Das darf nur, wer das Zitat gespeichert hat, oder die Leitung der Welt.";
  revalidatePath("/wiki/zitate");
  return null;
}
