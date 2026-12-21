"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Cake, CalendarDays, Moon } from "lucide-react";
import { setSceneClockRunning, setSceneClockSpeed, setSceneClockTime, setSceneWeather, type SceneClockResult } from "@/app/story/scene-clock-actions";
import { createClient } from "@/lib/supabase/client";
import { WEEKDAYS_SHORT, weekdayIndex } from "@/lib/calendar-grid";
import { moonOn } from "@/lib/moon";
import { chapterAnchor } from "@/lib/chapters";
import { currentSceneDay, sceneHints, type ChapterDay, type CharacterBirthday, type PlannedEvent } from "@/lib/story-calendar";
import { effectiveClock, fullDay, SCENE_CLOCK_COLUMNS, SCENE_DAY_COLUMNS, type SceneClockRow } from "@/lib/scene-clock";
import { formatTemperature, parseTemperature, WEATHER, weatherById } from "@/lib/weather";
import { datesFromRow, formatDate, isStandardCalendar, monthName, type EventColumns, type EventDate, type WikiCalendar } from "@/lib/wiki-calendar";
import { clockAt, CLOCK_COLUMNS, dayPhase, formatClock, HEARTBEAT_MS, type ClockRow } from "@/lib/world-clock";
import { ClockDialog, type ClockActions } from "./clock-dialog";
import { MoonDialog } from "./moon-dialog";
import { MiniClock, MoonDisc, WeatherIcon } from "./pictures";
import { bodoni, FOCUS, HEADING, QUIET, QUIET_LINK, SHEET, SHEET_SHADOW, TINT } from "./style";

const COLUMN = `flex min-w-0 flex-col items-center gap-1 rounded-[20px] px-0.5 py-1.5 text-center ${FOCUS}`;
const PICTURE = "flex h-[66px] items-center justify-center text-accent";
const LINE = "max-w-full text-[15px] font-bold leading-tight sm:text-base";
const SUB = "max-w-full text-xs leading-tight sm:text-[13px]";
const HINT_ICON = { moon: Moon, event: CalendarDays, birthday: Cake } as const;

