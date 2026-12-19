"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { BADGE_REFRESH_EVENT, refreshAppBadge } from "@/lib/app-badge";

// Zahl am App-Symbol = ungelesene Benachrichtigungen + Chat-Nachrichten (`lib/badge-count.ts`). Hält sie aktuell, solange die installierte App offen ist.
// Ist sie zu, übernimmt das der Service Worker bei jeder Push-Meldung.
export function AppBadge() {
  const pathname = usePathname();

  useEffect(() => {
    const installed =
      window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    if (!installed || !("setAppBadge" in navigator)) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void refreshAppBadge(navigator);
    };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener(BADGE_REFRESH_EVENT, refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(BADGE_REFRESH_EVENT, refresh);
    };
  }, [pathname]);

  return null;
}
