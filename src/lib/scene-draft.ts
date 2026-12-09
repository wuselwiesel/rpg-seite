import { takeUnsent } from "./unsent";

type Store = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

function contentOf(raw: string | null): string {
  try {
    const content: unknown = JSON.parse(raw ?? "{}")?.content;
    return typeof content === "string" ? content : "";
  } catch {
    return "";
  }
}

// Eine Szene hat ein Schreibfeld, egal wer gerade schreibt. Früher gab es je Charakter (und für Erzähler:in) einen eigenen
// Entwurf: Was davon noch im Browser liegt, wird hintereinander in den gemeinsamen Entwurf übernommen, damit nichts verloren geht.
export function mergeSceneDrafts(store: Store, storyPostId: string) {
  const base = `draft:entry:${storyPostId}`;
  const old: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key?.startsWith(`${base}:`)) old.push(key);
  }
  if (old.length > 0) {
    const texts = new Set([base, ...old].map((key) => contentOf(store.getItem(key))).filter(Boolean));
    if (texts.size > 0) store.setItem(base, JSON.stringify({ content: [...texts].join("") }));
    for (const key of old) store.removeItem(key);
  }

  const bundle = `draft:bundle:${storyPostId}`;
  const narratorBundle = store.getItem(`${bundle}:narrator`);
  if (narratorBundle !== null && store.getItem(bundle) === null) {
    store.setItem(bundle, narratorBundle);
    store.removeItem(`${bundle}:narrator`);
  }
}

const hasText = (html: unknown) => typeof html === "string" && html.replace(/<[^>]*>/g, "").trim().length > 0;

// Schlüssel für noch nicht bestätigte Nachrichten einer Szene (siehe unsent.ts)
export const sceneUnsentKey = (storyPostId: string) => `entry:${storyPostId}`;

// Was beim Absenden vorgemerkt wird: der Text des Schreibfelds und die gebündelten Abschnitte. "" = es gibt nichts zu merken.
export function sceneUnsentValue(content: string, segments: { html: string }[]): string {
  const segs = segments.some((sg) => hasText(sg.html)) ? segments : [];
  if (!hasText(content) && segs.length === 0) return "";
  return JSON.stringify({ content: hasText(content) ? content : "", segments: segs });
}

// Beim Öffnen der Szene: Nachrichten, die nie vom Server bestätigt wurden (Seite beim Senden neu geladen oder geschlossen, Server hängt),
// werden vor den aktuellen Entwurf gelegt. Gibt true zurück, wenn etwas zurückgekommen ist.
export function recoverUnsentScene(store: Store, storyPostId: string): boolean {
  const entries = takeUnsent(store, sceneUnsentKey(storyPostId));
  let content = "";
  const segments: unknown[] = [];
  for (const raw of entries) {
    try {
      const parsed = JSON.parse(raw) as { content?: unknown; segments?: unknown };
      if (hasText(parsed.content)) content += parsed.content as string;
      if (Array.isArray(parsed.segments)) segments.push(...parsed.segments);
    } catch {
      // kaputter Eintrag: ignorieren
    }
  }
  if (!content && segments.length === 0) return false;

  if (content) {
    const base = `draft:entry:${storyPostId}`;
    store.setItem(base, JSON.stringify({ content: content + contentOf(store.getItem(base)) }));
  }
  if (segments.length > 0) {
    const key = `draft:bundle:${storyPostId}`;
    let existing: unknown[] = [];
    try {
      const raw = JSON.parse(store.getItem(key) ?? "{}")?.segments;
      const parsed: unknown = typeof raw === "string" && raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) existing = parsed;
    } catch {
      // kein brauchbarer Entwurf
    }
    store.setItem(key, JSON.stringify({ segments: JSON.stringify([...segments, ...existing]) }));
  }
  return true;
}
