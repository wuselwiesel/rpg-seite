"use client";

import { useState } from "react";
import { chapterLabelText } from "@/lib/chapters";
import { useCurrentChapter, type StripChapter } from "./chapter-strip";

const ROMAN: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
function roman(n: number): string {
  let out = "";
  for (const [v, r] of ROMAN) {
    while (n >= v) {
      out += r;
      n -= v;
    }
  }
  return out;
}

// Buchrand am Computer: das Kapitel, in dem man gerade liest, groß wie in einem Buch; antippen zeigt alle Kapitel
export function SceneMargin({ chapters, sceneTitle }: { chapters: StripChapter[]; sceneTitle: string }) {
  const current = useCurrentChapter(chapters, () => 120);
  const [open, setOpen] = useState(false);
  const c = chapters[Math.min(current, chapters.length - 1)];

  if (!c) {
    return (
      <div className="text-right">
        <p className="font-serif text-xl leading-snug text-fg-soft">{sceneTitle}</p>
      </div>
    );
  }
  return (
    <nav aria-label="Kapitel" className="text-right">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="group block w-full text-right">
        <span className="block font-serif text-5xl leading-none text-fg-soft transition group-hover:text-fg">{c.label ?? roman(c.n)}</span>
        <span className="mt-2 block font-serif text-lg leading-snug text-fg-soft transition group-hover:text-fg">{c.title}</span>
        <span className="mt-1 block text-xs text-muted">
          {c.label ? chapterLabelText(null, c.n) : "Kapitel"} {c.label ? "" : `${current + 1} von ${chapters.length}`}
        </span>
      </button>
      {open && (
        <ol className="mt-3 flex flex-col gap-0.5 animate-[pop-in_0.14s_ease-out]">
          {chapters.map((ch, i) => (
            <li key={ch.anchor}>
              <a
                href={`#${ch.anchor}`}
                onClick={() => setOpen(false)}
                aria-current={i === current ? "true" : undefined}
                className={`block truncate rounded-md px-2 py-1 font-serif text-sm transition hover:bg-surface-2 hover:text-fg ${i === current ? "text-fg" : "text-muted"}`}
              >
                {ch.title} <span className="font-sans text-xs text-muted">{ch.label ?? roman(ch.n)}</span>
              </a>
            </li>
          ))}
        </ol>
      )}
    </nav>
  );
}
