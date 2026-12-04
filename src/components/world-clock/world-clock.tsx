"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Pause, Play, X } from "lucide-react";
import { setClockRunning, setClockSpeed, setClockTime, type ClockResult } from "@/app/story/clock-actions";
import { createClient } from "@/lib/supabase/client";
import { formatDate, type WikiCalendar } from "@/lib/wiki-calendar";
import { clockAt, CLOCK_COLUMNS, CLOCK_SPEEDS, clockSpeed, dayPhase, formatClock, parseClock, type ClockDate, type ClockRow } from "@/lib/world-clock";
import { SkyDisc, SkyStrip, WallClock } from "./clock-faces";

const FACE_KEY = "wortwinkel:clock-face";
const FACES = [
  { id: "wand", label: "Wanduhr" },
  { id: "himmel", label: "Himmel" },
] as const;
type Face = (typeof FACES)[number]["id"];

const FIELD = "min-w-0 rounded-lg border border-line bg-surface px-2.5 py-2 text-base text-fg";
const choice = (on: boolean) =>
  `min-h-10 flex-1 rounded-lg border px-3 text-sm font-medium transition disabled:opacity-60 ${on ? "border-accent bg-accent/15 text-fg" : "border-line bg-surface text-fg-soft hover:bg-surface-2"}`;

