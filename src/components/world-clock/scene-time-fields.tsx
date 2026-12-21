"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { DayAnchorHint } from "@/components/day-anchor";
import type { SceneTimeStart } from "@/lib/scene-clock-data";
import { WEATHER } from "@/lib/weather";
import { isStandardCalendar, type WikiCalendar } from "@/lib/wiki-calendar";
import { formatClock } from "@/lib/world-clock";
import { WeatherIcon } from "./pictures";
import { bodoni, FOCUS, HEADING, ICON_BUTTON, QUIET, TINT, SHEET, SHEET_SHADOW } from "./style";

const FIELD = `min-h-11 w-full min-w-0 rounded-2xl border border-line bg-app px-3 py-2 text-base text-fg dark:[color-scheme:dark] ${FOCUS}`;
const LABEL = "flex min-w-0 flex-col gap-1.5 text-sm";
const ADD = `flex min-h-10 items-center gap-2 self-start px-1 text-[15px] ${QUIET} ${FOCUS}`;

// „Zeit und Wetter“ beim Erstellen einer Szene. Der Tag ist immer leer: ohne Eintrag steht die Szene nicht im Kalender.
// Feldnamen siehe readSceneTime; dazu event_title und short_summary.
export function SceneTimeFields({ calendar, start, canCreateEvent, eventTitle = "" }: { calendar: WikiCalendar; start: SceneTimeStart; canCreateEvent: boolean; eventTitle?: string }) {
  const [weather, setWeather] = useState(start.weather);
  const [event, setEvent] = useState(false);
  const [summary, setSummary] = useState(false);
  const standard = isStandardCalendar(calendar);
  const [date, setDate] = useState({ year: "", month: "", day: "" });
  const [iso, setIso] = useState("");
  const [until, setUntil] = useState(false);

  return (
    <div className={`${bodoni.className} flex flex-col gap-3`}>
      <fieldset className={`${SHEET} ${SHEET_SHADOW} flex min-w-0 flex-col gap-3 rounded-[28px] p-4`}>
        <legend className="sr-only">Zeit und Wetter</legend>
        <p aria-hidden className={`text-lg font-bold ${HEADING}`}>
          Zeit und Wetter
        </p>
        <div className="flex flex-wrap gap-2.5">
          {standard ? (
            <label className={`${LABEL} flex-[1_1_10.5rem]`}>
              Tag
              <input type="date" name="scene_date" value={iso} onChange={(e) => setIso(e.target.value)} className={FIELD} />
            </label>
          ) : (
            <div className="grid flex-[1_1_100%] grid-cols-[4.5rem_minmax(0,1fr)_6rem] gap-1.5">
              <label className={LABEL}>
                Tag
                <input type="number" name="date_day" min={1} value={date.day} onChange={(e) => setDate({ ...date, day: e.target.value })} className={FIELD} />
              </label>
              <label className={LABEL}>
                Monat
                <select name="date_month" value={date.month} onChange={(e) => setDate({ ...date, month: e.target.value })} className={FIELD}>
                  <option value="">–</option>
                  {calendar.months.map((m, i) => (
                    <option key={`${i}-${m.name}`} value={i + 1}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={LABEL}>
                Jahr
                <input type="number" name="date_year" value={date.year} onChange={(e) => setDate({ ...date, year: e.target.value })} className={FIELD} />
              </label>
            </div>
          )}
          <label className={`${LABEL} flex-[1_1_7rem]`}>
            Uhrzeit
            <input type="time" name="scene_time" defaultValue={formatClock(start.minute)} className={FIELD} />
          </label>
          <label className={`${LABEL} flex-[1_1_5rem]`}>
            Grad
            <input type="text" name="scene_temperature" defaultValue={start.temperature ?? ""} className={FIELD} />
          </label>
        </div>
        {until ? (
          <div className="flex items-end gap-1.5">
            {standard ? (
              <label className={`${LABEL} flex-1`}>
                bis
                <input type="date" name="scene_date_end" min={iso || undefined} className={FIELD} />
              </label>
            ) : (
              <div className="grid flex-1 grid-cols-[4.5rem_minmax(0,1fr)_6rem] gap-1.5">
                <label className={LABEL}>
                  bis Tag
                  <input type="number" name="date_end_day" min={1} className={FIELD} />
                </label>
                <label className={LABEL}>
                  Monat
                  <select name="date_end_month" defaultValue={date.month} className={FIELD}>
                    <option value="">–</option>
                    {calendar.months.map((m, i) => (
                      <option key={`${i}-${m.name}`} value={i + 1}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={LABEL}>
                  Jahr
                  <input type="number" name="date_end_year" defaultValue={date.year} className={FIELD} />
                </label>
              </div>
            )}
            <button type="button" onClick={() => setUntil(false)} aria-label="bis entfernen" className={`${ICON_BUTTON} ${FOCUS}`}>
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setUntil(true)} className={ADD}>
            <Plus className="h-4 w-4" strokeWidth={2} />
            bis (mehrere Tage)
          </button>
        )}
        {start.anchor && (
          <DayAnchorHint
            calendar={calendar}
            anchor={start.anchor}
            onPick={(d) => {
              setIso(`${String(d.year).padStart(4, "0")}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`);
              setDate({ year: String(d.year), month: String(d.month), day: String(d.day) });
            }}
          />
        )}
        <div className="flex flex-col gap-1.5 text-sm">
          Wetter
          <input type="hidden" name="scene_weather" value={weather ?? ""} />
          <div role="group" aria-label="Wetter" className="grid grid-cols-4 gap-1.5">
            {WEATHER.map((w) => {
              const on = weather === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setWeather(on ? null : w.id)}
                  className={`flex flex-col items-center gap-1 rounded-2xl px-0.5 py-2 text-xs leading-tight ${on ? `${TINT} font-bold` : QUIET} ${FOCUS}`}
                >
                  <WeatherIcon id={w.id} minute={start.minute} size={32} />
                  {w.name}
                </button>
              );
            })}
          </div>
        </div>
      </fieldset>

      {canCreateEvent &&
        (event ? (
          <div className="flex items-end gap-1.5">
            <label className={`${LABEL} flex-1 text-fg-soft`}>
              Name des Ereignisses
              <input type="text" name="event_title" maxLength={120} defaultValue={eventTitle} placeholder="Leer: wie die Szene" className={FIELD} />
            </label>
            <button type="button" onClick={() => setEvent(false)} aria-label="Ereignis entfernen" className={`${ICON_BUTTON} ${FOCUS}`}>
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setEvent(true)} className={ADD}>
            <Plus className="h-4 w-4" strokeWidth={2} />
            Ereignis im Kalender
          </button>
        ))}

      {summary ? (
        <label className={`${LABEL} text-fg-soft`}>
          Kurzbeschreibung für die Zeitleiste
          <textarea name="short_summary" rows={2} maxLength={300} autoFocus className={FIELD} />
        </label>
      ) : (
        <button type="button" onClick={() => setSummary(true)} className={ADD}>
          <Plus className="h-4 w-4" strokeWidth={2} />
          Kurzbeschreibung für die Zeitleiste
        </button>
      )}
    </div>
  );
}
