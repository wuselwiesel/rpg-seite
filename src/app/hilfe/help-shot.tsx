"use client";

import Image from "next/image";
import { useState } from "react";

// Eine Markierung im Bild, Angaben in Prozent der Bildgröße.
// Mit w und h wird ein Rahmen um die Stelle gezogen (Nummer an seiner oberen linken Ecke), sonst steht nur die Nummer auf x/y.
export type HelpMark = { x: number; y: number; w?: number; h?: number; text: React.ReactNode };
export type HelpShotProps = {
  src: string;
  alt: string;
  width: number;
  height: number;
  marks: HelpMark[];
  // Handy- und Hochkant-Bilder stehen schmal neben ihren Erklärungen, Computer-Bilder über die ganze Breite
  narrow?: boolean;
};

// Bildschirmfoto mit nummerierten Markierungen wie mit dem Textmarker; daneben steht zu jeder Nummer ein Satz.
// Zeigt man auf einen Satz, treten die anderen Markierungen zurück.
export function HelpShot({ src, alt, width, height, marks, narrow = false }: HelpShotProps) {
  const [active, setActive] = useState<number | null>(null);
  const dim = (i: number) => (active !== null && active !== i ? "opacity-25" : "");
  return (
    <figure className={`flex flex-col gap-4 ${narrow ? "sm:flex-row sm:items-start sm:gap-6" : ""}`}>
      <a
        href={src}
        target="_blank"
        rel="noreferrer"
        aria-label={`${alt} (groß öffnen)`}
        className={`relative block shrink-0 overflow-hidden rounded-xl border border-line bg-surface-2 ${narrow ? "mx-auto w-full max-w-[240px] sm:mx-0" : ""}`}
      >
        <Image src={src} alt={alt} width={width} height={height} className="block h-auto w-full" sizes={narrow ? "240px" : "(min-width: 1280px) 768px, 100vw"} />
        <span aria-hidden className="pointer-events-none absolute inset-0">
          {marks.map((m, i) =>
            m.w && m.h ? (
              <span key={i} className={`absolute transition-opacity duration-150 ${dim(i)}`} style={{ left: `${m.x}%`, top: `${m.y}%`, width: `${m.w}%`, height: `${m.h}%` }}>
                <span className="absolute inset-0 rounded-md border-2 border-amber-300 bg-amber-300/10 shadow-[0_0_0_2px_rgba(0,0,0,0.3)]" />
                <Badge n={i + 1} className="-left-2 -top-2" />
              </span>
            ) : (
              <span key={i} className={`absolute transition-opacity duration-150 ${dim(i)}`} style={{ left: `${m.x}%`, top: `${m.y}%` }}>
                <Badge n={i + 1} className="-translate-x-1/2 -translate-y-1/2" />
              </span>
            ),
          )}
        </span>
      </a>
      <figcaption className="min-w-0 flex-1">
        <div role="list" className="flex flex-col" onMouseLeave={() => setActive(null)}>
          {marks.map((m, i) => (
            <div
              role="listitem"
              key={i}
              tabIndex={0}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              className="flex gap-3 rounded-lg px-2 py-1.5 text-sm leading-snug text-fg-soft outline-none transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-300 text-[11px] font-semibold text-black">{i + 1}</span>
              <span>{m.text}</span>
            </div>
          ))}
        </div>
      </figcaption>
    </figure>
  );
}

function Badge({ n, className }: { n: number; className: string }) {
  return (
    <span className={`absolute flex h-5 w-5 items-center justify-center rounded-full bg-amber-300 text-[11px] font-semibold text-black shadow-[0_0_0_2px_rgba(0,0,0,0.4)] ${className}`}>
      {n}
    </span>
  );
}
