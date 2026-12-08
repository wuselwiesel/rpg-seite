"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import { Pause, Play, X } from "lucide-react";
import { formatDate, type WikiCalendar } from "@/lib/wiki-calendar";
import { CLOCK_SPEEDS, clockSpeed, dayPhase, formatClock, parseClock, type ClockDate, type ClockTime } from "@/lib/world-clock";
import { SkyDisc, WallClock } from "./clock-faces";
import { Modal } from "./modal";
import { bodoni } from "./style";

const FACE_KEY = "wortwinkel:clock-face";
const FACES = [
  { id: "wand", label: "Wanduhr" },
  { id: "himmel", label: "Himmel" },
] as const;
type Face = (typeof FACES)[number]["id"];

function storedFace(): Face {
  try {
    return localStorage.getItem(FACE_KEY) === "himmel" ? "himmel" : "wand";
  } catch {
    return "wand";
  }
}

const FIELD = "min-w-0 rounded-lg border border-line bg-surface px-2.5 py-2 text-base text-fg";
const choice = (on: boolean) =>
  `min-h-10 flex-1 rounded-lg border px-3 text-sm font-medium transition disabled:opacity-60 ${on ? "border-accent bg-accent/15 text-fg" : "border-line bg-surface text-fg-soft hover:bg-surface-2"}`;

// Jede Aktion meldet eine Fehlermeldung zurück oder null
export type ClockActions = {
  running: (running: boolean) => Promise<string | null>;
  speed: (speed: string) => Promise<string | null>;
  time: (date: ClockDate | null, minute: number) => Promise<string | null>;
};

