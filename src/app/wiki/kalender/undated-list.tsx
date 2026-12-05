"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setDayFromCalendar } from "@/app/story/actions";
import { EventDateFields } from "@/components/event-date-fields";
import { FOCUS, HEADING, QUIET_LINK, SHEET, SHEET_SHADOW } from "@/components/world-clock/style";
import type { DayAnchor } from "@/lib/story-calendar";
import type { WikiCalendar } from "@/lib/wiki-calendar";

export type UndatedItem = { key: string; sceneId: string; chapterId: string | null; title: string; sub: string; href: string; anchor: DayAnchor | null; canSet: boolean };

// Szenen und Kapitel, die noch an keinem Tag stehen, mit „Tag wählen“
export function UndatedList({ calendar, items, year }: { calendar: WikiCalendar; items: UndatedItem[]; year: number }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className={`${SHEET} ${SHEET_SHADOW} divide-y divide-line overflow-hidden rounded-[24px]`}>
      {items.map((item) => (
        <li key={item.key} className="flex flex-col px-4 py-2.5">
          <div className="flex items-center gap-3">
            <Link href={item.href} className={`min-w-0 flex-1 hover:underline ${FOCUS}`}>
              <span className={`block text-base font-bold leading-snug ${HEADING}`}>{item.title}</span>
              <span className="block text-[13px]">{item.sub}</span>
            </Link>
            {item.canSet && (
              <button type="button" onClick={() => setOpen(open === item.key ? null : item.key)} aria-expanded={open === item.key} aria-label={`Tag wählen für ${item.title}`} className={`${QUIET_LINK} ${FOCUS} shrink-0`}>
                {open === item.key ? "Abbrechen" : "Tag wählen"}
              </button>
            )}
          </div>
          {open === item.key && <DayForm calendar={calendar} item={item} year={year} onDone={() => setOpen(null)} />}
        </li>
      ))}
    </ul>
  );
}

function DayForm({ calendar, item, year, onDone }: { calendar: WikiCalendar; item: UndatedItem; year: number; onDone: () => void }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (!data.get("date_year") || !data.get("date_month") || !data.get("date_day")) return setError("Bitte Jahr, Monat und Tag angeben.");
    setError(null);
    start(async () => {
      const message = await setDayFromCalendar(item.sceneId, item.chapterId, data);
      if (message) return setError(message);
      onDone();
      router.refresh();
    });
  }

  // Jahr vorbelegen (das des Anschlusses, sonst das gezeigte), dann fehlen nur Monat und Tag
  return (
    <form onSubmit={save} className="flex flex-col gap-3 pt-3 font-sans">
      <EventDateFields prefix="date" calendar={calendar} initial={{ year: item.anchor?.day.year ?? year, month: null, day: null }} label="Tag der Handlung" anchor={item.anchor} />
      <button type="submit" disabled={pending} className="min-h-11 self-start rounded-lg bg-accent-strong px-4 text-sm font-medium text-on-accent-strong disabled:opacity-60">
        Speichern
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </form>
  );
}
