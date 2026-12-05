import { skyColor } from "@/lib/world-clock";

// Schlichte Wanduhr in Schwarz-Weiß. Beim schnellen Tempo ohne Sekundenzeiger (er würde nur springen).
export function WallClock({ minute, seconds, label }: { minute: number; seconds: boolean; label: string }) {
  const numbers = Array.from({ length: 12 }, (_, i) => {
    const a = ((i + 1) * Math.PI) / 6;
    return { n: i + 1, x: (100 + 72 * Math.sin(a)).toFixed(1), y: (100 - 72 * Math.cos(a)).toFixed(1) };
  });
  const hand = (degrees: number) => `rotate(${degrees.toFixed(2)} 100 100)`;
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label={label} className="mx-auto block w-full max-w-72">
      <circle cx="100" cy="100" r="96" fill="#fff" stroke="#111" strokeWidth="5" />
      {/* 60 Minutenstriche, darüber die zwölf Stundenstriche (Umfang bei r=89: 559.2) */}
      <circle cx="100" cy="100" r="89" fill="none" stroke="#111" strokeWidth="3.5" strokeDasharray="0.8 8.52" strokeDashoffset="0.4" />
      <circle cx="100" cy="100" r="87" fill="none" stroke="#111" strokeWidth="7.5" strokeDasharray="2.2 43.35" strokeDashoffset="1.1" />
      <g fill="#111" fontSize="17" fontWeight="500" textAnchor="middle" dominantBaseline="central">
        {numbers.map((p) => (
          <text key={p.n} x={p.x} y={p.y}>
            {p.n}
          </text>
        ))}
      </g>
      <line x1="100" y1="100" x2="100" y2="56" stroke="#111" strokeWidth="6" strokeLinecap="round" transform={hand((minute % 720) / 2)} />
      <line x1="100" y1="100" x2="100" y2="30" stroke="#111" strokeWidth="3.5" strokeLinecap="round" transform={hand((minute % 60) * 6)} />
      {seconds && <line x1="100" y1="114" x2="100" y2="24" stroke="#111" strokeWidth="1" transform={hand(Math.floor((minute * 60) % 60) * 6)} />}
      <circle cx="100" cy="100" r="4.5" fill="#111" />
    </svg>
  );
}

// Himmelsscheibe: Sonne (6 bis 18 Uhr oben) und Mond wandern, der Himmel färbt sich
export function SkyDisc({ minute, label }: { minute: number; label: string }) {
  const a = ((minute - 720) / 1440) * 2 * Math.PI;
  const x = 100 + 70 * Math.sin(a);
  const y = 100 - 70 * Math.cos(a);
  const h = minute / 60;
  const stars = h < 5 || h >= 20 ? 1 : h < 7 ? (7 - h) / 2 : h >= 18 ? (h - 18) / 2 : 0;
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label={label} className="mx-auto block w-full max-w-72">
      <circle cx="100" cy="100" r="97" fill={skyColor(minute)} />
      <g fill="#fff" opacity={stars}>
        {[[57, 39, 1.1], [134, 30, 0.8], [157, 65, 1.2], [36, 80, 0.7], [83, 24, 0.7], [114, 54, 0.9], [169, 94, 0.7], [29, 106, 1], [70, 59, 0.6]].map(([cx, cy, r]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />
        ))}
      </g>
      <circle cx={x} cy={y} r="12" fill="#ffd773" />
      <circle cx={200 - x} cy={200 - y} r="10" fill="#eef3ff" />
      <path d="M3 100 A97 97 0 0 0 197 100 Z" fill="#06101d" opacity="0.84" />
      <path d="M3 100 H39 V91 L48 83 L57 91 V100 H74 V80 L78 70 L82 80 V100 H122 V94 L133 88 L143 94 V100 H197" fill="#06101d" />
      <circle cx="100" cy="100" r="97" fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="3" />
    </svg>
  );
}
