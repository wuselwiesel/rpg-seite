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
