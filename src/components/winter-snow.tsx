"use client";

import { useEffect, useRef } from "react";
import { SNOW_EVENT, snowAmount, snowFlakeCount, snowPileWanted, snowWanted } from "@/lib/palettes";
import { blowAway, wipePoints } from "@/lib/snow-pile";

type Flake = { x: number; y: number; r: number; vy: number; drift: number; phase: number };
type Sparkle = { x: number; life: number };
// Aufgewirbelter Schnee: fliegt kurz hoch und verblasst
type Puff = { x: number; y: number; vx: number; vy: number; r: number; life: number };

// Schneefall über der ganzen Seite samt dünner Schneedecke am unteren Rand, die mit jeder gelandeten Flocke wächst: eine durchsichtige Fläche, die Klicks durchlässt.
// Die Decke lässt sich mit Maus oder Finger wegwehen (darüberstreichen) oder aufwirbeln (klicken, antippen).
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
    // Frisch freigewehte Spalten: bis zu diesem Zeitpunkt rutscht nichts von den Seiten nach
    let rest = new Float64Array(0);
    let puffs: Puff[] = [];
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
      const sameWidth = width === window.innerWidth;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Nur die Höhe geändert (Browserleiste am Handy): Flocken und Schneedecke behalten
      if (sameWidth) return;
      flakes = Array.from({ length: snowFlakeCount(width * height, snowAmount()) }, () => make(false));
      maxPile = width < 520 ? 9 : 13;
      pile = new Float32Array(Math.ceil(width / COL) + 2).fill(BASE);
      rest = new Float64Array(pile.length);
    };

    const pileAt = (x: number) => pile[Math.min(pile.length - 1, Math.max(0, Math.round(x / COL)))] ?? BASE;

    // Schnee um x wegnehmen und als kleine Wolke hochwirbeln. dir: Richtung der Bewegung (0 beim Antippen)
    const blow = (x: number, radius: number, dir: number) => {
      for (const b of blowAway(pile, x, COL, radius)) {
        const n = Math.min(4, Math.ceil(b.amount / 3));
        for (let k = 0; k < n && puffs.length < 240; k++) {
          puffs.push({
            x: b.x + (Math.random() - 0.5) * COL,
            y: height - Math.random() * b.amount,
            vx: dir * (40 + Math.random() * 90) + (Math.random() - 0.5) * (dir ? 40 : 130),
            vy: -(50 + Math.random() * (dir ? 90 : 170)),
            r: 1 + Math.random() * 2,
            life: 0.7 + Math.random() * 0.6,
          });
        }
      }
      const until = performance.now() + 6000;
      for (let i = Math.max(0, Math.floor((x - radius) / COL)); i <= Math.min(rest.length - 1, Math.ceil((x + radius) / COL)); i++) rest[i] = until;
    };

    // Reicht der Zeiger bis an die Schneedecke? (nur solange es schneit und die Decke an ist)
    const nearPile = (y: number, reach: number) => raf !== 0 && pileOn && y >= height - maxPile - reach;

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
      // Aufgewirbelter Schnee
      puffs = puffs.filter((p) => (p.life -= dt) > 0 && p.y < height + 4);
      for (const p of puffs) {
        p.vy += 240 * dt;
        p.vx *= 1 - Math.min(1, dt * 1.6);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        ctx.globalAlpha = Math.min(1, p.life * 1.8);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        if (!dark) ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // Die Decke glättet sich von selbst: Spitzen sinken seitlich ab
      const prev = Float32Array.from(pile);
      for (let i = 1; i < pile.length - 1; i++) if (rest[i] <= t) pile[i] += ((prev[i - 1] + prev[i + 1]) / 2 - prev[i]) * Math.min(1, dt * 2.5);
      // Schneedecke zeichnen
      ctx.beginPath();
      ctx.moveTo(0, height);
      // Freigewehte Stellen verschwinden ganz unter dem Bildrand, samt Umrisslinie
      for (let i = 0; i < pile.length; i++) ctx.lineTo(i * COL, pile[i] < 0.3 ? height + 1 : height - Math.max(0, pile[i] + 0.9 * Math.sin(i * 0.37) * Math.min(1, pile[i] / 2)));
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
        if (pileAt(sp.x) < 1) continue;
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
        puffs = [];
      }
      pileOn = wantPile;
      adjustCount();
      if (snowWanted() && !reduced.matches) start();
      else stop();
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? stop() : sync());

    // Maus und Stift: darüberfahren weht weg, klicken wirbelt auf. Finger siehe unten.
    let mouseX: number | null = null;
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (!nearPile(e.clientY, 20)) {
        mouseX = null;
        return;
      }
      const from = mouseX ?? e.clientX;
      const dir = Math.sign(e.clientX - from);
      if (dir) for (const x of wipePoints(from, e.clientX, 12)) blow(x, 24, dir);
      mouseX = e.clientX;
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== "touch" && nearPile(e.clientY, 20)) blow(e.clientX, 46, 0);
    };

    // Finger: eigene Touch-Ereignisse, weil Zeiger-Ereignisse beim Scrollen abbrechen. Nichts wird blockiert.
    let touch: { x: number; startX: number; startY: number; moved: boolean } | null = null;
    const onTouchStart = (e: TouchEvent) => {
      const p = e.touches[0];
      touch = e.touches.length === 1 && p ? { x: p.clientX, startX: p.clientX, startY: p.clientY, moved: false } : null;
    };
    const onTouchMove = (e: TouchEvent) => {
      const p = e.touches[0];
      if (!touch || !p) return;
      if (Math.hypot(p.clientX - touch.startX, p.clientY - touch.startY) > 8) touch.moved = true;
      const dir = Math.sign(p.clientX - touch.x);
      if (dir && nearPile(p.clientY, 36)) for (const x of wipePoints(touch.x, p.clientX, 12)) blow(x, 30, dir);
      touch.x = p.clientX;
    };
    const onTouchEnd = () => {
      if (touch && !touch.moved && nearPile(touch.startY, 36)) blow(touch.startX, 46, 0);
      touch = null;
    };

    resize();
    sync();
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("resize", resize);
    window.addEventListener(SNOW_EVENT, sync);
    document.addEventListener("visibilitychange", onVisibility);
    reduced.addEventListener("change", sync);
    return () => {
      stop();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("resize", resize);
      window.removeEventListener(SNOW_EVENT, sync);
      document.removeEventListener("visibilitychange", onVisibility);
      reduced.removeEventListener("change", sync);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none fixed left-0 top-0 z-[45]" />;
}
