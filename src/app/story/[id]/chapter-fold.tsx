"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { HIGHLIGHT_EVENT } from "@/lib/scene-quote";
import { EXPAND_EARLIER_EVENT } from "@/lib/scene-nav";
import { captureScrollAnchor, captureScrollElement } from "@/lib/keep-scroll";

// Die Beiträge eines Kapitels lassen sich einklappen: eine ruhige Zeile unter der Kapitelüberschrift („12 Beiträge“, dazu die Stränge in diesem Kapitel).
// Gemerkt wird je Szene und Kapitel auf diesem Gerät. Links auf einen Beitrag, Zitate im Szenen-Chat und „Zum Anfang“ klappen von selbst auf.
const storeKey = (storyPostId: string) => `kapitel-offen-${storyPostId}`;

function readStore(storyPostId: string): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(storeKey(storyPostId)) || "{}");
  } catch {
    return {};
  }
}

export function ChapterFold({
  storyPostId,
  id,
  count,
  defaultOpen,
  strands,
  children,
}: {
  storyPostId: string;
  id: string;
  count: number;
  defaultOpen: boolean;
  // Chips der Stränge in diesem Kapitel (Farbpunkt, Name, Zahl), anklickbar
  strands?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const ref = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const saved = readStore(storyPostId)[id];
    if (typeof saved === "boolean" && saved !== defaultOpen) {
      const t = window.setTimeout(() => setOpen(saved), 0);
      return () => window.clearTimeout(t);
    }
  }, [storyPostId, id, defaultOpen]);

  function remember(next: boolean) {
    try {
      localStorage.setItem(storeKey(storyPostId), JSON.stringify({ ...readStore(storyPostId), [id]: next }));
    } catch {}
  }

  // Beim Aufklappen durch Links bleibt die Lesestelle erhalten; gespeichert wird das nicht (nur das, was man selbst einstellt)
  useEffect(() => {
    function reveal(entryId: string) {
      if (!entryId.startsWith("beitrag-")) return;
      if (ref.current?.querySelector(`#${CSS.escape(entryId)}`)) setOpen(true);
    }
    function onClick(e: MouseEvent) {
      const a = (e.target as Element | null)?.closest?.('a[href^="#beitrag-"]');
      if (a) reveal(a.getAttribute("href")!.slice(1));
    }
    if (location.hash) reveal(location.hash.slice(1));
    function onHighlight(e: Event) {
      const first = (e as CustomEvent<string[]>).detail?.[0];
      if (first) reveal(`beitrag-${first}`);
    }
    function onExpand() {
      if (ref.current?.parentElement?.offsetParent) setOpen(true);
    }
    document.addEventListener("click", onClick);
    window.addEventListener(HIGHLIGHT_EVENT, onHighlight);
    window.addEventListener(EXPAND_EARLIER_EVENT, onExpand);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener(HIGHLIGHT_EVENT, onHighlight);
      window.removeEventListener(EXPAND_EARLIER_EVENT, onExpand);
    };
  }, []);

  // Die Lesestelle bleibt beim Ein- und Ausklappen, wo sie ist
  const restoreRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    restoreRef.current?.();
    restoreRef.current = null;
  }, [open]);

  function flip() {
    const next = !open;
    if (next) {
      restoreRef.current = captureScrollAnchor(
        Array.from(document.querySelectorAll<HTMLElement>("#beitragsliste [id^='beitrag-'], #beitragsliste [id^='kapitel-']"))
          .filter((el) => !ref.current?.contains(el))
          .map((el) => el.id),
      );
    } else if (toggleRef.current) restoreRef.current = captureScrollElement(toggleRef.current);
    setOpen(next);
    remember(next);
  }

  const label = `${count} ${count === 1 ? "Beitrag" : "Beiträge"}`;
  return (
    <>
      <div className="-mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-xs">
        <button
          ref={toggleRef}
          type="button"
          onClick={flip}
          aria-expanded={open}
          className="flex items-center gap-1 rounded-full px-2.5 py-1 text-muted transition hover:bg-surface-2 hover:text-fg"
        >
          {open ? <ChevronDown className="h-3.5 w-3.5" strokeWidth={2.5} /> : <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.5} />}
          {open ? label : `${label} einblenden`}
        </button>
        {strands}
      </div>
      <div ref={ref} hidden={!open} className="flex flex-col gap-4">
        {children}
      </div>
    </>
  );
}
