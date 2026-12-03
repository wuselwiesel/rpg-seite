"use client";

import { useState, useSyncExternalStore } from "react";
import { Snowflake } from "lucide-react";
import { SNOW_AMOUNT_DEFAULT, SNOW_AMOUNT_KEY, SNOW_AMOUNT_MAX, SNOW_AMOUNT_MIN, SNOW_EVENT, SNOW_STORAGE_KEY, clampSnowAmount, snowAmount, snowWanted } from "@/lib/palettes";

const subscribe = (cb: () => void) => {
  window.addEventListener(SNOW_EVENT, cb);
  return () => window.removeEventListener(SNOW_EVENT, cb);
};

// Wie stark es schneit: Regler von leicht bis Schneesturm (gilt für dieses Gerät)
function SnowAmount() {
  const amount = useSyncExternalStore(subscribe, snowAmount, () => SNOW_AMOUNT_DEFAULT);
  const label = amount < 25 ? "leicht" : amount < 45 ? "sanft" : amount <= 60 ? "mittel" : amount < 85 ? "kräftig" : "Schneesturm";
  function change(value: string) {
    try {
      localStorage.setItem(SNOW_AMOUNT_KEY, String(clampSnowAmount(value)));
    } catch {
      /* nur für diese Sitzung nicht merkbar */
    }
    window.dispatchEvent(new Event(SNOW_EVENT));
  }
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3">
      <label htmlFor="snow-amount" className="flex items-center justify-between gap-3 text-sm font-medium text-fg">
        Stärke des Schneefalls
        <span className="text-xs font-normal text-muted">{label}</span>
      </label>
      <input
        id="snow-amount"
        type="range"
        min={SNOW_AMOUNT_MIN}
        max={SNOW_AMOUNT_MAX}
        step={5}
        value={amount}
        onChange={(e) => change(e.target.value)}
        aria-valuetext={label}
        className="mt-2 w-full cursor-pointer touch-pan-y accent-[var(--accent)]"
      />
      <div className="flex justify-between text-[11px] text-muted">
        <span>leicht</span>
        <span>Schneesturm</span>
      </div>
    </div>
  );
}

// Schnee und Lichterkette ein- oder ausschalten, dazu der Regler für die Stärke (gilt für dieses Gerät)
export function SnowToggle() {
  const on = useSyncExternalStore(subscribe, snowWanted, () => false);
  const [, force] = useState(0);
  function toggle() {
    try {
      localStorage.setItem(SNOW_STORAGE_KEY, on ? "off" : "on");
    } catch {
      /* nur für diese Sitzung nicht merkbar */
    }
    window.dispatchEvent(new Event(SNOW_EVENT));
    force((n) => n + 1);
  }
  return (
    <div className="flex flex-col gap-3">
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={toggle}
      className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-left transition hover:bg-surface-2"
    >
      <Snowflake className="h-5 w-5 shrink-0 text-accent" strokeWidth={2} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-fg">Schnee und Lichterkette</span>
        <span className="block text-xs text-muted">In der Winterzeit (1. Dezember bis 6. Januar) von selbst an.</span>
      </span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? "bg-accent-strong" : "bg-surface-3"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[1.375rem]" : "left-0.5"}`} />
      </span>
    </button>
    {on && <SnowAmount />}
    </div>
  );
}
