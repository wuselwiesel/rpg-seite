"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startNextScene } from "../actions";
import { RichTextEditor } from "@/components/rich-text-editor";
import { SceneTimeFields } from "@/components/world-clock/scene-time-fields";
import { useWorldRights } from "@/components/rights-context";
import type { SceneTimeStart } from "@/lib/scene-clock-data";
import type { WikiCalendar } from "@/lib/wiki-calendar";

const field = "rounded-md border border-line bg-surface px-3 py-2 text-base text-fg outline-none focus:border-accent sm:text-sm";

// Neues Kapitel = neue Szene: Titel, Anfangstext, Zeit und Wetter, Ort und eine Zusammenfassung der abgeschlossenen Szene.
export function NextSceneForm({
  storyPostId,
  writerId,
  calendar,
  locations,
  location,
  timeStart,
  onDone,
}: {
  storyPostId: string;
  writerId: string;
  calendar: WikiCalendar;
  locations: string[];
  location: string | null;
  timeStart: SceneTimeStart;
  onDone: () => void;
}) {
  const router = useRouter();
  const rights = useWorldRights();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const result = await startNextScene(storyPostId, formData);
      if ("error" in result) setError(result.error);
      else router.push(`/story/${result.id}`);
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-lg bg-surface-2 p-3">
      <input type="hidden" name="character_id" value={writerId} />
      <input type="text" name="title" required maxLength={100} placeholder="Titel der neuen Szene, z. B. Der Nebel steigt" className={field} />
      <RichTextEditor name="content" placeholder="Erzähl, wie es weitergeht..." allowFontSelection minHeight={90} />
      <input type="text" name="location" list="next-scene-locations" maxLength={80} defaultValue={location ?? ""} placeholder="Ort (optional)" aria-label="Ort" className={field} />
      <datalist id="next-scene-locations">
        {locations.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      <SceneTimeFields calendar={calendar} start={timeStart} canCreateEvent={rights.wikiCreate} />
      <textarea name="recap" maxLength={1500} rows={2} placeholder="Zusammenfassung der abgeschlossenen Szene (optional)" className={field} />
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50">
          {pending ? "Lege an..." : "Neue Szene beginnen"}
        </button>
        <button type="button" onClick={onDone} className="rounded-md px-3 py-1.5 text-xs text-muted hover:text-fg">
          Abbrechen
        </button>
      </div>
    </form>
  );
}
