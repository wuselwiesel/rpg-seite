import { stripHtmlKeepBreaks, type ClipItem } from "@/lib/clips";

// Zitate im Wiki: gemeinsame Sammlung je Welt, Wortlaut als Kopie (Absender:in und Text je Nachricht).

export type WikiQuoteItem = { author: string; text: string };

export type WikiQuoteCollection = { id: string; name: string; created_by: string | null };

export type WikiQuote = {
  id: string;
  collection_id: string;
  story_post_id: string | null;
  scene_title: string;
  entry_ids: string[];
  items: WikiQuoteItem[];
  note: string | null;
  created_by: string | null;
  created_at: string;
};

export const MAX_QUOTE_TEXT = 1500;
export const MAX_QUOTE_ITEMS = 12;
export const MAX_QUOTE_NOTE = 500;
export const MAX_COLLECTION_NAME = 60;

export const DEFAULT_QUOTE_COLLECTIONS = ["Lieblingszitate", "Liebeserklärungen", "Drohungen", "Lustiges"];

// Name einer Sammlung: Leerraum zusammengefasst und gekürzt
export function cleanCollectionName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, MAX_COLLECTION_NAME);
}

// Ganze Nachrichten als Zitat: Text mit Absätzen, ohne Formatierung
export function quoteItemsFromEntries(items: ClipItem[]): WikiQuoteItem[] {
  return items
    .slice(0, MAX_QUOTE_ITEMS)
    .map((i) => ({ author: i.author, text: stripHtmlKeepBreaks(i.html).slice(0, MAX_QUOTE_TEXT).trim() }))
    .filter((i) => i.text.length > 0);
}

// Markierte Textstellen als Zitat
export function quoteItemsFromExcerpts(picked: { author: string; text: string }[]): WikiQuoteItem[] {
  return picked
    .slice(0, MAX_QUOTE_ITEMS)
    .map((p) => ({ author: p.author, text: p.text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_QUOTE_TEXT).trim() }))
    .filter((i) => i.text.length > 0);
}

// Aufeinanderfolgende Stellen derselben Person werden unter einem Namen gezeigt
export function groupByAuthor(items: WikiQuoteItem[]): { author: string; texts: string[] }[] {
  const groups: { author: string; texts: string[] }[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.author === item.author) last.texts.push(item.text);
    else groups.push({ author: item.author, texts: [item.text] });
  }
  return groups;
}

// Zitate einer Sammlung (oder alle bei null), neueste zuerst
export function quotesIn(quotes: WikiQuote[], collectionId: string | null): WikiQuote[] {
  return quotes.filter((q) => collectionId === null || q.collection_id === collectionId).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function countByCollection(quotes: WikiQuote[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const q of quotes) counts.set(q.collection_id, (counts.get(q.collection_id) ?? 0) + 1);
  return counts;
}

// Suche in Text, Absender:in, Szene und Notiz
export function matchesQuery(quote: WikiQuote, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [quote.scene_title, quote.note ?? "", ...quote.items.flatMap((i) => [i.author, i.text])].join("\n").toLowerCase();
  return haystack.includes(q);
}
