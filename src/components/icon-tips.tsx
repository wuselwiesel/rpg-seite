"use client";

import { useEffect, useRef } from "react";

// Bezeichnung zu Zeichen: alles mit data-tip="…" zeigt sie beim Drüberfahren, am Handy kurz beim Antippen.
// Ein einziges Schild für die ganze Seite, fest positioniert – so schneiden scrollende Listen nichts ab.
export function IconTips() {
  const tipRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = tipRef.current;
    if (!tip) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
      clearTimeout(timer);
      tip.style.visibility = "hidden";
    };
    const show = (e: Event) => {
      const el = e.target instanceof Element ? e.target.closest("[data-tip]") : null;
      if (!el) return;
      clearTimeout(timer);
      tip.textContent = el.getAttribute("data-tip");
      const at = el.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = tip;
      tip.style.left = `${Math.max(4, Math.min(at.left + at.width / 2 - width / 2, window.innerWidth - width - 4))}px`;
      tip.style.top = `${at.top - height - 6 < 4 ? at.bottom + 6 : at.top - height - 6}px`;
      tip.style.visibility = "visible";
    };
    const focus = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target.matches(":focus-visible")) show(e);
    };
    const out = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target.closest("[data-tip]") : null;
      if (!el || el.contains(e.relatedTarget as Node | null)) return;
      // Am Handy bleibt es nach dem Antippen kurz stehen
      if (e.pointerType === "touch") timer = setTimeout(hide, 1500);
      else hide();
    };
    // Wer auf einen Knopf klickt, braucht das Schild nicht mehr
    const click = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("button, a, [role=button], [role=tab]")) hide();
    };
    document.addEventListener("pointerover", show);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    document.addEventListener("pointerout", out);
    document.addEventListener("pointercancel", hide);
    document.addEventListener("click", click);
    window.addEventListener("scroll", hide, true);
    return () => {
      hide();
      document.removeEventListener("pointerover", show);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("pointercancel", hide);
      document.removeEventListener("click", click);
      window.removeEventListener("scroll", hide, true);
    };
  }, []);
  return <div ref={tipRef} aria-hidden style={{ visibility: "hidden" }} className="pointer-events-none fixed left-0 top-0 z-[100] w-max max-w-[min(20rem,calc(100vw-8px))] whitespace-pre-line rounded-md border border-line bg-surface px-2 py-0.5 text-xs text-fg shadow-md" />;
}
