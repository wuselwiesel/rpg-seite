import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Clock, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getActiveWorld } from "@/lib/worlds";
import { getWikiPageRows, getWikiTypes } from "@/lib/wiki-data";
import { getWikiCalendar } from "@/lib/wiki-calendar-data";
import { getWorldRights } from "@/lib/world-rights";
import { datesFromRow, eventsInMonth, formatLabeled, isStandardCalendar, monthName, placeInMonth, sortKey, type Dated } from "@/lib/wiki-calendar";
import { getDatedChapters } from "@/lib/chapter-dates";
import { relativeDay, WEEKDAYS_LONG, WEEKDAYS_SHORT, weekdayIndex } from "@/lib/calendar-grid";
import { mainPhases, moonOn, moonPath } from "@/lib/moon";
import { clockAt, CLOCK_COLUMNS, type ClockRow } from "@/lib/world-clock";
import { chapterAnchor } from "@/lib/chapters";
import { anchorBeforeChapter, anchorBeforeScene, formatBirthday } from "@/lib/story-calendar";
import { latestOfScenes, loadBirthdays, loadDatedScenes, loadInvolvement } from "@/lib/story-calendar-data";
import { BirthdayForm } from "@/components/birthday-form";
import { PdfButton } from "@/components/pdf-button";
import { WorldClockButton } from "@/components/world-clock/world-clock-button";
import { bodoni, FOCUS, HEADING, ICON_BUTTON, QUIET, QUIET_LINK, TINT, SHEET, SHEET_SHADOW, SOLID } from "@/components/world-clock/style";
import { WikiCrumbs } from "../wiki-crumbs";
import { CalendarEventAdd } from "./event-add";
import { MoonButton, SetClockDay } from "./day-actions";
import { CharacterFilter } from "./character-filter";
import { UndatedList, type UndatedItem } from "./undated-list";

export const metadata = { title: "Kalender" };

type SceneRow = {
  id: string;
  title: string;
  event_year: number | null;
  event_month: number | null;
  event_day: number | null;
  event_end_year: number | null;
  event_end_month: number | null;
  event_end_day: number | null;
};
type Entry = { kind: "wiki" | "scene" | "chapter" | "birthday"; id: string; title: string; labels: { start?: string | null; end?: string | null }; href?: string };
const hrefOf = (e: Entry) => e.href ?? (e.kind === "scene" ? `/story/${e.id}` : `/wiki/${e.id}`);
const KIND = { wiki: "Ereignis", scene: "Szene", chapter: "Kapitel", birthday: "Geburtstag" } as const;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const readInt = (v: string) => {
  const n = Number.parseInt(v, 10);
  return Number.isInteger(n) ? n : null;
};
const field = "rounded-lg border border-line bg-app px-3 py-2 text-sm text-fg outline-none focus:border-accent";

async function loadClock(worldId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("world_clocks").select(CLOCK_COLUMNS).eq("world_id", worldId).maybeSingle<ClockRow>();
  return { row: error ? null : data, now: Date.now() };
}

