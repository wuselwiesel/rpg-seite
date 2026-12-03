"use client";

import { useState, useSyncExternalStore } from "react";
import { Snowflake } from "lucide-react";
import { SNOW_EVENT, SNOW_STORAGE_KEY, snowWanted } from "@/lib/palettes";

const subscribe = (cb: () => void) => {
  window.addEventListener(SNOW_EVENT, cb);
  return () => window.removeEventListener(SNOW_EVENT, cb);
};

// Schneefall ein- oder ausschalten (gilt für dieses Gerät)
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
  );
}
