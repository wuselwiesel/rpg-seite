"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { X } from "lucide-react";

// Spieltisch einer Szene: die Charaktere mit Lebenskraft und Zuständen. Am Computer eine Spalte links neben der
// Geschichte, am Handy und hochkant am Tablet eine Schublade von unten.
type Table = { openTable: () => void };

const Context = createContext<Table | null>(null);
export const useSceneTable = () => useContext(Context);

export function SceneTable({ enabled, head, cast, children }: { enabled: boolean; head?: React.ReactNode; cast: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!enabled) return <>{children}</>;

  return (
    <Context.Provider value={{ openTable: () => setOpen(true) }}>
      <div className="lg:flex lg:items-start">
        {open && <button type="button" aria-label="Schließen" onClick={() => setOpen(false)} className="fixed inset-0 z-40 bg-black/50 lg:hidden" />}
        <aside
          aria-label="Charaktere"
          className={`flex flex-col overflow-y-auto border-line bg-app print:hidden max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-50 max-lg:max-h-[82dvh] max-lg:rounded-t-2xl max-lg:border-t max-lg:shadow-2xl max-lg:transition-[translate,visibility] lg:sticky lg:top-0 lg:h-dvh lg:w-72 lg:shrink-0 lg:border-0 lg:bg-transparent ${
            open ? "" : "max-lg:invisible max-lg:translate-y-full"
          }`}
        >
          <div className="sticky top-0 z-10 flex shrink-0 justify-end bg-app px-2 pt-2 lg:hidden">
            <button type="button" onClick={() => setOpen(false)} aria-label="Schließen" className="flex h-9 w-9 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg">
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
          {/* Buchrand: oben das Kapitel, unten auf Höhe des Schreibfelds die Randnotizen */}
          {head && <div className="hidden px-5 pt-10 lg:block">{head}</div>}
          <div className="px-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:mt-auto lg:px-5 lg:pt-3">{cast}</div>
        </aside>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </Context.Provider>
  );
}
