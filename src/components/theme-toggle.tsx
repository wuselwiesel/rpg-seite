"use client";

import { applyAppLogo, getStoredLogoId } from "@/lib/app-logos";
import { useState, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

function subscribe(callback: () => void) {
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

function getSnapshot() {
  if (typeof document === "undefined") return false;
  return document.documentElement.classList.contains("dark");
}

function getServerSnapshot() {
  return false;
}

export function ThemeToggle({ size = "h-9 w-9" }: { size?: string } = {}) {
  const isDark = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [, forceRerender] = useState(0);

  function toggle() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
    applyAppLogo(getStoredLogoId(), next);
    forceRerender((n) => n + 1);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={isDark ? "Zum hellen Modus wechseln" : "Zum dunklen Modus wechseln"}
      aria-label={isDark ? "Zum hellen Modus wechseln" : "Zum dunklen Modus wechseln"}
      className={`flex ${size} items-center justify-center rounded-full text-fg-soft transition hover:bg-surface-2 hover:text-fg`}
    >
      {isDark ? <Sun className="h-[18px] w-[18px]" strokeWidth={2} /> : <Moon className="h-[18px] w-[18px]" strokeWidth={2} />}
    </button>
  );
}