export default async function WikiCalendarPage({ searchParams }: PageProps<"/wiki/kalender">) {
  const sp = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const world = await getActiveWorld(user.id);
  if (!world) redirect("/worlds");

  const [rows, calendar, types, { data: sceneRows }, chapters, rights, clock, scenes, { data: characterRows }] = await Promise.all([
    getWikiPageRows(world.id),
    getWikiCalendar(world.id),
    getWikiTypes(world.id),
    // Szenen mit Datum stehen im Kalender an ihrem Tag (RLS: nur sichtbare Szenen)
    supabase
      .from("story_posts")
      .select("id, title, event_year, event_month, event_day, event_end_year, event_end_month, event_end_day")
      .eq("world_id", world.id)
      .eq("archived", false)
      .not("event_year", "is", null)
      .returns<SceneRow[]>(),
    getDatedChapters(supabase, world.id),
    getWorldRights(world.id, user.id),
    loadClock(world.id),
    loadDatedScenes(world.id),
    supabase
      .from("characters")
      .select("id, name, owner_id, is_npc, vacant")
      .eq("world_id", world.id)
      .is("deleted_at", null)
      .order("name")
      .limit(1000)
      .returns<{ id: string; name: string; owner_id: string | null; is_npc: boolean; vacant: boolean }[]>(),
  ]);
  const characters = characterRows ?? [];
  const birthdays = await loadBirthdays(supabase, world.id, calendar);

  // „Nur mit diesem Charakter“: Szenen, Kapitel, daraus gemachte Ereignisse und der eigene Geburtstag
  const chosen = characters.find((c) => c.id === first(sp.charakter)) ?? null;
  const involved = chosen ? await loadInvolvement(supabase, world.id, chosen.id) : null;
  const shows = {
    scene: (id: string) => !involved || involved.scenes.has(id),
    chapter: (id: string) => !involved || involved.chapters.has(id),
    wiki: (sourceId: string | null) => !involved || (!!sourceId && involved.scenes.has(sourceId)),
  };

  // Ereignisse aus dem Wiki, Szenen und Kapitel stehen zusammen
  const dated: Dated<Entry>[] = [
    ...rows.filter((r) => shows.wiki(r.source_story_id ?? null)).map((r): Dated<Entry> => ({ kind: "wiki", id: r.id, title: r.title, labels: { start: r.event_label, end: r.event_end_label }, href: r.source_story_id ? (r.source_entry_id ? `/story/${r.source_story_id}#beitrag-${r.source_entry_id}` : `/story/${r.source_story_id}`) : undefined, dates: datesFromRow(r) })),
    ...(sceneRows ?? []).filter((r) => shows.scene(r.id)).map((r): Dated<Entry> => ({ kind: "scene", id: r.id, title: r.title, labels: {}, dates: datesFromRow(r) })),
    ...chapters.filter((c) => shows.chapter(c.id)).map((c): Dated<Entry> => ({ kind: "chapter", id: c.id, title: c.title, labels: {}, href: `/story/${c.sceneId}#${chapterAnchor(c.id)}`, dates: datesFromRow(c) })),
  ].filter((e) => e.dates.start);

  // „Heute“ gibt es nur, wenn jemand die Spieluhr der Welt gestellt hat; sonst wäre es bloß das echte Datum.
  // Ohne gestellte Uhr öffnet der Kalender beim neuesten Eintrag.
  const standard = isStandardCalendar(calendar);
  const time = clockAt(clock.row, calendar, clock.now);
  const today = clock.row?.minute != null && clock.row.anchor_at ? time.date : null;
  const latest = [...dated].sort((a, b) => sortKey(b.dates.start!) - sortKey(a.dates.start!))[0]?.dates.start;
  // Ganz ohne Einträge zeigt er wenigstens den laufenden Monat statt „Januar 1“ (ohne ihn als heute zu markieren)
  const startAt = today ?? latest ?? time.date;

  const n = calendar.months.length;
  // Unten: alles im Jahr in einer Liste oder nach Monaten geordnet (?liste=monate)
  const byMonth = first(sp.liste) === "monate";
  const yearRaw = readInt(first(sp.jahr));
  const monthRaw = readInt(first(sp.monat));
  const year = yearRaw != null && Math.abs(yearRaw) <= 1_000_000 ? yearRaw : (startAt?.year ?? 1);
  const month = monthRaw != null && monthRaw >= 1 && monthRaw <= n ? monthRaw : Math.min(Math.max(startAt?.month ?? 1, 1), n);
  const days = calendar.months[month - 1].days;
  const dayRaw = readInt(first(sp.tag));
  const day = dayRaw != null && dayRaw >= 1 && dayRaw <= days ? dayRaw : null;

  const prev = month === 1 ? { jahr: year - 1, monat: n } : { jahr: year, monat: month - 1 };
  const next = month === n ? { jahr: year + 1, monat: 1 } : { jahr: year, monat: month + 1 };
  const href = (t: { jahr: number; monat: number; tag?: number | null }) => `/wiki/kalender?jahr=${t.jahr}&monat=${t.monat}${t.tag ? `&tag=${t.tag}` : ""}${chosen ? `&charakter=${chosen.id}` : ""}${byMonth ? "&liste=monate" : ""}`;
  const here = href({ jahr: year, monat: month, tag: day });
  // Geburtstage kommen jedes Jahr wieder: im gezeigten Jahr stehen sie neben allem anderen
  const shownBirthdays = birthdays
    .filter((b) => !chosen || b.characterId === chosen.id)
    .map((b): Dated<Entry> => ({ kind: "birthday", id: b.characterId, title: `${b.name} hat Geburtstag`, labels: {}, href: `/characters/${b.characterId}/chabo`, dates: { start: { year, month: b.month, day: b.day }, end: null } }));
  const all = [...dated, ...shownBirthdays];
  const era = calendar.era ? ` ${calendar.era}` : "";
  const name = monthName(calendar, month);
  const away = today && (today.year !== year || today.month !== month);

  const { byDay, general } = placeInMonth(all, year, month, days);
  const moons = new Map(standard ? mainPhases(year, month).map((p) => [p.day, p.phase]) : []);
  const lead = standard ? weekdayIndex(year, month, 1) : 0;

  // Rechts: der gewählte Tag, sonst alles im Monat
  const list = day ? (byDay.get(day) ?? []) : eventsInMonth(all, year, month).filter((e) => !general.includes(e));
  const meta = (e: Dated<Entry>) => {
    const start = e.dates.start!;
    const when = e.dates.end ? formatLabeled(calendar, e.dates, e.labels) : today && start.month && start.day ? relativeDay(calendar, today, { year: start.year, month: start.month, day: start.day }) : null;
    return [KIND[e.kind], when].filter(Boolean).join(", ");
  };

  const moon = standard && day ? moonOn(year, month, day) : null;
  const moonName = moon ? `${moon.name}${moon.direction ? `, ${moon.direction}` : ""}` : null;
  const listTitle = day ? `${standard ? `${WEEKDAYS_LONG[weekdayIndex(year, month, day)]}, ` : ""}${day}. ${name}` : `Im ${name}`;

  // Unten: alles aus dem gezeigten Jahr auf einen Blick, und wohin es sonst noch Einträge gibt
  const yearEntries = all.filter((e) => e.dates.start!.year === year).sort((a, b) => sortKey(a.dates.start!) - sortKey(b.dates.start!) || a.title.localeCompare(b.title, "de"));
  const monthGroups = [...new Set(yearEntries.map((e) => e.dates.start!.month ?? 0))].map((m) => ({ month: m, entries: yearEntries.filter((e) => (e.dates.start!.month ?? 0) === m) }));
  const otherYears = [...new Set(dated.map((e) => e.dates.start!.year))].filter((y) => y !== year).sort((a, b) => a - b);
  const firstMonthOf = (y: number) => Math.min(n, Math.max(1, Math.min(...dated.filter((e) => e.dates.start!.year === y).map((e) => e.dates.start!.month ?? 1))));
  const shortDate = (e: Dated<Entry>) => {
    const start = e.dates.start!;
    if (e.dates.end) return formatLabeled(calendar, e.dates, {});
    if (start.month === null) return "ohne Monat";
    return `${start.day === null ? "" : `${start.day}. `}${monthName(calendar, start.month)}`;
  };

  const listHref = (months: boolean) => `${href({ jahr: year, monat: month, tag: day }).replace("&liste=monate", "")}${months ? "&liste=monate" : ""}`;
  const entryRow = (e: Dated<Entry>) => (
    <li key={`${e.kind}-${e.id}`} className="break-inside-avoid">
      <Link href={hrefOf(e)} className={`flex items-baseline gap-3 px-4 py-2.5 transition hover:bg-surface-2/60 ${FOCUS}`}>
        <span className="w-28 shrink-0 text-sm font-bold text-accent">{shortDate(e)}</span>
        <span className="min-w-0 flex-1">
          <span className={`block text-base font-bold leading-snug ${HEADING}`}>{e.title}</span>
          <span className="block text-[13px]">{e.labels.start || KIND[e.kind]}</span>
        </span>
      </Link>
    </li>
  );

  const fullMoon = [...moons].find(([, phase]) => phase === 2)?.[0] ?? null;

  // „Noch ohne Tag“: in der Reihenfolge der Geschichte; vorgeschlagen wird, was davor spielte
  const mine = new Set(characters.filter((c) => c.owner_id === user.id).map((c) => c.id));
  const latestScene = latestOfScenes(scenes);
  const undated: UndatedItem[] = scenes.flatMap((s) => {
    const own: UndatedItem[] =
      !s.day && shows.scene(s.id)
        ? [{ key: s.id, sceneId: s.id, chapterId: null, title: s.title, sub: "Szene", href: `/story/${s.id}`, anchor: anchorBeforeScene(scenes, s.id) ?? latestScene, canSet: mine.size > 0 || rights.isAdmin }]
        : [];
    const marks = s.chapters
      .filter((c) => !c.day && shows.chapter(c.id))
      .map((c) => ({
        key: c.id,
        sceneId: s.id,
        chapterId: c.id,
        title: c.title,
        sub: `Kapitel in „${s.title}“`,
        href: `/story/${s.id}#${chapterAnchor(c.id)}`,
        anchor: anchorBeforeChapter(scenes, s.id, c.id) ?? latestScene,
        canSet: mine.has(c.authorId ?? "") || mine.has(s.authorId ?? "") || world.created_by === user.id,
      }));
    return [...own, ...marks];
  });

  // Geburtstag eintragen: eigene Charaktere, als Admin auch NPCs und freie
  const birthdayChoices = characters
    .filter((c) => (chosen ? c.id === chosen.id : true) && (c.owner_id === user.id || (rights.isAdmin && (c.is_npc || c.vacant))))
    .map((c) => {
      const birthday = birthdays.find((b) => b.characterId === c.id);
      return { id: c.id, name: birthday ? `${c.name} (${formatBirthday(calendar, birthday)})` : c.name, birthday: birthday ? { month: birthday.month, day: birthday.day } : null };
    });

  // „+“: ?neu=<Tag> öffnet das Formular mit diesem Tag (0 = nur Monat)
  const neu = readInt(first(sp.neu));
  const adding = rights.wikiCreate && neu != null && neu >= 0 && neu <= days;
  const addHref = `${href({ jahr: year, monat: month, tag: day })}&neu=${day ?? 0}`;

  return (
    <div className="flex flex-col gap-5">
      {/* PDF: der Kalender wird im Querformat gedruckt */}
      <style>{`@media print { @page { size: A4 landscape; margin: 10mm; } }`}</style>
      <header className="flex flex-col gap-2">
        <div className="print:hidden">
          <WikiCrumbs crumbs={[]} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
          <h1 className="font-serif text-4xl text-fg @xl:text-5xl">
            Kalender
            <span className="hidden text-lg text-muted print:inline"> {world.name}</span>
          </h1>
          <WorldClockButton worldId={world.id} initial={clock.row} calendar={calendar} isAdmin={rights.isAdmin} serverNow={clock.now} />
        </div>
        <CharacterFilter characters={characters.map((c) => ({ id: c.id, name: c.name }))} selected={chosen?.id ?? ""} year={year} month={month} byMonth={byMonth} />
        {chosen && <p className="hidden text-muted print:block">Nur mit {chosen.name}</p>}
      </header>

      {adding && (
        <div className="print:hidden">
          <CalendarEventAdd
            key={`${year}-${month}-${neu}`}
            calendar={calendar}
            eventType={types.some((t) => t.id === "ereignis") ? "ereignis" : null}
            initial={{ year, month, day: neu || null }}
            closeHref={here}
          />
        </div>
      )}

      <div className={`${bodoni.className} flex flex-wrap items-start gap-5 text-fg-soft`}>
        <section aria-label="Monatsblatt" className={`${SHEET} ${SHEET_SHADOW} min-w-0 flex-[1_1_20rem] rounded-[30px] px-2.5 pb-4 pt-3 print:shadow-none`}>
          <div className="flex items-center gap-1 px-1.5 pb-2">
            <details className="min-w-0 flex-1">
              <summary className={`cursor-pointer list-none text-2xl font-bold [&::-webkit-details-marker]:hidden ${HEADING} ${FOCUS}`} title="Monat und Jahr wählen">
                <h2 aria-live="polite">
                  {name} {year}
                  <span className="text-base">{era}</span>
                </h2>
              </summary>
              <form method="get" action="/wiki/kalender" className="mt-2 flex flex-wrap items-center gap-2 font-sans print:hidden">
                <select name="monat" aria-label="Monat" defaultValue={month} className={field}>
                  {calendar.months.map((m, i) => (
                    <option key={i} value={i + 1}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <input type="number" name="jahr" aria-label="Jahr" defaultValue={year} className={`${field} w-24`} />
                {chosen && <input type="hidden" name="charakter" value={chosen.id} />}
                <button type="submit" className={`${QUIET_LINK} ${FOCUS}`}>
                  Anzeigen
                </button>
              </form>
            </details>
            {away && (
              <Link href={href({ jahr: today.year, monat: today.month })} className={`${QUIET_LINK} ${FOCUS} flex items-center print:hidden`}>
                Heute
              </Link>
            )}
            <Link href={href(prev)} scroll={false} aria-label="Voriger Monat" className={`${ICON_BUTTON} ${FOCUS} print:hidden`}>
              <ChevronLeft className="h-4 w-4" strokeWidth={2.5} />
            </Link>
            <Link href={href(next)} scroll={false} aria-label="Nächster Monat" className={`${ICON_BUTTON} ${FOCUS} print:hidden`}>
              <ChevronRight className="h-4 w-4" strokeWidth={2.5} />
            </Link>
          </div>

          <ol className="grid grid-cols-7 justify-items-center gap-y-1" aria-label={`Tage im ${name}`}>
            {standard &&
              WEEKDAYS_SHORT.map((w) => (
                <li key={w} aria-hidden className="text-sm text-muted">
                  {w}
                </li>
              ))}
            {Array.from({ length: lead }, (_, i) => (
              <li key={`leer-${i}`} aria-hidden />
            ))}
            {Array.from({ length: days }, (_, i) => i + 1).map((d) => {
              const busy = byDay.has(d);
              const isToday = !!today && today.year === year && today.month === month && today.day === d;
              const phase = moons.get(d);
              const selected = d === day;
              const label = [`${d}. ${name}`, isToday ? "heute" : null, busy ? "hat Einträge" : null, phase === undefined ? null : moonOn(year, month, d).name].filter(Boolean).join(", ");
              return (
                <li key={d} className="w-full max-w-12">
                  <Link href={href({ jahr: year, monat: month, tag: selected ? null : d })} scroll={false} aria-label={label} aria-current={selected ? "true" : undefined} className={`flex flex-col items-center gap-[3px] rounded-2xl ${FOCUS}`}>
                    <span
                      className={`flex h-10 w-10 items-center justify-center rounded-full border-[2.5px] text-[17px] font-bold ${selected ? "border-fg" : d === fullMoon ? "border-dashed border-accent" : "border-transparent"} ${isToday ? SOLID : busy ? TINT : ""}`}
                    >
                      {d}
                    </span>
                    <span className="flex h-[15px] items-center">
                      {phase !== undefined && (
                        <svg width="14" height="14" viewBox="-11 -11 22 22" aria-hidden className="text-accent">
                          <circle r="10" fill="none" stroke="currentColor" strokeWidth="2" />
                          <path d={moonPath(phase / 4, 10)} fill="currentColor" />
                        </svg>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
          {fullMoon !== null && (
            <p className="pt-2 text-center text-sm">
              <Link href={href({ jahr: year, monat: month, tag: fullMoon })} scroll={false} className={`hover:underline ${FOCUS}`}>
                Vollmond am {fullMoon}. {name}
              </Link>
            </p>
          )}
        </section>

        <section aria-label={listTitle} className="flex min-w-0 flex-[1_1_20rem] flex-col gap-2.5">
          <div className="flex min-h-14 items-center gap-3.5">
            {moon && day && <MoonButton date={{ year, month, day }} fraction={moon.fraction} label={moonName!} />}
            <div className="min-w-0 flex-1">
              <h2 className={`text-xl font-bold ${HEADING}`}>{listTitle}</h2>
              {moonName && <p className="text-sm">{moonName}</p>}
            </div>
            {rights.wikiCreate && (
              <Link href={addHref} scroll={false} aria-label="Ereignis eintragen" title="Ereignis eintragen" className={`${ICON_BUTTON} ${FOCUS} border-[1.5px] border-line print:hidden`}>
                <Plus className="h-4 w-4" strokeWidth={2} />
              </Link>
            )}
          </div>

          {list.length === 0 && <p className="text-[15px] leading-relaxed">{day ? "An diesem Tag ist noch nichts eingetragen." : "In diesem Monat ist noch nichts eingetragen."}</p>}
          <ul className="flex flex-col gap-2">
            {list.map((e) => (
              <li key={`${e.kind}-${e.id}`} className="break-inside-avoid">
                <Link href={hrefOf(e)} className={`${SHEET} flex items-center gap-3 rounded-[20px] py-2.5 pl-2.5 pr-3.5 transition hover:opacity-80 ${FOCUS}`}>
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[17px] font-bold ${TINT}`}>{day ?? e.dates.start!.day}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-base font-bold leading-snug ${HEADING}`}>{e.title}</span>
                    <span className="block text-[13px]">{meta(e)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          {!day && general.length > 0 && (
            <div className="flex flex-col gap-1.5 pt-2">
              <h3 className={`text-base font-bold ${HEADING}`}>Ohne genauen Tag</h3>
              <ul className="flex flex-col gap-1">
                {general.map((e) => (
                  <li key={`${e.kind}-${e.id}`}>
                    <Link href={hrefOf(e)} className={`flex flex-wrap items-baseline gap-x-2 hover:underline ${FOCUS}`}>
                      <span className={`font-bold ${HEADING}`}>{e.title}</span>
                      <span className="text-[13px]">
                        {KIND[e.kind]}, {formatLabeled(calendar, e.dates, e.labels)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {day && (
            <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
              <Link href={href({ jahr: year, monat: month })} scroll={false} className={`${QUIET_LINK} ${FOCUS} flex items-center`}>
                Ganzer Monat
              </Link>
              {(rights.isAdmin || clock.row?.open_to_all) && (
                <SetClockDay worldId={world.id} date={{ year, month, day }} minute={time.minute} active={!!today && today.year === year && today.month === month && today.day === day} />
              )}
            </div>
          )}
        </section>
      </div>

      {undated.length > 0 && (
        <details open className={`${bodoni.className} text-fg-soft print:hidden`}>
          <summary className={`cursor-pointer text-xl font-bold ${HEADING} ${FOCUS}`}>Noch ohne Tag ({undated.length})</summary>
          <div className="pt-2.5">
            <UndatedList calendar={calendar} items={undated} year={year} />
          </div>
        </details>
      )}

      <section aria-label={`Alle Einträge ${year}`} className={`${bodoni.className} flex flex-col gap-2.5 text-fg-soft`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className={`text-xl font-bold ${HEADING}`}>
            {byMonth ? "Einträge" : "Alle Einträge"} {year}
            {era}
          </h2>
          <p className="flex items-center gap-3 text-sm print:hidden">
            <Link href={listHref(false)} scroll={false} aria-current={byMonth ? undefined : "true"} className={`${byMonth ? QUIET_LINK : "font-bold text-fg"} ${FOCUS} flex items-center`}>
              Ganzes Jahr
            </Link>
            <Link href={listHref(true)} scroll={false} aria-current={byMonth ? "true" : undefined} className={`${byMonth ? "font-bold text-fg" : QUIET_LINK} ${FOCUS} flex items-center`}>
              Nach Monat
            </Link>
          </p>
        </div>
        {yearEntries.length === 0 ? (
          <p className="text-[15px]">In diesem Jahr ist noch nichts eingetragen.</p>
        ) : byMonth ? (
          <div className="flex flex-col gap-4">
            {monthGroups.map((g) => (
              <div key={g.month} className="flex flex-col gap-1.5">
                <h3 className={`text-lg font-bold ${HEADING}`}>{g.month === 0 ? "Ohne Monat" : monthName(calendar, g.month)}</h3>
                <ul className={`${SHEET} ${SHEET_SHADOW} divide-y divide-line overflow-hidden rounded-[24px] print:shadow-none`}>{g.entries.map(entryRow)}</ul>
              </div>
            ))}
          </div>
        ) : (
          <ul className={`${SHEET} ${SHEET_SHADOW} divide-y divide-line overflow-hidden rounded-[24px] print:shadow-none`}>{yearEntries.map(entryRow)}</ul>
        )}
        {otherYears.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-1 text-sm print:hidden">
            Weitere Jahre:
            {otherYears.map((y) => (
              <Link key={y} href={href({ jahr: y, monat: firstMonthOf(y) })} className={`${QUIET_LINK} ${FOCUS} flex items-center`}>
                {y}
              </Link>
            ))}
          </p>
        )}
      </section>

      {birthdayChoices.length > 0 && (
        <details className={`${bodoni.className} text-fg-soft print:hidden`}>
          <summary className={`${QUIET_LINK} ${FOCUS} flex w-fit cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden`}>
            <Plus className="h-4 w-4" strokeWidth={2} />
            Geburtstag eintragen
          </summary>
          <div className="max-w-md pt-2">
            <BirthdayForm key={chosen?.id ?? "alle"} calendar={calendar} characters={birthdayChoices} />
          </div>
        </details>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 print:hidden">
        <PdfButton />
        <Link href="/wiki/zeitleiste" className={`flex w-fit items-center gap-1.5 text-sm ${QUIET}`}>
          <Clock className="h-4 w-4" strokeWidth={2} />
          Zur Zeitleiste
        </Link>
      </div>
    </div>
  );
}
