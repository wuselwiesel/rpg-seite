"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { SNOW_EVENT, snowWanted } from "@/lib/palettes";

// Schmale Lichterkette am oberen Rand. Ein Klick auf eine Glühbirne lässt eine Lichtwelle von dort über die Kette laufen und wechselt die Farben.
// Nur die Glühbirnen fangen Klicks ab, alles andere geht durch. Läuft mit dem Schalter „Schnee und Lichterkette“ (Winterzeit von selbst).
const COLORS = ["#ff4d63", "#4aa8ff", "#5bc2ff", "#3fd08a", "#ff7d8e", "#7b8cff", "#5ee0d4", "#ffd34d"];

export function WinterLights() {
  const [width, setWidth] = useState(0);
  const [on, setOn] = useState(false);
  const [shift, setShift] = useState(0);
  const [wave, setWave] = useState<{ from: number; id: number } | null>(null);
  // Am Handy hängt die Kette fest an der Seite zwischen oberer Leiste und Story-Reihe und läuft beim Scrollen mit dem Inhalt weg (unter der Leiste durch);
  // am Computer sitzt sie fest ganz oben am Fensterrand
  const [place, setPlace] = useState<{ top: number; inline: boolean }>({ top: 0, inline: false });
  const pathname = usePathname();

  useEffect(() => {
    const measure = () => {
      const header = [...document.querySelectorAll<HTMLElement>(".chrome.sticky")].find((el) => el.offsetParent !== null);
      if (!header) return setPlace({ top: 0, inline: false });
      // Unterkante der Leiste an ihrem Platz im Dokument (nicht dort, wo sie beim Scrollen klebt)
      const natural = (header.parentElement?.getBoundingClientRect().top ?? 0) + window.scrollY;
      setPlace({ top: Math.round(natural + header.offsetHeight), inline: true });
    };
    measure();
    const later = window.setTimeout(measure, 250);
    const header = [...document.querySelectorAll<HTMLElement>(".chrome.sticky")].find((el) => el.offsetParent !== null);
    const observer = header ? new ResizeObserver(measure) : null;
    if (header) observer?.observe(header);
    window.addEventListener("resize", measure);
    return () => {
      window.clearTimeout(later);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [pathname, width]);

  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    const sync = () => setOn(snowWanted());
    update();
    sync();
    window.addEventListener("resize", update);
    window.addEventListener(SNOW_EVENT, sync);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener(SNOW_EVENT, sync);
    };
  }, []);

  // Kopfzeilen rücken mit Lichterkette ein Stück nach unten (siehe globals.css, Klasse has-lights)
  useEffect(() => {
    document.documentElement.classList.toggle("has-lights", on && width > 0);
    return () => document.documentElement.classList.remove("has-lights");
  }, [on, width]);

  if (!on || !width) return null;
  const step = width < 520 ? 34 : 44;
  const count = Math.ceil(width / step) + 1;
  const sag = 6;
  // Durchhängende Kette: von Birne zu Birne ein Bogen
  let wire = `M${-step / 2} 2`;
  for (let i = 0; i < count; i++) wire += ` Q${i * step} ${2 + sag * 2} ${i * step + step / 2} 2`;

  return (
    <svg aria-hidden className={`winter-lights left-0 overflow-visible ${place.inline ? "absolute z-[29]" : "fixed z-[47]"}`} style={{ pointerEvents: "none", top: place.top }} width={width} height={26}>
      <path d={wire} className="wire" fill="none" strokeWidth={1.3} />
      {Array.from({ length: count }, (_, i) => {
        const x = i * step;
        const y = 2 + sag + 3;
        const color = COLORS[(i + shift) % COLORS.length];
        return (
          <g
            key={`${i}-${wave?.id ?? 0}`}
            className={`bulb${wave ? " flash" : ""}`}
            style={{ pointerEvents: "auto", color, animationDelay: wave ? `${Math.abs(i - wave.from) * 55}ms` : undefined }}
            onClick={() => {
              setShift((s) => s + 1);
              setWave((w) => ({ from: i, id: (w?.id ?? 0) + 1 }));
            }}
          >
            <circle className="glow" cx={x} cy={y + 3} r={13} fill={color} opacity={0.32} />
            <rect className="cap" x={x - 2} y={y - 5} width={4} height={4} rx={0.8} />
            <ellipse className="glass" cx={x} cy={y + 2} rx={3.8} ry={5.2} fill={color} />
            <ellipse cx={x - 1.1} cy={y} rx={1} ry={1.8} fill="#fff" opacity={0.75} />
            <circle cx={x} cy={y + 2} r={7} fill="transparent" />
          </g>
        );
      })}
    </svg>
  );
}
