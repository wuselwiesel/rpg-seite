"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MapPin } from "lucide-react";
import { setCharacterAvailability } from "@/app/characters/availability-actions";
import { AVAILABILITY_LABEL, type Availability } from "@/lib/availability";

const DOT: Record<Availability, string> = { free: "bg-green-500", busy: "bg-red-500" };

// Steckbrief am Spieltisch: Verfügbarkeit und Aufenthalt. Beim eigenen Charakter antippen und direkt ändern,
// auch den Ort der Szene mit einem Tipp übernehmen.
export function Whereabouts({
  characterId,
  own,
  availability,
  location,
  sceneLocation,
  startOpen = false,
}: {
  characterId: string;
  own: boolean;
  availability: Availability | null;
  location: string | null;
  sceneLocation: string | null;
  // Gleich mit offenem Feld anzeigen (eigenes Feld unter der Liste)
  startOpen?: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(startOpen);
  // Sofort anzeigen, was gewählt wurde; der Server bestätigt im Hintergrund
  const [shown, setShown] = useState<{ availability: Availability | null; location: string | null } | null>(null);
  const [place, setPlace] = useState(location ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const now = shown ?? { availability, location };

  function save(next: { availability: Availability | null; location: string | null }) {
    setShown(next);
    setError(null);
    startTransition(async () => {
      const err = await setCharacterAvailability(characterId, next.availability, next.location ?? "");
      if (err) {
        setError(err);
        setShown(null);
        return;
      }
      router.refresh();
    });
  }

  const line = (now.availability || now.location) && (
    <span className="flex min-w-0 items-center gap-1.5">
      {now.availability && <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[now.availability]}`} />}
      <span className="truncate">{[now.availability ? AVAILABILITY_LABEL[now.availability] : null, now.location].filter(Boolean).join(", ")}</span>
    </span>
  );

  if (!own) return line ? <p className="mt-0.5 text-xs text-muted">{line}</p> : null;

  return (
    <div className="mt-0.5 text-xs text-muted">
      <button
        type="button"
        onClick={() => {
          setPlace(now.location ?? "");
          setEditing((v) => !v);
        }}
        aria-expanded={editing}
        className="flex max-w-full items-center rounded-md text-left transition hover:text-fg"
      >
        {line || <span className="italic">Ort und Verfügbarkeit setzen</span>}
      </button>
      {editing && (
        <div className="mt-2 flex flex-col gap-2 animate-[pop-in_0.14s_ease-out]">
          <div role="radiogroup" aria-label="Verfügbarkeit" className="grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1">
            {(["free", "busy"] as const).map((a) => (
              <button
                key={a}
                type="button"
                role="radio"
                aria-checked={now.availability === a}
                disabled={pending}
                // Nochmal tippen nimmt die Angabe wieder weg
                onClick={() => save({ availability: now.availability === a ? null : a, location: now.location })}
                className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1 transition ${now.availability === a ? "bg-surface font-medium text-fg shadow-sm" : "hover:text-fg"}`}
              >
                <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${DOT[a]}`} />
                {AVAILABILITY_LABEL[a]}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save({ availability: now.availability, location: place.trim() || null });
              setEditing(false);
            }}
            className="flex items-center gap-1.5"
          >
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Aufenthalt</span>
              <MapPin className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2" strokeWidth={2} />
              <input
                value={place}
                onChange={(e) => setPlace(e.target.value)}
                maxLength={60}
                placeholder="Ort eintragen"
                className="w-full rounded-md border border-line bg-app py-1.5 pl-7 pr-2 text-sm text-fg outline-none focus:border-accent"
              />
            </label>
            <button type="submit" disabled={pending} className="rounded-md bg-accent-strong px-2.5 py-1.5 text-xs font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50">
              Speichern
            </button>
          </form>
          {sceneLocation && sceneLocation !== now.location && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setPlace(sceneLocation);
                save({ availability: now.availability, location: sceneLocation });
                setEditing(false);
              }}
              className="inline-flex items-center gap-1 self-start rounded-full border border-line px-2.5 py-1 transition hover:border-accent hover:text-accent"
            >
              <MapPin className="h-3 w-3" strokeWidth={2.25} />
              {sceneLocation} übernehmen
            </button>
          )}
        </div>
      )}
      {error && <p className="mt-1 text-rose-600 dark:text-rose-400">{error}</p>}
    </div>
  );
}
