"use client";

// Reiter im Profil: Der angetippte Reiter ist sofort markiert und zeigt „Lädt…“, bis der Inhalt da ist.
// Am Handy rutscht die Reiterzeile nach oben, sonst läge der Inhalt unterhalb des sichtbaren Bereichs.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";

type Tab = { id: string; label: string; href: string; icon: React.ReactNode };

export function ProfileTabs({ active, tabs, children }: { active: string; tabs: Tab[]; children: React.ReactNode }) {
  const router = useRouter();
  const bar = useRef<HTMLDivElement>(null);
  const [pending, start] = useTransition();
  const [target, setTarget] = useState(active);
  const shown = pending ? target : active;
  const loading = pending && target !== active;

  return (
    <>
      <div ref={bar} className="mt-6 flex scroll-mt-16 justify-center gap-0.5 border-t border-line sm:gap-6 lg:scroll-mt-0">
        {tabs.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            replace
            scroll={false}
            aria-current={shown === t.id ? "page" : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              setTarget(t.id);
              start(() => router.replace(t.href, { scroll: false }));
              if (window.matchMedia("(max-width: 639px)").matches) bar.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            className={`-mt-px flex items-center gap-1.5 border-t px-2.5 py-3 text-[11px] font-semibold uppercase tracking-wider transition sm:px-4 sm:text-xs sm:tracking-widest ${
              shown === t.id ? "border-fg text-fg" : "border-transparent text-muted hover:text-fg-soft"
            }`}
          >
            {t.icon}
            {t.label}
          </Link>
        ))}
      </div>
      {/* Mindesthöhe: sonst reicht die Seite nicht, um die Reiter nach oben zu rücken */}
      <div className="min-h-[70vh] sm:min-h-0">
        {loading ? (
          <p role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} aria-hidden />
            Lädt…
          </p>
        ) : (
          children
        )}
      </div>
    </>
  );
}
