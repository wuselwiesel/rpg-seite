// Was der Kalender aus Szenen, Kapiteln, Ereignissen und Geburtstagen zusammenrechnet.
import { dayDiff } from "./calendar-grid";
import { daysToFullMoon } from "./moon";
import { fullDay } from "./scene-clock";
import { isStandardCalendar, monthName, sortKey, type EventDate, type WikiCalendar } from "./wiki-calendar";
import type { ClockDate } from "./world-clock";

// ---- An welchem Tag eine Szene gerade spielt ----

export type ChapterDay = { id: string; title: string; day: EventDate | null };

// Der Tag des neuesten Kapitels mit genauem Tag, sonst der Tag der Szene. `chapters` in der Reihenfolge der Szene.
// Ein Kapitel, bei dem nur Jahr oder Monat steht, verdrängt keinen genauen Tag.
export function currentSceneDay(sceneDay: EventDate | null, chapters: ChapterDay[]): { day: EventDate | null; chapter: { id: string; title: string } | null } {
  for (let i = chapters.length - 1; i >= 0; i--) {
    const c = chapters[i];
    if (fullDay(c.day)) return { day: c.day, chapter: { id: c.id, title: c.title } };
  }
  return { day: sceneDay, chapter: null };
}

// ---- Anschluss: Wann spielte das zuletzt Eingetragene? ----

export type DayAnchor = { title: string; day: ClockDate };

// Der späteste genaue Tag aus einer Liste
export function latestAnchor(items: { title: string; day: EventDate | null }[]): DayAnchor | null {
  let best: DayAnchor | null = null;
  for (const item of items) {
    const day = fullDay(item.day);
    if (day && (!best || sortKey(day) >= sortKey(best.day))) best = { title: item.title, day };
  }
  return best;
}

export type DatedScene = {
  id: string;
  title: string;
  createdAt: string;
  previousId: string | null;
  // Charakter, der die Szene bzw. das Kapitel angelegt hat (für die Rechte beim Nachtragen)
  authorId?: string;
  day: EventDate | null;
  // Kapitel in der Reihenfolge der Szene
  chapters: (ChapterDay & { authorId?: string })[];
};

const sceneAnchor = (s: DatedScene) => latestAnchor([{ title: s.title, day: s.day }, ...s.chapters]);

// Zum Nachtragen: Wann spielte, was vor dieser Szene kam? Erst die vorige Szene der Kette, sonst die zuvor angelegte mit Tag.
export function anchorBeforeScene(scenes: DatedScene[], sceneId: string): DayAnchor | null {
  const scene = scenes.find((s) => s.id === sceneId);
  if (!scene) return null;
  const linked = scenes.find((s) => s.id === scene.previousId);
  const direct = linked && sceneAnchor(linked);
  if (direct) return direct;
  const at = Date.parse(scene.createdAt);
  const earlier = scenes.filter((s) => s.id !== sceneId && Date.parse(s.createdAt) < at).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  for (const s of earlier) {
    const anchor = sceneAnchor(s);
    if (anchor) return anchor;
  }
  return null;
}

// Für ein Kapitel: das letzte datierte davor in derselben Szene, sonst der Szenenanfang, sonst was vor der Szene kam
export function anchorBeforeChapter(scenes: DatedScene[], sceneId: string, chapterId: string): DayAnchor | null {
  const scene = scenes.find((s) => s.id === sceneId);
  if (!scene) return null;
  const index = scene.chapters.findIndex((c) => c.id === chapterId);
  const before = [{ title: scene.title, day: scene.day }, ...scene.chapters.slice(0, Math.max(index, 0))];
  for (let i = before.length - 1; i >= 0; i--) {
    const anchor = latestAnchor([before[i]]);
    if (anchor) return anchor;
  }
  return anchorBeforeScene(scenes, sceneId);
}

// ---- Geburtstage (stehen im ChaBo als Angabe „Geburtstag“) ----

export const BIRTHDAY_LABEL = "Geburtstag";
export const isBirthdayLabel = (label: string) => label.trim().toLowerCase() === BIRTHDAY_LABEL.toLowerCase();

export type Birthday = { month: number; day: number };

// Liest „13.9.“, „13.09.2008“, „13. September“ oder „2008-09-13“; das Jahr zählt nicht.
// Monatsnamen eigener Kalender dürfen Leerzeichen, Bindestriche oder Ziffern enthalten („Monat des Raben“).
export function parseBirthday(cal: WikiCalendar, text: string): Birthday | null {
  const value = text.trim();
  const iso = /^\d{3,}-(\d{1,2})-(\d{1,2})$/.exec(value);
  const parts = iso ? [iso[2], iso[1]] : /^(\d{1,2})(?:\s*\.\s*|\s+)(.+)$/.exec(value)?.slice(1);
  if (!parts) return null;
  const day = Number(parts[0]);
  const month = monthNumber(cal, parts[1]);
  const length = cal.months[month - 1]?.days;
  return length && day >= 1 && day <= length ? { month, day } : null;
}

