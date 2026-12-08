"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Speichert einen Formular-Entwurf debounced in localStorage und stellt ihn
// beim erneuten Öffnen der Seite wieder her (z.B. nach versehentlichem
// Schließen des Tabs). `restored` wird erst true, nachdem der gespeicherte
// Stand (falls vorhanden) geladen wurde - solange kann der Aufrufer z.B.
// einen Editor noch nicht rendern, um ihn nicht doppelt zu initialisieren.
export function useDraft<T extends Record<string, string>>(key: string, empty: T) {
  const [draft, setDraft] = useState<T>(empty);
  const [restored, setRestored] = useState(false);
  const saveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Noch nicht geschriebener Stand: wird beim Neuladen/Schließen/Wegwechseln sofort gesichert (sonst gingen die letzten 0,4 Sekunden verloren)
  const pending = useRef<(() => void) | null>(null);

  useEffect(() => {
    Promise.resolve().then(() => {
      try {
        const raw = localStorage.getItem(key);
        if (raw) setDraft({ ...empty, ...JSON.parse(raw) });
      } catch {
        // ignore
      }
      setRestored(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const flush = () => {
      if (!pending.current) return;
      if (saveTimeout.current) clearTimeout(saveTimeout.current);
      pending.current();
    };
    const onHide = () => document.visibilityState === "hidden" && flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      // Auch beim Ausbauen des Feldes sofort sichern: Das nachfolgende Feld liest denselben Entwurf gleich wieder
      flush();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);

  const update = useCallback(
    (patch: Partial<T>) => {
      setDraft((prev) => {
        const next = { ...prev, ...patch };
        if (saveTimeout.current) clearTimeout(saveTimeout.current);
        const write = () => {
          pending.current = null;
          try {
            const hasContent = Object.values(next).some((v) => v.trim().length > 0);
            if (hasContent) {
              localStorage.setItem(key, JSON.stringify(next));
            } else {
              localStorage.removeItem(key);
            }
          } catch {
            // ignore
          }
        };
        pending.current = write;
        saveTimeout.current = setTimeout(write, 400);
        return next;
      });
    },
    [key],
  );

  const clear = useCallback(() => {
    if (saveTimeout.current) clearTimeout(saveTimeout.current);
    pending.current = null;
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }, [key]);

  return { draft, restored, update, clear };
}
