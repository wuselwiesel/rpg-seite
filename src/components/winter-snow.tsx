"use client";

import { useEffect, useRef } from "react";
import { SNOW_EVENT, snowAmount, snowFlakeCount, snowPileWanted, snowWanted } from "@/lib/palettes";

type Flake = { x: number; y: number; r: number; vy: number; drift: number; phase: number };
type Sparkle = { x: number; life: number };

// Schneefall über der ganzen Seite samt dünner Schneedecke am unteren Rand, die mit jeder gelandeten Flocke wächst: eine durchsichtige Fläche, die Klicks durchlässt.
// Läuft nur, wenn gewünscht (Winterzeit oder in „Aussehen“ eingeschaltet),
// nicht bei „Bewegung reduzieren“ und nicht, solange der Tab verdeckt ist.
export function WinterSnow() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let flakes: Flake[] = [];
    let raf = 0;
    let last = 0;
    let width = 0;
    let height = 0;
    // Schneedecke: Höhe in Pixeln je schmaler Spalte; Flocken, die unten ankommen, lassen sie dort anwachsen
    const COL = 6;
    const BASE = 3;
    let maxPile = 12;
    let pile = new Float32Array(0);
    // Ohne Schneedecke (Schalter in „Aussehen“) fallen die Flocken unten einfach aus dem Bild
    let pileOn = snowPileWanted();

    const make = (fromTop: boolean): Flake => ({
      x: Math.random() * width,
      y: fromTop ? -10 : Math.random() * height,
      r: 1 + Math.random() * 2.6,
      vy: 22 + Math.random() * 38,
      drift: 8 + Math.random() * 16,
      phase: Math.random() * Math.PI * 2,
    });
    // Glitzer auf der Schneedecke: kleine runde Lichtpunkte, die kurz aufblitzen
    let sparkles: Sparkle[] = [];
    let nextSparkle = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      flakes = Array.from({ length: snowFlakeCount(width * height, snowAmount()) }, () => make(false));
      maxPile = width < 520 ? 9 : 13;
      pile = new Float32Array(Math.ceil(width / COL) + 2).fill(BASE);
    };

    const pileAt = (x: number) => pile[Math.min(pile.length - 1, Math.max(0, Math.round(x / COL)))] ?? BASE;

    const land = (x: number, r: number) => {
      const c = Math.round(x / COL);
      const add = r * r * 0.35;
      for (let k = -3; k <= 3; k++) {
        const i = c + k;
        if (i < 0 || i >= pile.length) continue;
        pile[i] = Math.min(maxPile, pile[i] + add * Math.exp(-(k * k) / 3));
      }
    };

    const frame = (t: number) => {
      const dt = Math.min((t - last) / 1000 || 0, 0.05);
      last = t;
      ctx.clearRect(0, 0, width, height);
      const dark = document.documentElement.classList.contains("dark");
      ctx.fillStyle = dark ? "rgba(255,255,255,0.88)" : "rgba(255,255,255,0.96)";
      ctx.strokeStyle = dark ? "rgba(255,255,255,0)" : "rgba(110,150,195,0.55)";
      ctx.lineWidth = 0.8;
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.vy * dt * (0.6 + f.r / 3.6);
        f.phase += dt * 0.9;
        const x = f.x + Math.sin(f.phase) * f.drift;
        if (pileOn ? f.y + f.r >= height - pileAt(x) : f.y - f.r > height) {
          if (pileOn) land(x, f.r);
          flakes[i] = make(true);
          continue;
        }
        ctx.beginPath();
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
        if (!dark) ctx.stroke();
      }
      if (!pileOn) {
        raf = requestAnimationFrame(frame);
        return;
      }
      // Die Decke glättet sich von selbst: Spitzen sinken seitlich ab
      const prev = Float32Array.from(pile);
      for (let i = 1; i < pile.length - 1; i++) pile[i] += ((prev[i - 1] + prev[i + 1]) / 2 - prev[i]) * Math.min(1, dt * 2.5);
      // Schneedecke zeichnen
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let i = 0; i < pile.length; i++) ctx.lineTo(i * COL, height - (pile[i] + 0.9 * Math.sin(i * 0.37)));
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = dark ? "rgba(236,246,255,0.96)" : "rgba(255,255,255,0.99)";
      ctx.fill();
      if (!dark) {
        ctx.strokeStyle = "rgba(110,150,195,0.6)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      // Glitzern: alle paar Zehntelsekunden blitzt irgendwo auf der Decke ein Lichtpunkt auf
      if (t > nextSparkle && sparkles.length < 8) {
        sparkles.push({ x: Math.random() * width, life: 1 });
        nextSparkle = t + 250 + Math.random() * 450;
      }
      sparkles = sparkles.filter((sp) => (sp.life -= dt * 1.1) > 0);
      for (const sp of sparkles) {
        const y = height - pileAt(sp.x) - 1;
        ctx.globalAlpha = Math.min(1, sp.life * 1.4) * 0.9;
        ctx.fillStyle = dark ? "#d8ebff" : "#ffffff";
        ctx.beginPath();
        ctx.arc(sp.x, y, 1.2 + 1.6 * Math.sin(sp.life * Math.PI), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      raf = requestAnimationFrame(frame);
    };

    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      ctx.clearRect(0, 0, width, height);
    };
    const start = () => {
      if (raf || !snowWanted() || reduced.matches || document.visibilityState === "hidden") return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    // Regler in „Aussehen“: Flocken dazugeben oder wegnehmen, ohne neu zu beginnen
    const adjustCount = () => {
      const want = snowFlakeCount(width * height, snowAmount());
      if (flakes.length > want) flakes.length = want;
      while (flakes.length < want) flakes.push(make(true));
    };
    const sync = () => {
      const wantPile = snowPileWanted();
      // Ausgeschaltet: angesammelten Schnee vergessen, damit er beim Wiedereinschalten neu wächst
      if (pileOn && !wantPile) {
        pile.fill(BASE);
        sparkles = [];
      }
      pileOn = wantPile;
      adjustCount();
      if (snowWanted() && !reduced.matches) start();
      else stop();
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? stop() : sync());

    resize();
    sync();
    window.addEventListener("resize", resize);
    window.addEventListener(SNOW_EVENT, sync);
    document.addEventListener("visibilitychange", onVisibility);
    reduced.addEventListener("change", sync);
    return () => {
      stop();
      window.removeEventListener("resize", resize);
      window.removeEventListener(SNOW_EVENT, sync);
      document.removeEventListener("visibilitychange", onVisibility);
      reduced.removeEventListener("change", sync);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none fixed left-0 top-0 z-[45]" />;
}
