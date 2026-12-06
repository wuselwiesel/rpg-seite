"use client";

import { useRef, type ReactNode } from "react";
import { CornerUpLeft } from "lucide-react";

const TRIGGER = 56;
const MAX_PULL = 84;

// Wischen nach rechts auf eine Nachricht = Antworten (Handy, wie bei WhatsApp). Die Zeile gibt dem Finger nach,
// links erscheint ein Pfeil und ab genug Weg löst das Loslassen die Antwort aus. Senkrechtes Scrollen bleibt unberührt.
export function SwipeToReply({ onReply, disabled = false, className, children }: { onReply: () => void; disabled?: boolean; className?: string; children: ReactNode }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLSpanElement>(null);
  const swipe = useRef<{ x: number; y: number; active: boolean; passed: boolean } | null>(null);

  function reset() {
    if (rowRef.current) {
      rowRef.current.style.transition = "transform 0.2s ease-out";
      rowRef.current.style.transform = "";
    }
    if (hintRef.current) hintRef.current.style.opacity = "0";
  }

  return (
    <div
      ref={rowRef}
      className={`relative ${className ?? ""}`}
      onTouchStart={(e) => {
        if (disabled) return;
        swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, active: false, passed: false };
        if (rowRef.current) rowRef.current.style.transition = "";
      }}
      onTouchMove={(e) => {
        const s = swipe.current;
        if (!s || !rowRef.current) return;
        const dx = e.touches[0].clientX - s.x;
        const dy = e.touches[0].clientY - s.y;
        if (!s.active && (Math.abs(dy) > 14 || dx < 0)) {
          swipe.current = null;
          return;
        }
        if (dx > 10 && dx > Math.abs(dy) * 2) s.active = true;
        if (!s.active) return;
        rowRef.current.style.transform = `translateX(${Math.min(dx, MAX_PULL) * 0.8}px)`;
        if (hintRef.current) hintRef.current.style.opacity = String(Math.min(1, dx / TRIGGER));
        // Ein kurzes Zucken, sobald der Weg reicht
        if (!s.passed && dx > TRIGGER) {
          s.passed = true;
          navigator.vibrate?.(10);
        }
      }}
      onTouchEnd={(e) => {
        const s = swipe.current;
        swipe.current = null;
        if (s?.active && e.changedTouches[0].clientX - s.x > TRIGGER) onReply();
        reset();
      }}
      onTouchCancel={() => {
        swipe.current = null;
        reset();
      }}
    >
      <span ref={hintRef} aria-hidden className="pointer-events-none absolute -left-8 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-surface-3 text-fg-soft opacity-0">
        <CornerUpLeft className="h-3.5 w-3.5" strokeWidth={2} />
      </span>
      {children}
    </div>
  );
}