// Monat aus „9“, „9. 2008“, „September 2008“ oder „Sept.“; 0 = keiner
function monthNumber(cal: WikiCalendar, rest: string): number {
  const number = /^(\d{1,2})\.?(?:\s*-?\d+)?$/.exec(rest);
  if (number) return Number(number[1]);
  const text = rest.toLowerCase();
  // Zuerst der ganze Name (längster zuerst), danach höchstens eine Jahreszahl
  const full = cal.months
    .map((m, i) => ({ name: m.name.toLowerCase(), month: i + 1 }))
    .sort((a, b) => b.name.length - a.name.length)
    .find((m) => text.startsWith(m.name) && /^\.?(?:\s+-?\d+)?$/.test(text.slice(m.name.length)));
  if (full) return full.month;
  const short = /^(\p{L}{3,})\.?(?:\s+-?\d+)?$/u.exec(text)?.[1];
  if (!short) return 0;
  const hits = cal.months.flatMap((m, i) => (m.name.toLowerCase().startsWith(short) ? [i + 1] : []));
  return hits.length === 1 ? hits[0] : 0;
}

export const formatBirthday = (cal: WikiCalendar, b: Birthday) => `${b.day}. ${monthName(cal, b.month)}`;

export type CharacterBirthday = Birthday & { characterId: string; name: string };

// ---- Was in der Szene bald ansteht ----

// Vorgemerkt: ein Ereignis aus dem Wiki, das nicht aus einer Szene stammt
export type PlannedEvent = { id: string; title: string; day: EventDate };
export type SceneHint = { key: string; kind: "moon" | "event" | "birthday"; days: number; text: string; href: string | null };

const MOON_AHEAD = 3;
const EVENT_AHEAD = 60;
const BIRTHDAY_AHEAD = 14;
const MAX_EVENT_HINTS = 2;
const MAX_BIRTHDAY_HINTS = 3;

const soon = (days: number) => (days === 0 ? "Heute" : days === 1 ? "Morgen" : `In ${days} Tagen`);

export function sceneHints(cal: WikiCalendar, date: ClockDate, events: PlannedEvent[], birthdays: CharacterBirthday[]): SceneHint[] {
  const hints: SceneHint[] = [];
  if (isStandardCalendar(cal)) {
    const days = daysToFullMoon(date.year, date.month, date.day);
    if (days <= MOON_AHEAD) {
      const text = days === 0 ? "Heute ist Vollmond" : days === 1 ? "Morgen ist Vollmond" : `Vollmond in ${days} Tagen`;
      hints.push({ key: "moon", kind: "moon", days, text, href: null });
    }
  }
  const planned = events
    .flatMap((e) => {
      const day = fullDay(e.day);
      if (!day) return [];
      const days = dayDiff(cal, date, day);
      return days >= 0 && days <= EVENT_AHEAD ? [{ key: `event-${e.id}`, kind: "event" as const, days, text: `${soon(days)}: ${e.title}`, href: `/wiki/${e.id}` }] : [];
    })
    .sort((a, b) => a.days - b.days)
    .slice(0, MAX_EVENT_HINTS);
  const parties = birthdays
    .flatMap((b) => {
      let days = dayDiff(cal, date, { year: date.year, month: b.month, day: b.day });
      if (days < 0) days = dayDiff(cal, date, { year: date.year + 1, month: b.month, day: b.day });
      return days <= BIRTHDAY_AHEAD ? [{ key: `birthday-${b.characterId}`, kind: "birthday" as const, days, text: `${soon(days)} hat ${b.name} Geburtstag`, href: `/characters/${b.characterId}/chabo` }] : [];
    })
    .sort((a, b) => a.days - b.days)
    .slice(0, MAX_BIRTHDAY_HINTS);
  return [...hints, ...planned, ...parties];
}

// ---- Nach Charakter filtern ----

// Die Kapitel, in denen ein Charakter geschrieben hat: ein Kapitel reicht von seiner Marke bis zur nächsten der Szene.
export function chaptersWritten(
  chapters: { id: string; sceneId: string; createdAt: string }[],
  entries: { sceneId: string; createdAt: string }[],
): Set<string> {
  const byScene = new Map<string, { id: string; from: number }[]>();
  for (const c of chapters) byScene.set(c.sceneId, [...(byScene.get(c.sceneId) ?? []), { id: c.id, from: Date.parse(c.createdAt) }]);
  for (const list of byScene.values()) list.sort((a, b) => a.from - b.from);
  const out = new Set<string>();
  for (const e of entries) {
    const at = Date.parse(e.createdAt);
    const hit = byScene.get(e.sceneId)?.findLast((c) => c.from <= at);
    if (hit) out.add(hit.id);
  }
  return out;
}