// Die große Uhr: ansehen, und wer darf, auch anhalten, Tempo wählen und stellen
export function ClockDialog({
  title,
  place,
  presence,
  time,
  running,
  speed: speedId,
  canSet,
  calendar,
  actions,
  onClose,
  editDate,
  dateLabel = "Datum",
  dateNote,
}: {
  title: string;
  // „in der Szene“ oder „in der Welt“
  place: string;
  // Wann die Zeit läuft
  presence: string;
  time: ClockTime;
  running: boolean;
  speed: string | null | undefined;
  canSet: boolean;
  calendar: WikiCalendar;
  actions: ClockActions;
  onClose: () => void;
  // Womit die Datumsfelder beim Stellen gefüllt sind (sonst mit dem gezeigten Datum); null: leer
  editDate?: ClockDate | null;
  dateLabel?: string;
  // Steht statt der Datumsfelder, wenn das Datum hier nicht geändert wird
  dateNote?: ReactNode;
}) {
  const [face, setFace] = useState<Face>(storedFace);
  const [setting, setSetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const body = useRef<HTMLDivElement>(null);

  const speed = clockSpeed(speedId);
  // Während man am Regler zieht, zeigt er die gezogene Stufe; gespeichert wird beim Loslassen
  const [dragged, setDragged] = useState<number | null>(null);
  const step = dragged ?? CLOCK_SPEEDS.findIndex((s) => s.id === speed.id);
  const preset = editDate === undefined ? time.date : editDate;
  const clock = formatClock(time.minute);
  const detail = [dayPhase(time.minute), time.date ? formatDate(calendar, time.date) : null].filter(Boolean).join(", ");
  const label = `${title}: ${clock} Uhr, ${detail}${running ? "" : ", angehalten"}`;

  function choose(next: Face) {
    setFace(next);
    try {
      localStorage.setItem(FACE_KEY, next);
    } catch {
      /* nur für diese Sitzung nicht merkbar */
    }
  }

  function run(action: () => Promise<string | null>, after?: () => void) {
    setError(null);
    start(async () => {
      const message = await action();
      if (message) return setError(message);
      after?.();
    });
  }

  function saveSpeed() {
    if (dragged === null) return;
    const next = CLOCK_SPEEDS[dragged].id;
    if (next === speed.id) return setDragged(null);
    run(
      async () => {
        const message = await actions.speed(next);
        setDragged(null);
        return message;
      },
    );
  }

  function save(data: FormData) {
    const minute = parseClock(String(data.get("time") ?? ""));
    if (minute === null) return setError("Bitte eine Uhrzeit angeben.");
    const day = String(data.get("day") ?? "").trim();
    const year = String(data.get("year") ?? "").trim();
    const date: ClockDate | null = day && year ? { year: Number(year), month: Number(data.get("month")), day: Number(day) } : null;
    run(
      () => actions.time(date, minute),
      () => setSetting(false),
    );
  }

  return (
    <Modal label={title} onClose={onClose} className={`${bodoni.className} w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface text-fg shadow-lg`}>
      <div ref={body} className="flex flex-col gap-3 p-4">
        <div className="flex items-center gap-2">
          <div className="flex flex-1 gap-1.5" role="group" aria-label="Aussehen">
            {FACES.map((f) => (
              <button key={f.id} type="button" aria-pressed={face === f.id} onClick={() => choose(f.id)} className={choice(face === f.id)}>
                {f.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => body.current?.closest("dialog")?.close()} aria-label="Schließen" className="rounded-full p-2 text-muted transition hover:bg-surface-2 hover:text-fg">
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        {face === "wand" ? <WallClock minute={time.minute} seconds={speed.factor <= 6} label={label} /> : <SkyDisc minute={time.minute} label={label} />}

        <p className="text-center">
          <span className="block font-serif text-3xl tabular-nums">{clock}</span>
          <span className="block text-sm text-muted">
            {detail}
            {running ? "" : " (angehalten)"}
          </span>
        </p>

        <p className="text-center text-xs text-muted">{presence}</p>

        {canSet ? (
          <div className="flex flex-col gap-3 border-t border-line pt-3">
            <button type="button" disabled={pending} onClick={() => run(() => actions.running(!running))} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent-strong font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-60">
              {running ? <Pause className="h-4 w-4" strokeWidth={2} /> : <Play className="h-4 w-4" strokeWidth={2} />}
              {running ? "Zeit anhalten" : "Zeit laufen lassen"}
            </button>
            <div>
              <label className="block text-sm">
                Tempo
                <input
                  type="range"
                  min={0}
                  max={CLOCK_SPEEDS.length - 1}
                  step={1}
                  value={step}
                  onChange={(e) => setDragged(Number(e.target.value))}
                  onPointerUp={saveSpeed}
                  onKeyUp={saveSpeed}
                  onBlur={saveSpeed}
                  aria-valuetext={`1 Stunde ${place} dauert ${CLOCK_SPEEDS[step].lasts}`}
                  className="mt-1 block h-8 w-full accent-[var(--accent-strong)]"
                />
              </label>
              <div aria-hidden="true" className="flex justify-between text-xs text-muted">
                <span>langsamer</span>
                <span>schneller</span>
              </div>
              <p className="mt-1 text-center text-sm">
                1 Stunde {place} dauert {CLOCK_SPEEDS[step].lasts}
              </p>
            </div>
            {setting ? (
              <form action={save} className="flex flex-col gap-2">
                <label className="flex items-center justify-between gap-3 text-sm">
                  Uhrzeit
                  <input type="time" name="time" required defaultValue={clock} className={FIELD} />
                </label>
                {dateNote || (
                <fieldset className="grid grid-cols-[4rem_minmax(0,1fr)_5.5rem] gap-1.5">
                  <legend className="mb-1 text-sm">{dateLabel}</legend>
                  <input type="number" name="day" min={1} max={999} aria-label="Tag" placeholder="Tag" defaultValue={preset?.day ?? ""} className={FIELD} />
                  <select name="month" aria-label="Monat" defaultValue={(preset ?? time.date)?.month ?? 1} className={FIELD}>
                    {calendar.months.map((m, i) => (
                      <option key={`${i}-${m.name}`} value={i + 1}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <input type="number" name="year" aria-label="Jahr" placeholder="Jahr" defaultValue={preset?.year ?? ""} className={FIELD} />
                </fieldset>
                )}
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
    </Modal>
  );
}
