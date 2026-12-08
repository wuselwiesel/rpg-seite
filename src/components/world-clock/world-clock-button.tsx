"use client";

import { useEffect, useState } from "react";
import { setClockRunning, setClockSpeed, setClockTime, type ClockResult } from "@/app/story/clock-actions";
import { useRouter } from "next/navigation";
import type { WikiCalendar } from "@/lib/wiki-calendar";
import { clockAt, formatClock, type ClockRow } from "@/lib/world-clock";
import { ClockDialog, type ClockActions } from "./clock-dialog";
import { MiniClock } from "./pictures";
import { FOCUS, QUIET } from "./style";

// Die Spieluhr der Welt (im Kalender): zeigt die Uhrzeit, ein Tipp öffnet die große Uhr
export function WorldClockButton({ worldId, initial, calendar, isAdmin, serverNow }: { worldId: string; initial: ClockRow | null; calendar: WikiCalendar; isAdmin: boolean; serverNow: number }) {
  const [row, setRow] = useState(initial);
  const [seen, setSeen] = useState(initial);
  const [now, setNow] = useState(serverNow);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  // Neuer Stand vom Server (z. B. nach „Uhr auf diesen Tag stellen“)
  if (initial !== seen) {
    setSeen(initial);
    setRow(initial);
  }

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const time = clockAt(row, calendar, now);

  async function apply(action: Promise<ClockResult>): Promise<string | null> {
    const result = await action;
    if ("error" in result) return result.error;
    setRow(result.row);
    setNow(Date.now());
    // „Heute“ im Kalender richtet sich nach der Uhr
    router.refresh();
    return null;
  }
  const actions: ClockActions = {
    running: (value) => apply(setClockRunning(worldId, value)),
    speed: (value) => apply(setClockSpeed(worldId, value)),
    time: (date, minute) => apply(setClockTime(worldId, date, minute)),
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`flex min-h-10 items-center gap-2 rounded-full px-1 text-sm print:hidden ${QUIET} ${FOCUS}`}>
        <MiniClock minute={time.minute} className="h-8 w-8 text-accent" />
        {formatClock(time.minute)} Uhr in der Welt
      </button>
      {open && (
        <ClockDialog title="Spieluhr" place="in der Welt" presence="Die Zeit läuft nur, während jemand in einer Szene dieser Welt ist." time={time} running={row?.running ?? true} speed={row?.speed} canSet={isAdmin || !!row?.open_to_all} calendar={calendar} actions={actions} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
