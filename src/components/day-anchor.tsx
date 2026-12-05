"use client";

import { formatDate, type WikiCalendar } from "@/lib/wiki-calendar";
import type { DayAnchor } from "@/lib/story-calendar";
import { addDays, type ClockDate } from "@/lib/world-clock";

const chip = "min-h-9 rounded-full border border-line px-3 text-sm text-fg-soft transition hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

// Beim Wählen eines Tages: wann das davor spielte, mit Knöpfen für denselben und den nächsten Tag
export function DayAnchorHint({ calendar, anchor, onPick }: { calendar: WikiCalendar; anchor: DayAnchor; onPick: (day: ClockDate) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-muted">
      <span className="min-w-0">
        „{anchor.title}“ war am {formatDate(calendar, anchor.day)}
      </span>
      <span className="flex gap-1.5">
        <button type="button" onClick={() => onPick(anchor.day)} className={chip}>
          Gleicher Tag
        </button>
        <button type="button" onClick={() => onPick(addDays(calendar, anchor.day, 1))} className={chip}>
          Nächster Tag
        </button>
      </span>
    </div>
  );
}
