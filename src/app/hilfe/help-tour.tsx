"use client";

import { useState } from "react";
import { HelpShot, type HelpShotProps } from "./help-shot";

export type TourView = { label: string; shot: HelpShotProps };
export type TourGroup = { label: string; views: TourView[] };

// Mehrere Bildschirmfotos, aber immer nur eins auf einmal: oben Gerät (falls mehrere), darunter die Ansichten als Reiter
export function HelpTour({ groups, label }: { groups: TourGroup[]; label: string }) {
  const [g, setG] = useState(0);
  const [v, setV] = useState(0);
  const group = groups[g];
  const view = group.views[Math.min(v, group.views.length - 1)];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {groups.length > 1 && (
          <div role="radiogroup" aria-label={`${label}: Gerät`} className="inline-flex rounded-full bg-surface-2 p-1">
            {groups.map((x, i) => (
              <button
                key={x.label}
                type="button"
                role="radio"
                aria-checked={g === i}
                onClick={() => {
                  setG(i);
                  setV(0);
                }}
                className={`rounded-full px-3.5 py-1 text-sm transition ${g === i ? "bg-surface font-medium text-fg shadow-sm" : "text-muted hover:text-fg"}`}
              >
                {x.label}
              </button>
            ))}
          </div>
        )}
        {group.views.length > 1 && (
          <div role="tablist" aria-label={label} className="flex flex-wrap gap-1">
            {group.views.map((x, i) => (
              <button
                key={x.label}
                type="button"
                role="tab"
                aria-selected={view === x}
                onClick={() => setV(i)}
                className={`border-b-2 px-2 py-1 text-sm transition ${view === x ? "border-amber-300 text-fg" : "border-transparent text-muted hover:text-fg"}`}
              >
                {x.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div role={group.views.length > 1 ? "tabpanel" : undefined} key={view.shot.src} className="animate-[pop-in_0.14s_ease-out]">
        <HelpShot {...view.shot} />
      </div>
    </div>
  );
}
