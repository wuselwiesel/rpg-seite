// Mondphasen, astronomisch berechnet (Meeus, Astronomical Algorithms, Kapitel 49; auf wenige Minuten genau).
// Gilt nur für den gewöhnlichen Kalender; für erfundene Kalender gibt es keinen echten Mond.

// 0 Neumond, 1 erstes Viertel, 2 Vollmond, 3 letztes Viertel
export type MainPhase = 0 | 1 | 2 | 3;
export const MAIN_PHASE_NAMES = ["Neumond", "Halbmond", "Vollmond", "Halbmond"] as const;

const RAD = Math.PI / 180;
const sin = (a: number) => Math.sin(a * RAD);
const cos = (a: number) => Math.cos(a * RAD);
const phaseOf = (k: number) => ((((Math.round(k * 4) % 4) + 4) % 4) as MainPhase);

// Zeitpunkt (Millisekunden) der Hauptphase Nummer k (Viertelschritte ab Neumond Januar 2000)
export function phaseTime(k: number): number {
  const T = k / 1236.85;
  let jd = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - 0.00000015 * T ** 3;
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const M = 2.5534 + 29.1053567 * k - 0.0000014 * T * T;
  const P = 201.5643 + 385.81693528 * k + 0.0107582 * T * T;
  const F = 160.7108 + 390.67050284 * k - 0.0016118 * T * T;
  const q = phaseOf(k);
  if (q === 0 || q === 2) {
    const n = q === 0 ? [-0.4072, 0.17241, 0.01608, 0.01039, 0.00739, -0.00514, 0.00208] : [-0.40614, 0.17302, 0.01614, 0.01043, 0.00734, -0.00515, 0.00209];
    jd += n[0] * sin(P) + n[1] * E * sin(M) + n[2] * sin(2 * P) + n[3] * sin(2 * F) + n[4] * E * sin(P - M) + n[5] * E * sin(P + M) + n[6] * E * E * sin(2 * M) - 0.00111 * sin(P - 2 * F);
  } else {
    jd += -0.62801 * sin(P) + 0.17172 * E * sin(M) - 0.01183 * E * sin(P + M) + 0.00862 * sin(2 * P) + 0.00804 * sin(2 * F) + 0.00454 * E * sin(P - M) + 0.00204 * E * E * sin(2 * M) - 0.0018 * sin(P - 2 * F);
    const W = 0.00306 - 0.00038 * E * cos(M) + 0.00026 * cos(P) - 0.00002 * cos(P - M) + 0.00002 * cos(P + M) + 0.00002 * cos(2 * F);
    jd += q === 1 ? W : -W;
  }
  return (jd - 2440587.5) * 86_400_000;
}

const germanDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });

// Die Hauptphasen eines Monats mit ihrem Tag (deutsche Zeit)
export function mainPhases(year: number, month: number): { day: number; phase: MainPhase }[] {
  const k0 = Math.floor((year + (month - 1) / 12 - 2000) * 12.3685) - 1;
  const out: { day: number; phase: MainPhase }[] = [];
  for (let i = 0; i < 12; i++) {
    const k = k0 + i / 4;
    const [y, m, d] = germanDay.format(new Date(phaseTime(k))).split("-").map(Number);
    if (y === year && m === month) out.push({ day: d, phase: phaseOf(k) });
  }
  return out;
}

// Mittag des Tages als Zeitpunkt (auch für Jahre unter 100)
function noon(year: number, month: number, day: number): number {
  const date = new Date(Date.UTC(2000, month - 1, day, 11));
  date.setUTCFullYear(year);
  return date.getTime();
}

// Die Hauptphasen vor und nach einem Zeitpunkt
function around(time: number): { k: number; from: number; to: number } {
  let k = Math.floor(((time - phaseTime(0)) / 86_400_000 / 29.530588861) * 4) / 4 - 0.5;
  while (phaseTime(k + 0.25) <= time) k += 0.25;
  return { k, from: phaseTime(k), to: phaseTime(k + 0.25) };
}

// Mond eines Tages: fraction 0 = Neumond, 0.5 = Vollmond; an Tagen einer Hauptphase genau deren Wert
export function moonOn(year: number, month: number, day: number): { fraction: number; main: MainPhase | null; name: string; direction: "zunehmend" | "abnehmend" | null } {
  const hit = mainPhases(year, month).find((p) => p.day === day);
  if (hit) return { fraction: hit.phase / 4, main: hit.phase, name: MAIN_PHASE_NAMES[hit.phase], direction: hit.phase === 1 ? "zunehmend" : hit.phase === 3 ? "abnehmend" : null };
  const time = noon(year, month, day);
  const { k, from, to } = around(time);
  const fraction = ((((k + (0.25 * (time - from)) / (to - from)) % 1) + 1) % 1);
  const crescent = fraction < 0.25 || fraction >= 0.75;
  return { fraction, main: null, name: crescent ? "Sichel" : "Fast voll", direction: fraction < 0.5 ? "zunehmend" : "abnehmend" };
}

// Tage bis zum nächsten Vollmond (0 = heute)
export function daysToFullMoon(year: number, month: number, day: number): number {
  const start = Date.UTC(year, month - 1, day);
  for (let i = 0; i < 3; i++) {
    const m = month + i > 12 ? month + i - 12 : month + i;
    const y = month + i > 12 ? year + 1 : year;
    for (const p of mainPhases(y, m)) {
      const diff = Math.round((Date.UTC(y, m - 1, p.day) - start) / 86_400_000);
      if (p.phase === 2 && diff >= 0) return diff;
    }
  }
  return 29;
}

// Beleuchteter Teil als SVG-Pfad um den Nullpunkt mit Radius r (Nordhalbkugel: zunehmend rechts hell)
export function moonPath(fraction: number, r: number): string {
  const p = ((fraction % 1) + 1) % 1;
  if (p < 0.01 || p > 0.99) return "";
  const k = Math.cos(p * 2 * Math.PI);
  const rx = Math.max(0.01, Math.abs(k) * r);
  const waxing = p <= 0.5;
  const inner = waxing ? (k > 0.01 ? 0 : 1) : k > 0.01 ? 1 : 0;
  return `M0 ${-r}A${r} ${r} 0 0 ${waxing ? 1 : 0} 0 ${r}A${rx.toFixed(2)} ${r} 0 0 ${inner} 0 ${-r}Z`;
}
