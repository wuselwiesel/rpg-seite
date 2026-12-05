"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { WEEKDAYS_SHORT, weekdayIndex } from "@/lib/calendar-grid";
import { daysToFullMoon, mainPhases, moonOn } from "@/lib/moon";
import { DEFAULT_CALENDAR, type WikiCalendar } from "@/lib/wiki-calendar";
import type { ClockDate } from "@/lib/world-clock";
import { Modal } from "./modal";
import { MoonDisc } from "./pictures";
import { bodoni, FOCUS, HEADING, ICON_BUTTON, ROSE, SHEET, SOLID } from "./style";

const phaseLabel = (name: string, direction: string | null) => (direction ? `${name}, ${direction}` : name);

// Mondkalender: jeder Tag eines Monats mit seinem Mond; „date“ ist der Tag, von dem aus man schaut
export function MoonDialog({ date, onClose }: { date: ClockDate; onClose: () => void }) {
  const [shown, setShown] = useState({ year: date.year, month: date.month });
  const [picked, setPicked] = useState(date);
  const body = useRef<HTMLDivElement>(null);
  const calendar: WikiCalendar = DEFAULT_CALENDAR;
  const { year, month } = shown;
  const name = calendar.months[month - 1].name;
  const days = new Date(Date.UTC(2000, month, 0)).getUTCDate() - (month === 2 && !((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0) ? 1 : 0);
  const lead = weekdayIndex(year, month, 1);
  const moon = moonOn(picked.year, picked.month, picked.day);
  const untilFull = daysToFullMoon(picked.year, picked.month, picked.day);
  const step = (by: number) => {
    const next = month - 1 + by;
    setShown({ year: year + Math.floor(next / 12), month: ((next % 12) + 12) % 12 + 1 });
  };

  return (
    <Modal label="Mondkalender" onClose={onClose} className={`${bodoni.className} ${SHEET} w-[min(25rem,calc(100vw-1.5rem))] rounded-[30px] border-0`}>
      <div ref={body} className="flex flex-col gap-3 p-4">
        <div className="flex items-center gap-3">
          <MoonDisc fraction={moon.fraction} size={64} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <p className={`text-lg font-bold ${HEADING}`}>{phaseLabel(moon.name, moon.direction)}</p>
            <p className="text-sm">
              {picked.day}. {calendar.months[picked.month - 1].name} {picked.year}
            </p>
            <p className="text-sm">{untilFull === 0 ? "Heute ist Vollmond." : untilFull === 1 ? "Morgen ist Vollmond." : `Vollmond in ${untilFull} Tagen`}</p>
          </div>
          <button type="button" onClick={() => body.current?.closest("dialog")?.close()} aria-label="Schließen" className={`${ICON_BUTTON} ${FOCUS} self-start`}>
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <h2 className={`flex-1 text-xl font-bold ${HEADING}`} aria-live="polite">
            {name} {year}
          </h2>
          <button type="button" onClick={() => step(-1)} aria-label="Voriger Monat" className={`${ICON_BUTTON} ${FOCUS}`}>
            <ChevronLeft className="h-4 w-4" strokeWidth={2.5} />
          </button>
          <button type="button" onClick={() => step(1)} aria-label="Nächster Monat" className={`${ICON_BUTTON} ${FOCUS}`}>
            <ChevronRight className="h-4 w-4" strokeWidth={2.5} />
          </button>
        </div>

        <div className="grid grid-cols-7 justify-items-center gap-y-1.5 text-sm">
          {WEEKDAYS_SHORT.map((w) => (
            <span key={w}>{w}</span>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <span key={`leer-${i}`} />
          ))}
          {Array.from({ length: days }, (_, i) => i + 1).map((day) => {
            const m = moonOn(year, month, day);
            const on = picked.year === year && picked.month === month && picked.day === day;
            const today = date.year === year && date.month === month && date.day === day;
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                aria-label={`${day}. ${name}: ${phaseLabel(m.name, m.direction)}`}
                onClick={() => setPicked({ year, month, day })}
                className={`flex w-full max-w-11 flex-col items-center gap-0.5 rounded-2xl py-1 ${on ? ROSE : ""} ${FOCUS}`}
              >
                <span className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[13px] font-bold ${today ? SOLID : ""}`}>{day}</span>
                <MoonDisc fraction={m.fraction} size={26} />
              </button>
            );
          })}
        </div>

        <ul className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm">
          {mainPhases(year, month).map((p) => (
            <li key={p.day}>
              {p.day}. {moonOn(year, month, p.day).name}
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
