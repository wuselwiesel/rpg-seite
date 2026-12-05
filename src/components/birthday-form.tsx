"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setBirthday } from "@/app/characters/birthday-actions";
import type { Birthday } from "@/lib/story-calendar";
import type { WikiCalendar } from "@/lib/wiki-calendar";

const FIELD = "min-h-11 min-w-0 rounded-lg border border-line bg-app px-3 py-2 text-base text-fg outline-none focus:border-accent";

export type BirthdayChoice = { id: string; name: string; birthday: Birthday | null };

// Geburtstag eines Charakters eintragen (steht danach im ChaBo und jedes Jahr im Kalender)
export function BirthdayForm({ calendar, characters }: { calendar: WikiCalendar; characters: BirthdayChoice[] }) {
  const router = useRouter();
  const [id, setId] = useState(characters[0]?.id ?? "");
  const current = characters.find((c) => c.id === id);
  const [day, setDay] = useState(current?.birthday ? String(current.birthday.day) : "");
  const [month, setMonth] = useState(current?.birthday ? String(current.birthday.month) : "");
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [pending, start] = useTransition();

  function pick(nextId: string) {
    const birthday = characters.find((c) => c.id === nextId)?.birthday;
    setId(nextId);
    setDay(birthday ? String(birthday.day) : "");
    setMonth(birthday ? String(birthday.month) : "");
    setMessage(null);
  }

  function save(remove: boolean) {
    setMessage(null);
    if (!remove && (!day || !month)) return setMessage({ text: "Bitte Tag und Monat wählen.", bad: true });
    start(async () => {
      const error = await setBirthday(id, remove ? null : Number(month), remove ? null : Number(day));
      if (error) return setMessage({ text: error, bad: true });
      if (remove) {
        setDay("");
        setMonth("");
      }
      setMessage({ text: remove ? "Entfernt" : "Gespeichert", bad: false });
      router.refresh();
    });
  }

  if (!current) return null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
      className="flex flex-wrap items-end gap-2 font-sans"
    >
      {characters.length > 1 && (
        <label className="flex flex-[1_1_100%] flex-col gap-1 text-sm text-muted">
          Charakter
          <select value={id} onChange={(e) => pick(e.target.value)} className={FIELD}>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="flex w-20 flex-col gap-1 text-sm text-muted">
        Tag
        <input type="number" min={1} max={calendar.months[Number(month) - 1]?.days} value={day} onChange={(e) => setDay(e.target.value)} className={FIELD} />
      </label>
      <label className="flex flex-[1_1_8rem] flex-col gap-1 text-sm text-muted">
        Monat
        <select value={month} onChange={(e) => setMonth(e.target.value)} className={FIELD}>
          <option value="">–</option>
          {calendar.months.map((m, i) => (
            <option key={`${i}-${m.name}`} value={i + 1}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={pending} className="min-h-11 rounded-lg bg-accent-strong px-4 text-sm font-medium text-on-accent-strong disabled:opacity-60">
        Speichern
      </button>
      {current.birthday && (
        <button type="button" disabled={pending} onClick={() => save(true)} className="min-h-11 px-2 text-sm text-muted transition hover:text-fg">
          Entfernen
        </button>
      )}
      {message && (
        <p role={message.bad ? "alert" : "status"} className={`w-full text-sm ${message.bad ? "text-red-600 dark:text-red-400" : "text-muted"}`}>
          {message.text}
        </p>
      )}
    </form>
  );
}
