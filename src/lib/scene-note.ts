import { escapeHtml } from "@/lib/character-links";

// Notizen aus Szenen im Wiki: stehen unter dieser Überschrift am Ende einer Seite, jede mit Link zur Stelle in der Szene.
export const SCENE_NOTE_HEADING = "<h2>Aus Szenen</h2>";

const UUID = /^[0-9a-f-]{36}$/i;

export function sceneNoteLine(note: string, scene: { id: string; title: string }, entryId: string | null): string {
  const anchor = entryId && UUID.test(entryId) ? `#beitrag-${entryId}` : "";
  return `<p>${escapeHtml(note)} <a href="/story/${scene.id}${anchor}">Szene: ${escapeHtml(scene.title)}</a></p>`;
}

// Markierter Text als Titel einer neuen Seite: nur wenn er wie ein Name aussieht (kurz, kein ganzer Satz), sonst leer.
export function titleFromSelection(text: string): string {
  const t = text.replace(/\s+/g, " ").trim().replace(/^[„“"'»«‚‘(]+|[“”"'»«‘’),.;:!?]+$/g, "").trim();
  if (t.length < 2 || t.length > 60) return "";
  if (t.split(" ").length > 6) return "";
  if (/[.!?]\s/.test(t)) return "";
  return t;
}

// Adresse von „Neue Seite“: Formular für einen neuen Artikel mit Titel und dem Zitat samt Link zur Szene.
// Ohne eigenen Titel wird der markierte Text zum Titel, wenn er wie ein Name aussieht.
export function newPageFromSelectionHref(text: string, sceneId: string, entryId: string | null, ownTitle?: string): string {
  // Komma, Semikolon oder Doppelpunkt am Ende gehören nicht ins Zitat (Satzende-Zeichen bleiben)
  const quote = text.replace(/\s+/g, " ").trim().replace(/[,;:]+$/, "").slice(0, 600);
  const params = new URLSearchParams();
  const title = ownTitle?.replace(/\s+/g, " ").trim().slice(0, 200) || titleFromSelection(quote);
  if (title) params.set("title", title);
  params.set("zitat", quote);
  params.set("szene", sceneId);
  if (entryId && UUID.test(entryId)) params.set("beitrag", entryId);
  return `/wiki/new?${params.toString()}`;
}
