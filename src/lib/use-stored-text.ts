"use client";

import { useCallback, useEffect, useState } from "react";
import { holdUnsent, releaseUnsent, takeUnsent } from "./unsent";

function read(key: string) {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

// Text eines Eingabefelds (z. B. eines Chats), der ein Neuladen übersteht. Geschrieben wird bei jeder Änderung sofort:
// Auf dem Handy wird eine Seite oft ohne Vorwarnung neu geladen, ein verzögertes Speichern ginge dabei verloren.
// Leerer Text löscht den Eintrag.
//
// Dritter Rückgabewert (`outbox`): Beim Absenden `hold(text)` aufrufen, bevor das Feld geleert wird, und `release(kennung)`, sobald der Server
// geantwortet hat. Kommt keine Antwort (Server hängt, Seite wird neu geladen), steht der Text beim nächsten Öffnen wieder im Feld
// (`recovered` ist dann true, damit ein Hinweis erscheinen kann).
export function useStoredText(key: string) {
  const [state, setState] = useState({ key, text: "", recovered: false });
  const text = state.key === key ? state.text : "";
  const recovered = state.key === key && state.recovered;

  const setText = useCallback(
    (next: string | ((prev: string) => string)) => {
      setState((prev) => {
        const before = prev.key === key ? prev.text : "";
        const value = typeof next === "function" ? next(before) : next;
        try {
          if (value.trim()) localStorage.setItem(key, value);
          else localStorage.removeItem(key);
        } catch {
          // ohne Speicher bleibt der Text nur im Feld
        }
        // Wer wieder tippt, hat den Hinweis gelesen
        return { key, text: value, recovered: prev.key === key && prev.recovered && value === before };
      });
    },
    [key],
  );

  const hold = useCallback(
    (value: string) => {
      try {
        return holdUnsent(localStorage, key, value);
      } catch {
        return "";
      }
    },
    [key],
  );
  const release = useCallback(
    (id: string) => {
      try {
        releaseUnsent(localStorage, key, id);
      } catch {
        // egal
      }
    },
    [key],
  );

  useEffect(() => {
    // Erst nach dem Hydrieren lesen; was inzwischen schon getippt wurde, hat Vorrang
    Promise.resolve().then(() => {
      const saved = read(key);
      let unsent: string[] = [];
      try {
        unsent = takeUnsent(localStorage, key);
      } catch {
        // egal
      }
      if (unsent.length > 0) {
        setState((prev) => {
          const current = prev.key === key ? prev.text : "";
          const value = [...unsent, current || saved].filter(Boolean).join("\n\n");
          try {
            localStorage.setItem(key, value);
          } catch {
            // egal
          }
          return { key, text: value, recovered: true };
        });
      } else if (saved) {
        setText((current) => current || saved);
      }
    });
  }, [key, setText]);

  return [text, setText, { hold, release, recovered }] as const;
}
