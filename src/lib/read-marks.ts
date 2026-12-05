// Was in diesem Browser gerade gelesen wurde. Alle Ungelesen-Zähler fragen hier nach, damit eine noch alte Serverantwort
// (Chatliste im Layout, Zurück-Navigation, eine Zählung, die das Speichern überholt hat) nichts Gelesenes wieder als neu zeigt.
//
// Lesezeitpunkte kommen immer aus der Zeit der letzten gelesenen Nachricht (Datenbankzeit), nie aus der Uhr des Geräts:
// eine nachgehende Uhr speicherte sonst „gelesen bis“ vor der Nachricht, und der Chat blieb für immer ungelesen.

export type ChatKind = "account" | "rp";

export type ReadEvent = { kind: ChatKind; chatId: string; upTo: number; links: string[] };

const marks = new Map<string, number>(); // `${kind}:${chatId}` → gelesen bis (ms)
const written = new Map<string, number>(); // je Ansicht (mit Charakter): schon gespeichert bis
const linkMarks = new Map<string, number>(); // Benachrichtigungs-Ziel → gelesen bis
const caches = new Map<string, Record<string, number>>();
const pending = new Set<Promise<void>>();
const listeners = new Set<(event: ReadEvent) => void>();
let version = 0;

// „Gelesen bis“ zu einer Nachricht: eine Millisekunde später, damit Nachkommastellen der Datenbank nicht dazwischenfallen
export function readUpToMs(createdAt: string): number {
  return Date.parse(createdAt) + 1;
}

// Neueste vom Server bestätigte Nachricht, die als gelesen gelten kann (null, wenn es keine gibt)
export function newestAt<T extends { created_at: string; pending?: boolean }>(messages: T[], counts: (m: T) => boolean): string | null {
  let best: string | null = null;
  for (const m of messages) {
    if (m.pending || !counts(m)) continue;
    if (!best || Date.parse(m.created_at) > Date.parse(best)) best = m.created_at;
  }
  return best;
}

function emit(event: ReadEvent) {
  for (const [key, counts] of caches) {
    if (!(event.chatId in counts)) continue;
    const next = { ...counts };
    delete next[event.chatId];
    caches.set(key, next);
  }
  for (const listener of [...listeners]) listener(event);
}

function raise(map: Map<string, number>, key: string, value: number) {
  if (value > (map.get(key) ?? 0)) map.set(key, value);
}

// Gelesen merken und speichern. `write` bekommt den Zeitpunkt und meldet, ob das Speichern geklappt hat.
export function recordRead(
  read: { kind: ChatKind; chatId: string; createdAt: string; characterId?: string | null; links: string[] },
  write: (upTo: string) => Promise<boolean>,
) {
  const upTo = readUpToMs(read.createdAt);
  if (!Number.isFinite(upTo)) return;
  const view = `${read.kind}:${read.chatId}:${read.characterId ?? ""}`;
  if ((written.get(view) ?? 0) >= upTo) return;
  written.set(view, upTo);
  raise(marks, `${read.kind}:${read.chatId}`, upTo);
  for (const link of read.links) raise(linkMarks, link, upTo);
  version++;
  const job: Promise<void> = write(new Date(upTo).toISOString())
    .catch(() => false)
    .then((ok) => {
      // Nicht gespeichert (z. B. offline): beim nächsten Anlass erneut versuchen
      if (!ok && written.get(view) === upTo) written.delete(view);
    })
    .finally(() => {
      pending.delete(job);
      version++;
    });
  pending.add(job);
  emit({ kind: read.kind, chatId: read.chatId, upTo, links: read.links });
}

// Anderswo gelesen (anderes Gerät oder anderer Tab): die Datenbank weiß es schon, hier nur merken
export function noteRead(kind: ChatKind, chatId: string, lastReadAt: string) {
  const upTo = Date.parse(lastReadAt);
  const key = `${kind}:${chatId}`;
  if (!Number.isFinite(upTo) || upTo <= (marks.get(key) ?? 0)) return;
  marks.set(key, upTo);
  version++;
  emit({ kind, chatId, upTo, links: [] });
}

// Ist alles bis zu diesem Zeitpunkt (neueste ungelesene Nachricht) hier schon gelesen worden?
export function isChatRead(kind: ChatKind, chatId: string, at: string | null | undefined): boolean {
  const mark = marks.get(`${kind}:${chatId}`);
  return !!mark && !!at && Date.parse(at) <= mark;
}

export function isLinkRead(link: string, createdAt: string): boolean {
  const mark = linkMarks.get(link);
  return !!mark && Date.parse(createdAt) <= mark;
}

export function subscribeReads(listener: (event: ReadEvent) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

// Lesezeitpunkte aus der Datenbank um das ergänzen, was hier gerade gelesen wurde
export function mergeReads(kind: ChatKind, reads: { chat_id: string; last_read_at: string }[]): { chat_id: string; last_read_at: string }[] {
  const merged = new Map(reads.map((r) => [r.chat_id, r.last_read_at]));
  for (const [key, mark] of marks) {
    if (!key.startsWith(`${kind}:`)) continue;
    const chatId = key.slice(kind.length + 1);
    const known = merged.get(chatId);
    if (!known || Date.parse(known) < mark) merged.set(chatId, new Date(mark).toISOString());
  }
  return [...merged].map(([chat_id, last_read_at]) => ({ chat_id, last_read_at }));
}

// Zählung holen, die kein Speichern überholt: erst laufende Speicherungen abwarten; wurde währenddessen gelesen, noch einmal
export async function countAfterReads<T>(fetchCounts: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await Promise.all([...pending]);
    const before = version;
    const result = await fetchCounts();
    if (before === version || attempt >= 2) return result;
  }
}

// Startwert eines Zählers, der neu eingebaut wird: der zuletzt gezählte Stand, sonst der (vielleicht alte) Serverstand ohne
// die Chats, die inzwischen hier gelesen wurden
export function startCounts(cacheKey: string, kind: ChatKind, initial: Record<string, number>): Record<string, number> {
  return caches.get(cacheKey) ?? Object.fromEntries(Object.entries(initial).filter(([chatId]) => !marks.has(`${kind}:${chatId}`)));
}

export function keepCounts(cacheKey: string, counts: Record<string, number>) {
  caches.set(cacheKey, counts);
}

// Nur für Tests
export function resetReadMarks() {
  marks.clear();
  written.clear();
  linkMarks.clear();
  caches.clear();
  pending.clear();
  listeners.clear();
  version = 0;
}
