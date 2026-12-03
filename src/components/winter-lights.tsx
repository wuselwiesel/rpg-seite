"use client";

import { useEffect, useState } from "react";
import { SNOW_EVENT, snowWanted } from "@/lib/palettes";

// Schmale Lichterkette am oberen Rand. Ein Klick auf eine Glühbirne lässt eine Lichtwelle von dort über die Kette laufen und wechselt die Farben.
// Nur die Glühbirnen fangen Klicks ab, alles andere geht durch. Läuft mit dem Schalter „Schnee und Lichterkette“ (Winterzeit von selbst).
const COLORS = ["#ff4d63", "#4aa8ff", "#5bc2ff", "#3fd08a", "#ff7d8e", "#7b8cff", "#5ee0d4", "#ffd34d"];

// `fixed`: am Computer fest ganz oben am Fensterrand. `inline`: am Handy ein Platz direkt unter der oberen Leiste (in MobileNav eingebaut), die Kette hängt dort an der Seite
// zwischen oberer Leiste und Story-Reihe und läuft beim Scrollen mit dem Inhalt unter der Leiste durch. Der Platz sitzt im Seitenfluss und folgt damit jeder Leistenhöhe
// (auch mit Statusleiste am iPhone), ohne Maße zu schätzen.
export function WinterLights({ variant = "fixed" }: { variant?: "fixed" | "inline" }) {
  const [width, setWidth] = useState(0);
  const [on, setOn] = useState(false);
  const [shift, setShift] = useState(0);
  const [wave, setWave] = useState<{ from: number; id: number } | null>(null);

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

  // Seitenleiste am Computer beginnt mit Lichterkette etwas tiefer (siehe globals.css, Klasse has-lights)
  useEffect(() => {
    if (variant !== "fixed") return;
    document.documentElement.classList.toggle("has-lights", on && width > 0);
    return () => document.documentElement.classList.remove("has-lights");
  }, [variant, on, width]);

  if (!on || !width) return null;
  // Die Birnen sitzen mit Abstand zu beiden Rändern, damit am Rand nichts abgeschnitten wird (auch nicht beim Aufleuchten)
  const edge = 20;
  const step = width < 520 ? 34 : 44;
  const count = Math.max(2, Math.round((width - 2 * edge) / step) + 1);
  const gap = (width - 2 * edge) / (count - 1);
  const xs = Array.from({ length: count }, (_, i) => edge + i * gap);
  const y0 = 7; // Höhe des Drahts
  const sag = 5;
  // Durchhängender Draht über die ganze Breite: von Birne zu Birne ein Bogen, an den Enden ein kurzes Stück bis zum Rand
  let wire = `M0 ${y0}`;
  const nodes = [0, ...xs, width];
  for (let i = 1; i < nodes.length; i++) wire += ` Q${(nodes[i - 1] + nodes[i]) / 2} ${y0 + sag * 2} ${nodes[i]} ${y0}`;
  const uid = `wl-${variant}`;

  const svg = (
    <svg aria-hidden className={`winter-lights left-0 top-0 overflow-visible ${variant === "inline" ? "absolute z-[29]" : "fixed z-[47] max-lg:hidden"}`} style={{ pointerEvents: "none" }} width={width} height={34}>
      <defs>
        {COLORS.map((c, i) => (
          <radialGradient key={c} id={`${uid}-${i}`}>
            <stop offset="0%" stopColor={c} stopOpacity={0.95} />
            <stop offset="45%" stopColor={c} stopOpacity={0.4} />
            <stop offset="100%" stopColor={c} stopOpacity={0} />
          </radialGradient>
        ))}
      </defs>
      <path d={wire} className="wire" fill="none" strokeWidth={1.3} />
      {xs.map((x, i) => {
        const ci = (i + shift) % COLORS.length;
        const color = COLORS[ci];
        const cy = y0 + 10;
        return (
          <g
            key={`${i}-${wave?.id ?? 0}`}
            className={`bulb${wave ? " flash" : ""}`}
            style={{ ["--g" as string]: i % 4, animationDelay: wave ? `${Math.abs(i - wave.from) * 55}ms` : undefined }}
          >
            <circle className="glow" cx={x} cy={cy} r={12} fill={`url(#${uid}-${ci})`} />
            <rect className="cap" x={x - 2} y={y0 - 1} width={4} height={4} rx={0.8} />
            <ellipse className="glass" cx={x} cy={cy} rx={3.8} ry={5.2} fill={color} />
            <ellipse cx={x - 1.1} cy={cy - 2} rx={1} ry={1.8} fill="#fff" opacity={0.75} />
            <circle
              className="hit"
              cx={x}
              cy={cy}
              r={8}
              fill="transparent"
              style={{ pointerEvents: "auto" }}
              onClick={() => {
                setShift((v) => v + 1);
                setWave((w) => ({ from: i, id: (w?.id ?? 0) + 1 }));
              }}
            />
          </g>
        );
      })}
    </svg>
  );
  return variant === "inline" ? <div className="relative h-[22px] lg:hidden">{svg}</div> : svg;
}
