"use client";

import { useEffect, useRef } from "react";
import { SNOW_EVENT, snowWanted } from "@/lib/palettes";

type Flake = { x: number; y: number; r: number; vy: number; drift: number; phase: number; star: boolean; spin: number };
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

    // Etwa jede fünfte größere Flocke ist ein kleiner Schneestern, der sich langsam dreht
    const make = (fromTop: boolean): Flake => {
      const r = 1 + Math.random() * 2.6;
      return {
        x: Math.random() * width,
        y: fromTop ? -10 : Math.random() * height,
        r,
        vy: 22 + Math.random() * 38,
        drift: 8 + Math.random() * 16,
        phase: Math.random() * Math.PI * 2,
        star: r > 2.3 && Math.random() < 0.55,
        spin: (Math.random() - 0.5) * 1.6,
      };
    };
    // Glitzer auf der Schneedecke: kleine Sterne, die kurz aufblitzen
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
      const count = Math.min(110, Math.max(30, Math.round((width * height) / 14000)));
      flakes = Array.from({ length: count }, () => make(false));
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
        if (f.y + f.r >= height - pileAt(x)) {
          land(x, f.r);
          flakes[i] = make(true);
          continue;
        }
        if (f.star) {
          const arm = f.r * 2.1;
          const rot = f.phase * f.spin;
          const path = new Path2D();
          for (let k = 0; k < 3; k++) {
            const a = rot + (k * Math.PI) / 3;
            path.moveTo(x - Math.cos(a) * arm, f.y - Math.sin(a) * arm);
            path.lineTo(x + Math.cos(a) * arm, f.y + Math.sin(a) * arm);
          }
          if (!dark) {
            ctx.strokeStyle = "rgba(110,150,195,0.6)";
            ctx.lineWidth = 2.6;
            ctx.stroke(path);
          }
          ctx.strokeStyle = "rgba(255,255,255,0.98)";
          ctx.lineWidth = 1.2;
          ctx.stroke(path);
          ctx.lineWidth = 0.8;
        } else {
          ctx.beginPath();
          ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
          if (!dark) ctx.stroke();
        }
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
      // Glitzern: alle paar Zehntelsekunden blitzt irgendwo auf der Decke ein Sternchen auf
      if (t > nextSparkle && sparkles.length < 8) {
        sparkles.push({ x: Math.random() * width, life: 1 });
        nextSparkle = t + 250 + Math.random() * 450;
      }
      sparkles = sparkles.filter((sp) => (sp.life -= dt * 1.1) > 0);
      for (const sp of sparkles) {
        const y = height - pileAt(sp.x) - 1;
        const size = 2.5 + 3 * Math.sin(sp.life * Math.PI);
        ctx.globalAlpha = Math.min(1, sp.life * 1.6);
        ctx.fillStyle = dark ? "#cfe6ff" : "#ffffff";
        ctx.strokeStyle = "rgba(110,150,195,0.7)";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(sp.x, y - size);
        ctx.quadraticCurveTo(sp.x, y, sp.x + size, y);
        ctx.quadraticCurveTo(sp.x, y, sp.x, y + size);
        ctx.quadraticCurveTo(sp.x, y, sp.x - size, y);
        ctx.quadraticCurveTo(sp.x, y, sp.x, y - size);
        ctx.fill();
        if (!dark) ctx.stroke();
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
    const sync = () => {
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