// Spieluhr in der Szene: schmaler Himmelsstreifen, ein Tipp öffnet die große Uhr (und zum Stellen, wer darf)
export function WorldClock({ worldId, initial, calendar, isAdmin, serverNow }: { worldId: string; initial: ClockRow | null; calendar: WikiCalendar; isAdmin: boolean; serverNow: number }) {
  const [row, setRow] = useState(initial);
  // Beim ersten Zeichnen die Zeit des Servers (sonst passen Server und Browser nicht zusammen), danach die eigene
  const [now, setNow] = useState(serverNow);
  const [face, setFace] = useState<Face>("wand");
  const [setting, setSetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Was andere an der Uhr ändern, nachladen
  const reload = useCallback(async () => {
    const { data, error: loadError } = await createClient().from("world_clocks").select(CLOCK_COLUMNS).eq("world_id", worldId).maybeSingle<ClockRow>();
    if (!loadError) setRow(data);
  }, [worldId]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(() => document.visibilityState === "visible" && void reload(), 30_000);
    const onVisible = () => document.visibilityState === "visible" && void reload();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [reload]);

  const time = clockAt(row, calendar, now);
  const running = row?.running ?? true;
  const speed = clockSpeed(row?.speed);
  const canSet = isAdmin || !!row?.open_to_all;
  const clock = formatClock(time.minute);
  const detail = [dayPhase(time.minute), time.date ? formatDate(calendar, time.date) : null].filter(Boolean).join(", ");
  const label = `Spielzeit ${clock} Uhr, ${detail}${running ? "" : ", angehalten"}`;

  function open() {
    try {
      if (localStorage.getItem(FACE_KEY) === "himmel") setFace("himmel");
    } catch {
      /* dann eben die Wanduhr */
    }
    setError(null);
    setSetting(false);
    setNow(Date.now());
    void reload();
    dialogRef.current?.showModal();
  }

  function choose(next: Face) {
    setFace(next);
    try {
      localStorage.setItem(FACE_KEY, next);
    } catch {
      /* nur für diese Sitzung nicht merkbar */
    }
  }

  function run(action: () => Promise<ClockResult>, after?: () => void) {
    setError(null);
    start(async () => {
      const result = await action();
      if ("error" in result) return setError(result.error);
      setRow(result.row);
      setNow(Date.now());
      after?.();
    });
  }

  function save(data: FormData) {
    const minute = parseClock(String(data.get("time") ?? ""));
    if (minute === null) return setError("Bitte eine Uhrzeit angeben.");
    const day = String(data.get("day") ?? "").trim();
    const year = String(data.get("year") ?? "").trim();
    const date: ClockDate | null = day && year ? { year: Number(year), month: Number(data.get("month")), day: Number(day) } : null;
    run(
      () => setClockTime(worldId, date, minute),
      () => setSetting(false),
    );
  }

  return (
    <>
      <button type="button" onClick={open} aria-label={`${label}. Uhr öffnen`} data-tour="spieluhr" className="relative mb-4 block h-[76px] w-full overflow-hidden rounded-lg border border-line text-left">
        <SkyStrip minute={time.minute} />
        <span className="absolute left-2.5 top-2.5 flex max-w-[52%] flex-col gap-0.5 rounded-xl bg-[rgba(6,16,29,0.8)] px-3 py-1.5 text-white">
          <span className="font-serif text-2xl font-semibold leading-none tabular-nums">{clock}</span>
          <span className="truncate text-xs text-white/80">
            {detail}
            {running ? "" : " (angehalten)"}
          </span>
        </span>
      </button>

      <dialog
        ref={dialogRef}
        aria-label="Spieluhr"
        // Ein Klick neben die Uhr schließt
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="m-auto max-h-[90dvh] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-line bg-surface p-0 text-fg shadow-lg backdrop:bg-black/50"
      >
        <div className="flex flex-col gap-3 p-4">
          <div className="flex items-center gap-2">
            <div className="flex flex-1 gap-1.5" role="group" aria-label="Aussehen">
              {FACES.map((f) => (
                <button key={f.id} type="button" aria-pressed={face === f.id} onClick={() => choose(f.id)} className={choice(face === f.id)}>
                  {f.label}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => dialogRef.current?.close()} aria-label="Schließen" className="rounded-full p-2 text-muted transition hover:bg-surface-2 hover:text-fg">
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>

          {face === "wand" ? <WallClock minute={time.minute} seconds={speed.id !== "schnell"} label={label} /> : <SkyDisc minute={time.minute} label={label} />}

          <p className="text-center">
            <span className="block font-serif text-3xl tabular-nums">{clock}</span>
            <span className="block text-sm text-muted">
              {detail}
              {running ? "" : " (angehalten)"}
            </span>
          </p>

          {canSet ? (
            <div className="flex flex-col gap-3 border-t border-line pt-3">
              <button type="button" disabled={pending} onClick={() => run(() => setClockRunning(worldId, !running))} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent-strong font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-60">
                {running ? <Pause className="h-4 w-4" strokeWidth={2} /> : <Play className="h-4 w-4" strokeWidth={2} />}
                {running ? "Zeit anhalten" : "Zeit laufen lassen"}
              </button>
              <div>
                <div className="flex gap-1.5" role="group" aria-label="Tempo">
                  {CLOCK_SPEEDS.map((s) => (
                    <button key={s.id} type="button" disabled={pending} aria-pressed={speed.id === s.id} onClick={() => run(() => setClockSpeed(worldId, s.id))} className={choice(speed.id === s.id)}>
                      {s.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-center text-xs text-muted">{speed.hint}</p>
              </div>
              {setting ? (
                <form action={save} className="flex flex-col gap-2">
                  <label className="flex items-center justify-between gap-3 text-sm">
                    Uhrzeit
                    <input type="time" name="time" required defaultValue={clock} className={FIELD} />
                  </label>
                  <fieldset className="grid grid-cols-[4rem_minmax(0,1fr)_5.5rem] gap-1.5">
                    <legend className="mb-1 text-sm">Datum</legend>
                    <input type="number" name="day" min={1} max={999} aria-label="Tag" placeholder="Tag" defaultValue={time.date?.day ?? ""} className={FIELD} />
                    <select name="month" aria-label="Monat" defaultValue={time.date?.month ?? 1} className={FIELD}>
                      {calendar.months.map((m, i) => (
                        <option key={`${i}-${m.name}`} value={i + 1}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                    <input type="number" name="year" aria-label="Jahr" placeholder="Jahr" defaultValue={time.date?.year ?? ""} className={FIELD} />
                  </fieldset>
                  <div className="flex gap-1.5">
                    <button type="submit" disabled={pending} className="min-h-10 flex-1 rounded-lg bg-accent-strong text-sm font-medium text-on-accent-strong disabled:opacity-60">
                      Übernehmen
                    </button>
                    <button type="button" onClick={() => setSetting(false)} className={choice(false)}>
                      Abbrechen
                    </button>
                  </div>
                </form>
              ) : (
                <button type="button" onClick={() => setSetting(true)} className="min-h-10 rounded-lg border border-line text-sm font-medium text-fg-soft transition hover:bg-surface-2">
                  Zeit stellen
                </button>
              )}
            </div>
          ) : (
            <p className="border-t border-line pt-3 text-center text-sm text-muted">Stellen dürfen die Uhr hier nur Besitzer:in und Admins.</p>
          )}
          {error && (
            <p role="alert" className="text-center text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>
      </dialog>
    </>
  );
}
