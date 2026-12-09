"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { CHARACTER_COOKIE, WORLD_COOKIE, selectionMismatch } from "@/lib/selection-guard";

const ONE_YEAR = 60 * 60 * 24 * 365;

// Hält die Auswahl von Welt und Charakter je Tab stabil. Die Cookies gelten für den ganzen Browser: Wechselt man in einem anderen Tab oder im Fenster der
// installierten App die Welt, würde dieser Tab sonst bei der nächsten Seite die andere Welt laden (Kopfzeile alt, Inhalt neu) und beim „Aktivieren“
// in die andere Welt springen. Kehrt man in den Tab zurück, wird das Cookie wieder auf das gesetzt, was er zeigt, und die Seite neu geladen.
export function ActiveSelectionGuard({ worldId, characterId }: { worldId: string | null; characterId: string | null }) {
  const router = useRouter();
  const shown = useRef({ worldId, characterId });
  useEffect(() => {
    shown.current = { worldId, characterId };
  }, [worldId, characterId]);

  useEffect(() => {
    let timer: number | undefined;
    const check = (confirm: boolean) => {
      const diff = selectionMismatch(document.cookie, shown.current);
      if (!diff.world && !diff.character) return;
      // Zwischen Cookie und neu gezeichneter Kopfzeile liegt beim eigenen Wechsel ein kurzer Moment: erst beim zweiten Blick handeln
      if (!confirm) {
        timer = window.setTimeout(() => check(true), 900);
        return;
      }
      if (diff.world) document.cookie = `${WORLD_COOKIE}=${diff.world}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
      if (diff.character) document.cookie = `${CHARACTER_COOKIE}=${diff.character}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
      router.refresh();
    };
    const onBack = () => {
      if (document.visibilityState !== "visible") return;
      window.clearTimeout(timer);
      check(false);
    };
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    window.addEventListener("pageshow", onBack);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
      window.removeEventListener("pageshow", onBack);
    };
  }, [router]);

  return null;
}
