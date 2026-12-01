import { stripHtml } from "@/lib/strip-html";

// Ausschnitte aus Szenen („Wichtige Momente“): Kopie des Wortlauts, Sprunglink, Text für den Export und Zitate im Szenen-Chat.

export type ClipItem = { id: string; author: string; html: string; at: string };

export type Clip = {
  id: string;
  title: string;
  note: string | null;
  scene_title: string;
  story_post_id: string | null;
  items: ClipItem[];
  created_at: string;
  // Wiki-Seite („Wichtiger Moment“), die aus diesem Ausschnitt entstanden ist
  wiki_page_id?: string | null;
};

// Zitat in einer Chat-Nachricht des Szenen-Chats (Kopie, damit es auch nach Änderungen lesbar bleibt)
export type ChatQuote = {
  storyPostId: string | null;
  entryIds: string[];
  clipId?: string;
  title?: string | null;
  // Markierter Textausschnitt statt ganzer Nachricht: wird als Zitat mit Anführungszeichen gezeigt
  excerpt?: boolean;
  items: { author: string; text: string }[];
};

const MAX_ITEM_TEXT = 220;

export function quoteSnippet(html: string, max = MAX_ITEM_TEXT): string {
  const text = stripHtml(html);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Link zurück in die Szene: scrollt zur ersten Nachricht und hebt alle hervor (siehe ScrollToEntry)
export function clipJumpHref(storyPostId: string, entryIds: string[]): string {
  const ids = entryIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (ids.length === 0) return `/story/${storyPostId}`;
  return `/story/${storyPostId}?hervor=${ids.join(",")}#beitrag-${ids[0]}`;
}

const dateFormat = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dayFormat = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" });

export function clipToText(clip: Clip): string {
  const lines = [clip.title];
  const meta = [clip.scene_title ? `Szene: ${clip.scene_title}` : null, `gespeichert am ${dayFormat.format(new Date(clip.created_at))}`].filter(Boolean);
  lines.push(meta.join(" · "));
  if (clip.note?.trim()) lines.push("", `Notiz: ${clip.note.trim()}`);
  for (const item of clip.items) {
    lines.push("", `${item.author}, ${dateFormat.format(new Date(item.at))}`, stripHtmlKeepBreaks(item.html));
  }
  return lines.join("\n");
}

export function collectionToText(name: string, characterName: string, clips: Clip[]): string {
  const head = `${name} (${characterName})`;
  const body = clips.map((c) => clipToText(c)).join("\n\n----------------------------------------\n\n");
  return clips.length ? `${head}\n${"=".repeat(head.length)}\n\n${body}\n` : `${head}\n${"=".repeat(head.length)}\n\nNoch keine Ausschnitte.\n`;
}

// Absätze und Zeilenumbrüche bleiben als Zeilen erhalten
export function stripHtmlKeepBreaks(html: string): string {
  return html
    .replace(/<\/(p|h[1-6]|li|blockquote|div)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Vorschlag für den Titel: Textanfang der ersten Nachricht
export function defaultClipTitle(items: { html: string }[], sceneTitle: string): string {
  const first = items[0] ? quoteSnippet(items[0].html, 50) : "";
  return first || sceneTitle || "Ausschnitt";
}

// Chat-Zitat aus Ausschnitt-Einträgen bauen
export function quoteFromItems(storyPostId: string | null, items: ClipItem[], opts: { clipId?: string; title?: string | null } = {}): ChatQuote {
  return {
    storyPostId,
    entryIds: items.map((i) => i.id),
    clipId: opts.clipId,
    title: opts.title ?? null,
    items: items.slice(0, 6).map((i) => ({ author: i.author, text: quoteSnippet(i.html) })),
  };
}

export const MAX_EXCERPT = 600;

// Klartext einer Nachricht (Entities aufgelöst), zum Prüfen von Textausschnitten
export function plainText(html: string): string {
  return stripHtml(html).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

// Nur Buchstaben und Ziffern, klein: damit Satzzeichen, Leerraum und eigene Emojis den Vergleich nicht stören
const letters = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

// Steht der Ausschnitt tatsächlich in der Nachricht?
export function excerptInHtml(html: string, excerpt: string): boolean {
  const needle = letters(excerpt);
  return needle.length > 0 && letters(plainText(html)).includes(needle);
}

// Chat-Zitat aus markierten Textausschnitten (Autor:in und Text je Nachricht)
export function quoteFromExcerpts(storyPostId: string | null, items: { id: string; author: string; text: string }[]): ChatQuote {
  return {
    storyPostId,
    entryIds: items.map((i) => i.id),
    excerpt: true,
    items: items.slice(0, 6).map((i) => ({ author: i.author, text: i.text.replace(/\s+/g, " ").trim().slice(0, MAX_EXCERPT) })),
  };
}

// Eingabe für das PDF: gespeicherte Ausschnitte (Wortlaut als Text mit Absätzen)
export function clipsToPdfInput(title: string, subtitle: string, clips: Clip[]): import("@/lib/clips-pdf").ClipsPdfInput {
  return {
    title,
    subtitle,
    clips: clips.map((c) => ({
      title: c.title,
      meta: [c.scene_title && `Szene: ${c.scene_title}`, `gespeichert am ${dayFormat.format(new Date(c.created_at))}`].filter(Boolean).join(" · "),
      note: c.note?.trim() || null,
      items: c.items.map((i) => ({ author: i.author, at: dateFormat.format(new Date(i.at)), text: stripHtmlKeepBreaks(i.html) })),
    })),
  };
}
