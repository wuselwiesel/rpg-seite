import { moonPath } from "@/lib/moon";
import { weatherPath } from "@/lib/weather";

// Kleine Zeichnungen für Uhr, Mond und Wetter: Uhr und Wetter folgen der Schriftfarbe, der Mond mischt sich aus der Palette

export function MiniClock({ minute, className }: { minute: number; className?: string }) {
  const point = (turn: number, radius: number) => ({ x: (100 + radius * Math.sin(turn * 2 * Math.PI)).toFixed(1), y: (100 - radius * Math.cos(turn * 2 * Math.PI)).toFixed(1) });
  const hour = point((minute % 720) / 720, 46);
  const min = point((minute % 60) / 60, 64);
  return (
    <svg viewBox="0 0 200 200" aria-hidden className={className}>
      <g fill="currentColor" fontSize="36" fontWeight="700" textAnchor="middle">
        <text x="100" y="36">12</text>
        <text x="176" y="112">3</text>
        <text x="100" y="188">6</text>
        <text x="24" y="112">9</text>
      </g>
      <g fill="currentColor">
        {[1, 2, 4, 5, 7, 8, 10, 11].map((i) => {
          const p = point(i / 12, 80);
          return <circle key={i} cx={p.x} cy={p.y} r="3.5" />;
        })}
      </g>
      <g stroke="currentColor" strokeLinecap="round">
        <line x1="100" y1="100" x2={hour.x} y2={hour.y} strokeWidth="10" />
        <line x1="100" y1="100" x2={min.x} y2={min.y} strokeWidth="6" />
      </g>
      <circle cx="100" cy="100" r="10" fill="currentColor" />
    </svg>
  );
}

// fraction: 0 Neumond, 0.5 Vollmond
export function MoonDisc({ fraction, size, className }: { fraction: number; size: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="-22 -22 44 44" aria-hidden className={className}>
      <circle r="21" className="fill-[color-mix(in_srgb,var(--accent)_45%,#1d1a24)]" />
      <path d={moonPath(fraction, 19)} className="fill-[color-mix(in_srgb,var(--chip)_30%,#fff)]" />
    </svg>
  );
}

export function WeatherIcon({ id, minute, size }: { id: string | null; minute: number; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {id ? <path d={weatherPath(id, minute)} /> : <circle cx="32" cy="32" r="22" strokeDasharray="5 8" />}
    </svg>
  );
}
