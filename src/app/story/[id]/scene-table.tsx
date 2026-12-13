"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { ChevronsLeft, Users, X } from "lucide-react";

// Spieltisch einer Szene: die Charaktere mit Lebenskraft und Zuständen. Am Computer eine Spalte links neben der
// Geschichte, am Handy und hochkant am Tablet eine Schublade von unten.
type Table = { openTable: () => void };

const Context = createContext<Table | null>(null);

// Am Computer lässt sich die Spalte zuklappen; das merkt sich der Browser für alle Szenen
const KEY = "wortwinkel:spieltisch-zu";
const EVENT = "wortwinkel:spieltisch";
function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
function readClosed() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
function setClosed(closed: boolean) {
  try {
    localStorage.setItem(KEY, closed ? "1" : "");
  } catch {
    /* egal */
  }
  window.dispatchEvent(new Event(EVENT));
}
export const useSceneTable = () => useContext(Context);

export function SceneTable({ enabled, head, cast, children }: { enabled: boolean; head?: React.ReactNode; cast: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const closed = useSyncExternalStore(subscribe, readClosed, () => false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!enabled) return <>{children}</>;

  return (
    <Context.Provider value={{ openTable: () => setOpen(true) }}>
      {/* data-tisch: der Kapitelstreifen über der Geschichte erscheint am Computer nur, wenn die Spalte zu ist */}
      <div className="lg:flex lg:items-start" data-tisch={closed ? "zu" : "offen"}>
        {open && <button type="button" aria-label="Schließen" onClick={() => setOpen(false)} className="fixed inset-0 z-40 bg-black/50 lg:hidden" />}
        <aside
          aria-label="Charaktere"
          className={`relative flex flex-col overflow-y-auto border-line bg-app print:hidden max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-50 max-lg:max-h-[82dvh] max-lg:rounded-t-2xl max-lg:border-t max-lg:shadow-2xl max-lg:transition-[translate,visibility] lg:sticky lg:top-0 lg:h-dvh lg:shrink-0 lg:border-0 lg:bg-transparent ${closed ? "lg:w-14" : "lg:w-72"} ${
            open ? "" : "max-lg:invisible max-lg:translate-y-full"
          }`}
        >
          <div className="sticky top-0 z-10 flex shrink-0 justify-end bg-app px-2 pt-2 lg:hidden">
            <button type="button" onClick={() => setOpen(false)} aria-label="Schließen" className="flex h-9 w-9 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg">
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
          {closed ? (
            <button
              type="button"
              onClick={() => setClosed(false)}
              aria-label="Charaktere einblenden"
              data-tip="Charaktere einblenden"
              className="mx-auto mb-3 mt-auto hidden h-10 w-10 items-center justify-center rounded-xl text-fg-soft transition hover:bg-surface-2 hover:text-fg lg:flex"
            >
              <Users className="h-5 w-5" strokeWidth={2} />
            </button>
          ) : null}
          {/* Oben das Kapitel, unten auf Höhe des Schreibfelds der Steckbrief */}
          {head && <div className={`hidden px-5 pt-10 ${closed ? "" : "lg:block"}`}>{head}</div>}
          <div className={`px-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:mt-auto lg:px-5 lg:pb-2 lg:pt-3 ${closed ? "lg:hidden" : ""}`}>{cast}</div>
          {/* Ausblenden als eigene Zeile ganz unten, an derselben Stelle wie das Einblenden; verdeckt so nichts */}
          {!closed && (
            <div className="hidden shrink-0 px-2 pb-3 lg:flex">
              <button
                type="button"
                onClick={() => setClosed(true)}
                aria-label="Charaktere ausblenden"
                data-tip="Charaktere ausblenden"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-fg-soft transition hover:bg-surface-2 hover:text-fg"
              >
                <ChevronsLeft className="h-5 w-5" strokeWidth={2} />
              </button>
            </div>
          )}
        </aside>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </Context.Provider>
  );
}
