// Noch nicht bestätigte Nachrichten: Beim Absenden wandert der Text hierher, bis der Server geantwortet hat.
// Wird die Seite in der Zwischenzeit neu geladen oder geschlossen (Server hängt, Netz weg), liegt der Text noch im Browser und
// kommt beim nächsten Öffnen des Schreibfelds zurück. Ohne Netz und ohne Serverantwort geht so nichts verloren.
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Entry = { id: string; value: string; at: number };

// Nach einer Woche ist ein unbestätigter Text kaum noch gewollt
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const storeKey = (key: string) => `unsent:${key}`;

function read(store: Store, key: string): Entry[] {
  try {
    const parsed: unknown = JSON.parse(store.getItem(storeKey(key)) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e): e is Entry => typeof e?.id === "string" && typeof e?.value === "string" && typeof e?.at === "number");
  } catch {
    return [];
  }
}

function write(store: Store, key: string, entries: Entry[]) {
  try {
    if (entries.length > 0) store.setItem(storeKey(key), JSON.stringify(entries));
    else store.removeItem(storeKey(key));
  } catch {
    // ohne Speicher bleibt der Text nur im Arbeitsspeicher
  }
}

// Text vormerken. Gibt eine Kennung zurück, mit der er nach der Antwort des Servers wieder freigegeben wird ("" = nichts vorgemerkt).
export function holdUnsent(store: Store, key: string, value: string, now = Date.now()): string {
  if (!value.trim()) return "";
  const id = `${now}-${Math.random().toString(36).slice(2, 8)}`;
  write(store, key, [...read(store, key), { id, value, at: now }]);
  return id;
}

// Der Server hat geantwortet (Erfolg oder Fehler, bei Fehlern kommt der Text ohnehin ins Schreibfeld zurück)
export function releaseUnsent(store: Store, key: string, id: string) {
  if (!id) return;
  write(
    store,
    key,
    read(store, key).filter((e) => e.id !== id),
  );
}

// Alles Vorgemerkte holen (älteste zuerst) und aus dem Speicher nehmen
export function takeUnsent(store: Store, key: string, now = Date.now()): string[] {
  const entries = read(store, key);
  if (entries.length === 0) return [];
  write(store, key, []);
  return entries
    .filter((e) => now - e.at < MAX_AGE_MS)
    .sort((a, b) => a.at - b.at)
    .map((e) => e.value);
}
