"use client";

import { useCallback, useEffect, useState } from "react";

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
export function useStoredText(key: string) {
  const [state, setState] = useState({ key, text: "" });
  const text = state.key === key ? state.text : "";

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
        return { key, text: value };
      });
    },
    [key],
  );

  useEffect(() => {
    // Erst nach dem Hydrieren lesen; was inzwischen schon getippt wurde, hat Vorrang
    Promise.resolve().then(() => {
      const saved = read(key);
      if (saved) setText((current) => current || saved);
    });
  }, [key, setText]);

  return [text, setText] as const;
}
