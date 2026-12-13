"use client";

import { useEffect, useRef, useState } from "react";
import { BookMarked, ChevronDown } from "lucide-react";
import { chapterLabelText } from "@/lib/chapters";

export type StripChapter = { anchor: string; n: number; title: string; label?: string | null };

// Schmaler Streifen oben in der Szene: zeigt das Kapitel, in dem man gerade liest („Kapitel 2 · Das nächste Drama“), und öffnet die Kapitelliste.
// Er bleibt beim Scrollen oben stehen und ersetzt die frühere Chip-Zeile und den schwebenden Kapitel-Knopf.
// Kapitel, in dem man gerade liest: seine Überschrift ist über die Linie (px von oben) gerutscht
export function useCurrentChapter(chapters: StripChapter[], getLine: () => number): number {
  const [current, setCurrent] = useState(0);
  const lineRef = useRef(getLine);
  useEffect(() => {
    lineRef.current = getLine;
  });
  useEffect(() => {
    let frame = 0;
    function update() {
      frame = 0;
      let found = 0;
      const line = lineRef.current();
      chapters.forEach((c, i) => {
        // Versteckte (eingeklappte) Überschriften haben keine Größe: sie zählen nicht
        const el = Array.from(document.querySelectorAll<HTMLElement>(`#${CSS.escape(c.anchor)}`)).find((e) => e.offsetParent !== null);
        if (el && el.getBoundingClientRect().top <= line) found = i;
      });
      setCurrent(found);
    }
    function onScroll() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [chapters]);
  return current;
}

export function ChapterStrip({ chapters, className = "" }: { chapters: StripChapter[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  // Ein Kapitel gilt als „aktuell“, sobald seine Überschrift unter den Streifen gerutscht ist (mindestens 120 px: so weit landet sie nach einem Sprung (scroll-mt-28 = 112 px))
  const current = useCurrentChapter(chapters, () => Math.max((wrapRef.current?.getBoundingClientRect().bottom ?? 0) + 6, 120));

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const c = chapters[Math.min(current, chapters.length - 1)];
  if (!c) return null;
  return (
    <div ref={wrapRef} className={`below-lights sticky top-[57px] z-10 mb-3 lg:top-0 ${className}`}>
      <nav aria-label="Kapitel" ref={ref} className="relative">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="listbox"
          className="flex w-full items-center gap-2 rounded-full border border-line bg-surface/90 px-3.5 py-1.5 text-left text-sm text-fg-soft shadow-sm backdrop-blur transition hover:text-fg"
        >
          <BookMarked className="h-4 w-4 shrink-0 text-accent" strokeWidth={2} />
          <span className="min-w-0 flex-1 truncate">
            <span className="text-muted">{chapterLabelText(c.label, c.n)}</span> · <span className="font-serif text-fg">{c.title}</span>
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} strokeWidth={2} />
        </button>
        {open && (
          <ul role="listbox" aria-label="Kapitel" className="menu-pop absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-2xl border border-line bg-surface p-1.5 shadow-lg">
            {chapters.map((ch, i) => (
              <li key={ch.anchor}>
                <a
                  href={`#${ch.anchor}`}
                  onClick={() => setOpen(false)}
                  aria-current={i === current ? "true" : undefined}
                  className={`flex items-baseline gap-2 rounded-xl px-2.5 py-1.5 text-sm transition hover:bg-surface-2 hover:text-accent ${i === current ? "text-accent" : "text-fg-soft"}`}
                >
                  <span className="max-w-24 shrink-0 truncate text-xs text-muted">{chapterLabelText(ch.label, ch.n)}</span>
                  <span className="min-w-0 flex-1 truncate">{ch.title}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </nav>
    </div>
  );
}
