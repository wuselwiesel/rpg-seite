"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmDialog } from "@/components/confirm-dialog";
import { markCharacterDead, reviveCharacter } from "@/app/characters/death-actions";
import { DEATH_DATE_MAX, DEATH_NOTE_MAX, pastDeathSummary, type DeathInfo } from "@/lib/character-death";

export type ChaboDeathProps = {
  characterId: string;
  characterName: string;
  dead: boolean;
  info: DeathInfo | null;
  // Szenen, in denen der Charakter geschrieben hat (neueste zuerst), zur Auswahl „gestorben in“
  scenes: { id: string; title: string }[];
};

const input = "w-full rounded-lg border border-line bg-app px-3 py-2.5 text-sm text-fg outline-none focus:border-accent";
const label = "flex flex-col gap-1.5 text-sm text-fg-soft";

// Nur beim Bearbeiten des ChaBos: als verstorben kennzeichnen, Angaben ändern oder wiederbeleben
export function ChaboDeath({ characterId, characterName, dead, info, scenes }: ChaboDeathProps) {
  const router = useRouter();
  const [open, setOpen] = useState(dead);
  const [date, setDate] = useState(dead ? (info?.date ?? "") : "");
  const [storyId, setStoryId] = useState(dead ? (info?.storyId ?? "") : "");
  const [note, setNote] = useState(dead ? (info?.note ?? "") : "");
  const [returned, setReturned] = useState("");
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const past = !dead ? pastDeathSummary(info) : null;
  // Szene aus den Angaben auch zeigen, wenn sie nicht unter den eigenen Szenen ist
  const sceneOptions = info?.storyId && !scenes.some((s) => s.id === info.storyId) ? [{ id: info.storyId, title: info.storyTitle ?? "Szene" }, ...scenes] : scenes;

  function run(action: () => Promise<string | null>, done: string) {
    setMessage(null);
    start(async () => {
      const err = await action();
      setMessage(err ? { error: true, text: err } : { error: false, text: done });
      if (!err) router.refresh();
    });
  }

  async function save() {
    if (!dead && !(await confirmDialog({ message: `${characterName} als verstorben kennzeichnen? Danach nicht mehr spielbar.`, confirmLabel: "Als verstorben speichern" }))) return;
    run(() => markCharacterDead(characterId, { date, storyId, note }), dead ? "Gespeichert" : "Als verstorben gespeichert");
  }

  async function revive() {
    if (!(await confirmDialog({ message: `${characterName} wiederbeleben?`, confirmLabel: "Wiederbeleben" }))) return;
    run(() => reviveCharacter(characterId, returned), "Wiederbelebt");
  }

  return (
    <section aria-labelledby="chabo-death-title" className={`flex flex-col gap-4 rounded-2xl border p-5 @xl:p-6 ${dead ? "border-fg-soft/40 bg-surface-2/60" : "border-line bg-surface"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="chabo-death-title" className="font-serif text-xl text-fg">
            {dead ? "† Verstorben" : "Verstorben"}
          </h2>
          {past && <p className="mt-1 text-sm text-muted">{past}</p>}
        </div>
        {!dead && (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-fg">
            <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
            Ist verstorben
          </label>
        )}
      </div>

      {open && (
        <div className="grid gap-3 @xl:grid-cols-2">
          <label className={label}>
            Todestag (Kalender der Welt)
            <input value={date} onChange={(e) => setDate(e.target.value)} maxLength={DEATH_DATE_MAX} placeholder="3. Nebelmond 1712" className={input} />
          </label>
          <label className={label}>
            Gestorben in der Szene
            <select value={storyId} onChange={(e) => setStoryId(e.target.value)} className={input}>
              <option value="">Keine Szene</option>
              {sceneOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <label className={`${label} @xl:col-span-2`}>
            Umstände
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={DEATH_NOTE_MAX} rows={2} placeholder="Ein Satz, wie es geschah" className={`${input} resize-y`} />
          </label>
          <div className="flex flex-wrap items-center gap-3 @xl:col-span-2">
            <button type="button" disabled={pending} onClick={save} className="rounded-lg bg-accent-strong px-4 py-2 text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-60">
              {dead ? "Angaben speichern" : "Als verstorben speichern"}
            </button>
            {message && <span className={`text-sm ${message.error ? "text-red-400" : "text-muted"}`}>{message.text}</span>}
          </div>
        </div>
      )}

      {dead && (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <h3 className="text-sm font-medium text-fg">Wiederbeleben</h3>
          <div className="flex flex-wrap items-end gap-3">
            <label className={`${label} min-w-[12rem] flex-1`}>
              Rückkehr am (optional)
              <input value={returned} onChange={(e) => setReturned(e.target.value)} maxLength={DEATH_DATE_MAX} placeholder="9. Frostmond 1712" className={input} />
            </label>
            <button type="button" disabled={pending} onClick={revive} className="rounded-lg border border-line px-4 py-2.5 text-sm font-medium text-fg-soft transition hover:border-accent hover:text-accent disabled:opacity-60">
              Wiederbeleben
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