// Oben in der Szene: Uhr, Kalenderblatt, Mond und Wetter dieser Szene
export function SceneWidget({
  storyPostId,
  worldId,
  initial,
  initialWorld,
  initialDay,
  initialChapters,
  planned,
  birthdays,
  calendar,
  isAdmin,
  serverNow,
}: {
  storyPostId: string;
  worldId: string;
  initial: SceneClockRow | null;
  initialWorld: ClockRow | null;
  // Der Tag, der an der Szene steht (auch für Kalender und Zeitleiste)
  initialDay: EventDate | null;
  // Kapitel in der Reihenfolge der Szene; oben steht der Tag des neuesten datierten
  initialChapters: ChapterDay[];
  planned: PlannedEvent[];
  birthdays: CharacterBirthday[];
  calendar: WikiCalendar;
  isAdmin: boolean;
  serverNow: number;
}) {
  const [row, setRow] = useState(initial);
  const [world, setWorld] = useState(initialWorld);
  const fromServer = JSON.stringify([initialDay, initialChapters]);
  const [days, setDays] = useState({ scene: initialDay, chapters: initialChapters });
  const [seenDays, setSeenDays] = useState(fromServer);
  // Neuer Stand vom Server (z. B. nach „Ändern“ oder „Kapitel bearbeiten“)
  if (fromServer !== seenDays) {
    setSeenDays(fromServer);
    setDays({ scene: initialDay, chapters: initialChapters });
  }
  // Beim ersten Zeichnen die Zeit des Servers (sonst passen Server und Browser nicht zusammen), danach die eigene
  const [now, setNow] = useState(serverNow);
  const [open, setOpen] = useState<"clock" | "moon" | "weather" | null>(null);
  const [degrees, setDegrees] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Was andere ändern, nachladen
  const reload = useCallback(async () => {
    const supabase = createClient();
    const [own, base, post, marks] = await Promise.all([
      supabase.from("scene_clocks").select(SCENE_CLOCK_COLUMNS).eq("story_post_id", storyPostId).maybeSingle<SceneClockRow>(),
      supabase.from("world_clocks").select(CLOCK_COLUMNS).eq("world_id", worldId).maybeSingle<ClockRow>(),
      supabase.from("story_posts").select(SCENE_DAY_COLUMNS).eq("id", storyPostId).maybeSingle<EventColumns>(),
      supabase
        .from("story_entries")
        .select("id, chapter_title, content, event_year, event_month, event_day")
        .eq("story_post_id", storyPostId)
        .eq("kind", "chapter")
        .eq("is_announcement", false)
        .order("created_at", { ascending: true })
        .returns<(EventColumns & { id: string; chapter_title: string | null; content: string })[]>(),
    ]);
    if (!post.error && post.data && !marks.error) {
      setDays({ scene: datesFromRow(post.data).start, chapters: (marks.data ?? []).map((c) => ({ id: c.id, title: c.chapter_title ?? c.content, day: datesFromRow(c).start })) });
    }
    if (!own.error) setRow(own.data);
    if (!base.error) setWorld(base.data);
  }, [storyPostId, worldId]);

  // Lebenszeichen: Solange die Szene sichtbar offen ist, läuft ihre Uhr; danach den neuen Stand holen
  const heartbeat = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    await createClient().rpc("tick_scene_clock", { p_story_post_id: storyPostId });
    await reload();
  }, [storyPostId, reload]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const first = setTimeout(() => void heartbeat(), 0);
    const beat = setInterval(() => void heartbeat(), HEARTBEAT_MS);
    const onVisible = () => void heartbeat();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(tick);
      clearTimeout(first);
      clearInterval(beat);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [heartbeat]);

  const clockRow = effectiveClock(row, world);
  // Nur eingetragene Tage, nie von selbst der von heute oder der Welt: der des neuesten datierten Kapitels, sonst der der Szene
  const { day: sceneDay, chapter } = currentSceneDay(days.scene, days.chapters);
  const date = fullDay(sceneDay);
  const hints = date ? sceneHints(calendar, date, planned, birthdays) : [];
  const time = { minute: clockAt(clockRow, calendar, now).minute, date };
  const running = clockRow?.running ?? true;
  const canSet = isAdmin || !!world?.open_to_all;
  const standard = isStandardCalendar(calendar);
  // Den Mond sieht man immer: ohne Tag der Szene den von heute in der Welt (im Kalender wird dadurch nichts eingetragen)
  const moonDate = standard ? (date ?? clockAt(world, calendar, now).date) : null;
  const moon = moonDate ? moonOn(moonDate.year, moonDate.month, moonDate.day) : null;
  const weather = weatherById(row?.weather);
  const temperature = row?.temperature ?? null;
  const clock = formatClock(time.minute);
  const phase = dayPhase(time.minute).replace(/^(Morgen|Abend)dämmerung$/, "Dämmerung");
  const dateText = sceneDay ? formatDate(calendar, sceneDay) : "Kein Tag eingetragen";
  const month = sceneDay?.month ?? null;
  const yearText = sceneDay ? `${sceneDay.year}${calendar.era ? ` ${calendar.era}` : ""}` : "";
  const weatherText = [weather?.name, temperature === null ? null : formatTemperature(temperature)].filter(Boolean).join(", ") || "noch nicht gewählt";

  async function apply(action: Promise<SceneClockResult>): Promise<string | null> {
    const result = await action;
    if ("error" in result) return result.error;
    setRow(result.row);
    return null;
  }
  const actions: ClockActions = {
    running: (value) => apply(setSceneClockRunning(storyPostId, value)),
    speed: (value) => apply(setSceneClockSpeed(storyPostId, value)),
    time: (day, minute) => apply(setSceneClockTime(storyPostId, day, minute)),
  };

  function saveWeather(id: string | null, grad: number | null, after?: () => void) {
    setError(null);
    start(async () => {
      const message = await apply(setSceneWeather(storyPostId, id, grad));
      if (message) return setError(message);
      after?.();
    });
  }

  function toggleWeather() {
    if (open === "weather") return setOpen(null);
    setDegrees(temperature === null ? "" : String(temperature));
    setError(null);
    setOpen("weather");
  }

  function finishWeather(e: React.FormEvent) {
    e.preventDefault();
    const grad = parseTemperature(degrees);
    if (grad === undefined) return setError("Die Grad müssen eine Zahl zwischen −90 und 70 sein.");
    saveWeather(row?.weather ?? null, grad, () => setOpen(null));
  }

  function openClock() {
    setNow(Date.now());
    void reload();
    setOpen("clock");
  }

  return (
    <section aria-label="Zeit und Wetter der Szene" data-tour="spieluhr" className={`${bodoni.className} ${SHEET} ${SHEET_SHADOW} mb-4 rounded-[28px] px-1.5 py-2.5 print:hidden`}>
      <div className={`grid ${moon ? "grid-cols-4" : "grid-cols-3"}`}>
        <button type="button" onClick={openClock} aria-label={`${clock} Uhr, ${phase}${running ? "" : ", angehalten"}. Uhr öffnen`} className={COLUMN}>
          <span className={PICTURE}>
            <MiniClock minute={time.minute} className="h-[62px] w-[62px]" />
          </span>
          <span className={`${LINE} ${HEADING} tabular-nums`}>{clock}</span>
          <span className={SUB}>{running ? phase : "angehalten"}</span>
        </button>

        <Link
          href={sceneDay && month ? `/wiki/kalender?jahr=${sceneDay.year}&monat=${month}${date ? `&tag=${date.day}` : ""}` : "/wiki/kalender"}
          aria-label={`${dateText}${chapter ? ` (Kapitel „${chapter.title}“)` : ""}. Kalender öffnen`}
          className={COLUMN}
        >
          <span className={PICTURE}>
            <span className="flex h-[62px] w-[58px] flex-col overflow-hidden rounded-2xl border-2 border-accent">
              <span className="truncate bg-accent px-1 pb-0.5 pt-1 text-xs font-bold leading-none text-surface">
                {date && standard ? WEEKDAYS_SHORT[weekdayIndex(date.year, date.month, date.day)] : month ? monthName(calendar, month).slice(0, 3) : "–"}
              </span>
              <span className="flex flex-1 items-center justify-center text-[26px] font-bold leading-none text-fg">{sceneDay?.day ?? "?"}</span>
            </span>
          </span>
          <span className={`${LINE} ${HEADING} truncate`}>{month ? monthName(calendar, month) : sceneDay ? yearText : "Kalender"}</span>
          <span className={SUB}>{!sceneDay ? "ohne Tag" : month ? yearText : " "}</span>
        </Link>

        {moon && (
          <button type="button" onClick={() => setOpen("moon")} aria-label={`Mond${date ? "" : " heute in der Welt"}: ${moon.name}${moon.direction ? `, ${moon.direction}` : ""}. Mondkalender öffnen`} className={COLUMN}>
            <span className={PICTURE}>
              <MoonDisc fraction={moon.fraction} size={58} />
            </span>
            <span className={`${LINE} ${HEADING}`}>{moon.name}</span>
            <span className={SUB}>{date ? (moon.direction ?? " ") : "heute"}</span>
          </button>
        )}

        <button
          type="button"
          onClick={canSet ? toggleWeather : undefined}
          disabled={!canSet}
          aria-expanded={canSet ? open === "weather" : undefined}
          aria-label={`Wetter: ${weatherText}${canSet ? ". Wetter ändern" : ""}`}
          className={COLUMN}
        >
          <span className={PICTURE}>
            <WeatherIcon id={weather?.id ?? null} minute={time.minute} size={60} />
          </span>
          <span className={`${LINE} ${HEADING}`}>{temperature !== null ? formatTemperature(temperature) : "Wetter"}</span>
          <span className={SUB}>{weather?.name ?? (temperature === null ? (canSet ? "wählen" : "unbekannt") : " ")}</span>
        </button>
      </div>

      {hints.length > 0 && (
        <ul aria-label="Steht an" className="mx-1.5 mt-2 flex flex-col gap-1 border-t border-line pt-2 text-[15px]">
          {hints.map((h) => {
            const Icon = HINT_ICON[h.kind];
            const text = (
              <>
                <Icon className="h-4 w-4 shrink-0 text-accent" strokeWidth={2} />
                <span className={`min-w-0 ${h.days === 0 ? `font-bold ${HEADING}` : ""}`}>{h.text}</span>
              </>
            );
            return (
              <li key={h.key}>
                {h.href ? (
                  <Link href={h.href} className={`flex min-h-7 items-center gap-2 hover:underline ${FOCUS}`}>
                    {text}
                  </Link>
                ) : (
                  <span className="flex min-h-7 items-center gap-2">{text}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {open === "weather" && (
        <form onSubmit={finishWeather} className="flex flex-col gap-2 px-1.5 pb-1 pt-3">
          <div role="group" aria-label="Wetter wählen" className="grid grid-cols-4 gap-1.5">
            {WEATHER.map((w) => {
              const on = weather?.id === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  disabled={pending}
                  aria-pressed={on}
                  onClick={() => {
                    const grad = parseTemperature(degrees);
                    saveWeather(on ? null : w.id, grad === undefined ? temperature : grad);
                  }}
                  className={`flex flex-col items-center gap-1 rounded-2xl px-0.5 py-2 text-xs leading-tight ${on ? `${TINT} font-bold` : QUIET} ${FOCUS}`}
                >
                  <WeatherIcon id={w.id} minute={time.minute} size={32} />
                  {w.name}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm">
              Grad
              <input
                inputMode="text"
                value={degrees}
                onChange={(e) => setDegrees(e.target.value)}
                className={`w-20 rounded-xl border border-line bg-app px-2.5 py-1.5 text-base text-fg ${FOCUS}`}
              />
            </label>
            <button type="submit" disabled={pending} className={QUIET_LINK}>
              Fertig
            </button>
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </form>
      )}

      {open === "clock" && (
        <ClockDialog
          title="Uhr der Szene"
          place="in der Szene"
          presence="Die Zeit läuft nur, während jemand in der Szene ist."
          editDate={fullDay(sceneDay)}
          dateLabel="Datum der Szene"
          dateNote={
            chapter && (
              <p className="text-sm text-muted">
                Der Tag kommt aus dem Kapitel „{chapter.title}“. Ändern geht dort über{" "}
                <a href={`#${chapterAnchor(chapter.id)}`} onClick={(e) => e.currentTarget.closest("dialog")?.close()} className="text-accent underline">
                  „Kapitel bearbeiten“
                </a>
                .
              </p>
            )
          }
          time={time} running={running} speed={clockRow?.speed} canSet={canSet} calendar={calendar} actions={actions} onClose={() => setOpen(null)} />
      )}
      {open === "moon" && moonDate && <MoonDialog date={moonDate} onClose={() => setOpen(null)} />}
    </section>
  );
}
