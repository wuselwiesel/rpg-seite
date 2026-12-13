"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { BookOpen, CircleHelp, Globe2, IdCard, MessageCircle, NotebookPen, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { isScenePath } from "@/lib/immersive-routes";
import { useNotebook } from "./notebook-host";
import { useUnread } from "./unread-provider";

const KEY = "wortwinkel:leiste-offen";
const EVENT = "wortwinkel:leiste";

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
function read() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

const item = "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-fg-soft transition hover:bg-surface-2 hover:text-fg";

// Auf Szenenseiten steht am Computer statt der Seitenleiste eine schmale Zeichenleiste; aufklappen lässt sie sich jederzeit.
export function SidebarShell({ chaboHref, children }: { chaboHref: string; children: React.ReactNode }) {
  const scene = isScenePath(usePathname());
  const expanded = useSyncExternalStore(subscribe, read, () => false);
  const notebook = useNotebook();
  const { allTotal } = useUnread();
  const rail = scene && !expanded;
  const label = expanded ? "Seitenleiste einklappen" : "Seitenleiste aufklappen";
  const Toggle = expanded ? PanelLeftClose : PanelLeftOpen;

  function toggle() {
    try {
      localStorage.setItem(KEY, expanded ? "" : "1");
    } catch {
      /* egal */
    }
    window.dispatchEvent(new Event(EVENT));
  }

  return (
    <>
      {/* Aufgeklappt bleibt unten Platz für den Knopf */}
      <div className={rail ? "contents [&>aside]:lg:hidden" : scene ? "contents [&>aside]:lg:pb-16" : "contents"}>{children}</div>
      {rail && (
        <nav aria-label="Navigation" className="chrome sticky top-0 z-40 hidden h-dvh w-16 shrink-0 flex-col items-center gap-1.5 border-r border-line pb-16 pt-4 lg:flex">
          <Link href="/search" aria-label="Suche" data-tip="Suche" className={item}>
            <Search className="h-5 w-5" strokeWidth={2} />
          </Link>
          <span className="my-1 h-px w-6 bg-line" aria-hidden />
          <Link href="/story" aria-label="Szenen" data-tip="Szenen" className={`${item} bg-accent-strong !text-on-accent-strong`}>
            <BookOpen className="h-5 w-5" strokeWidth={2} />
          </Link>
          <Link href="/welt" aria-label="Welt" data-tip="Welt" className={item}>
            <Globe2 className="h-5 w-5" strokeWidth={2} />
          </Link>
          <Link href="/chats" aria-label={allTotal > 0 ? `Chats, ${allTotal} ungelesen` : "Chats"} data-tip="Chats" className={`relative ${item}`}>
            <MessageCircle className="h-5 w-5" strokeWidth={2} />
            {allTotal > 0 && <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-accent-strong" aria-hidden />}
          </Link>
          <Link href={chaboHref} aria-label="ChaBo" data-tip="ChaBo" className={item}>
            <IdCard className="h-5 w-5" strokeWidth={2} />
          </Link>
          <button type="button" onClick={() => notebook.open()} aria-label="Notizen" data-tip="Notizen" className={item}>
            <NotebookPen className="h-5 w-5" strokeWidth={2} />
          </button>
          <Link href="/hilfe" aria-label="Hilfe" data-tip="Hilfe" className={`${item} mt-auto`}>
            <CircleHelp className="h-5 w-5" strokeWidth={2} />
          </Link>
        </nav>
      )}
      {/* Ein Knopf, immer an derselben Stelle unten links */}
      {scene && (
        <button type="button" onClick={toggle} aria-label={label} data-tip={label} className={`fixed bottom-3 left-3 z-50 hidden lg:flex ${item}`}>
          <Toggle className="h-5 w-5" strokeWidth={2} />
        </button>
      )}
    </>
  );
}
