"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setClockTime } from "@/app/story/clock-actions";
import { MoonDialog } from "@/components/world-clock/moon-dialog";
import { MoonDisc } from "@/components/world-clock/pictures";
import { FOCUS, QUIET_LINK } from "@/components/world-clock/style";
import type { ClockDate } from "@/lib/world-clock";

// Der große Mond eines Tages: ein Tipp öffnet den Mondkalender
export function MoonButton({ date, fraction, label }: { date: ClockDate; fraction: number; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`${label}. Mondkalender öffnen`} className={`shrink-0 rounded-full ${FOCUS}`}>
        <MoonDisc fraction={fraction} size={48} />
      </button>
      {open && <MoonDialog date={date} onClose={() => setOpen(false)} />}
    </>
  );
}

// „Uhr auf diesen Tag stellen“: der Tag wird in der Welt zu „heute“, die Uhrzeit bleibt
export function SetClockDay({ worldId, date, minute, active }: { worldId: string; date: ClockDate; minute: number; active: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (active) return <span className="min-h-10 px-1 text-sm leading-10">Die Uhr steht auf diesem Tag</span>;
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await setClockTime(worldId, date, Math.floor(minute));
            if ("error" in result) setError(result.error);
            else router.refresh();
          })
        }
        className={`${QUIET_LINK} ${FOCUS} disabled:opacity-60`}
      >
        Uhr auf diesen Tag stellen
      </button>
      {error && (
        <p role="alert" className="w-full text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </>
  );
}
