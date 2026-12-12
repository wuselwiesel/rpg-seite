// Zu einem bei einer Szene angegebenen Ort gibt es meist eine Wiki-Seite (wird beim Anlegen automatisch erstellt, siehe ensureLocationWikiPage).
// Gleiche Regel wie dort: Titel oder Alternativname.

// Vergleichsform eines Ortsnamens: Groß- und Kleinschreibung, Apostrophe und doppelte Leerzeichen sind egal
// („Lucians Haus“, „Lucian's Haus“ und „Lucian’s Haus“ sind derselbe Ort)
export function placeKey(name: string): string {
  return name.toLowerCase().replace(/['‘’ʼ´`′]/g, "").replace(/\s+/g, " ").trim();
}

export function findLocationPageId(pages: { id: string; title: string; aliases?: string[] }[], location: string | null | undefined): string | null {
  const wanted = placeKey(location ?? "");
  if (!wanted) return null;
  const hit = pages.find((p) => placeKey(p.title) === wanted) ?? pages.find((p) => (p.aliases ?? []).some((a) => placeKey(a) === wanted));
  return hit?.id ?? null;
}

// Schreibweise eines Orts an die vorhandene Wiki-Seite angleichen (nur beim Titel; ein Alternativname bleibt, wie er geschrieben wurde)
export function canonicalLocation(titles: string[], location: string): string {
  const wanted = placeKey(location);
  return titles.find((t) => placeKey(t) === wanted)?.trim() || location;
}
