"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { CombatStat, NumberBadge } from "@/components/combat-stat";
import { STAT_ICONS } from "@/components/stat-icons";

export type PickerItem = {
  // Name, wie er an den Server geht („Mut“, „Zauber: Grenzzauber“)
  name: string;
  // Angezeigter Name
  label: string;
  value: number;
  kind: "Attribut" | "Talent" | "Kampf" | "Zauber";
  // Zusatz, zum Beispiel „Stufe 3 · 3 Kraft“
  sub?: string;
};

const TABS: { kind: PickerItem["kind"]; label: string }[] = [
  { kind: "Attribut", label: "Attribute" },
  { kind: "Talent", label: "Talente" },
  { kind: "Kampf", label: "Kampf" },
  { kind: "Zauber", label: "Zauber" },
];

// Zuletzt gewürfelte Werte, pro Gerät gemerkt (Namen; was es im Bogen nicht gibt, wird nicht angeboten)
const EVENT = "wortwinkel:wuerfel-zuletzt";
const KEY = "wortwinkel:wuerfel-zuletzt";
const MAX_RECENT = 4;

function readRecent(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

function useRecent() {
  const raw = useSyncExternalStore(
    (cb) => {
      window.addEventListener(EVENT, cb);
      window.addEventListener("storage", cb);
      return () => {
        window.removeEventListener(EVENT, cb);
        window.removeEventListener("storage", cb);
      };
    },
    readRecent,
    () => "",
  );
  const names = useMemo<string[]>(() => {
    try {
      const v = raw ? JSON.parse(raw) : [];
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  }, [raw]);
  const remember = useCallback((name: string) => {
    try {
      const next = [name, ...names.filter((n) => n !== name)].slice(0, MAX_RECENT + 4);
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* egal */
    }
    window.dispatchEvent(new Event(EVENT));
  }, [names]);
  return { names, remember };
}

const tile =
  "flex min-h-10 min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-fg transition hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none";

// Kampftalente tragen den Angriffswert, alle anderen nur die Zahl
function ValueBadge({ item }: { item: PickerItem }) {
  return item.kind === "Kampf" ? <CombatStat kind="angriff" value={item.value} /> : <NumberBadge className="text-sm">{item.value}</NumberBadge>;
}

// Werte aus dem Charakterbogen zum Würfeln: zuletzt genutzte mit einem Tipp, sonst Suche und Reiter statt einer langen Liste.
export function StatPicker({ items, selected, onPick, onClear }: { items: PickerItem[]; selected: string; onPick: (item: PickerItem) => void; onClear: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<PickerItem["kind"]>("Attribut");
  const { names, remember } = useRecent();

  const chosen = items.find((i) => i.name === selected) ?? null;
  const kinds = TABS.filter((t) => items.some((i) => i.kind === t.kind));
  const activeTab = kinds.some((t) => t.kind === tab) ? tab : (kinds[0]?.kind ?? "Attribut");
  const q = query.trim().toLowerCase();
  const shown = q ? items.filter((i) => i.label.toLowerCase().includes(q)) : items.filter((i) => i.kind === activeTab);
  const recent = names.map((n) => items.find((i) => i.name === n)).filter((i): i is PickerItem => Boolean(i) && i!.name !== selected).slice(0, MAX_RECENT);

  function pick(item: PickerItem) {
    remember(item.name);
    onPick(item);
    setOpen(false);
    setQuery("");
  }

  // Beim Öffnen mit gewähltem Wert gleich den passenden Reiter zeigen
  function toggle() {
    if (!open && chosen) setTab(chosen.kind);
    setQuery("");
    setOpen(!open);
  }

  if (items.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5 text-sm text-fg-soft">
      <span>Wert aus dem Charakterbogen (optional)</span>

      {chosen ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-accent/50 bg-accent/10 py-1 pl-3 pr-1">
          {/* Die ganze Leiste öffnet die Liste wieder; nur das X wählt ab */}
          <button type="button" onClick={toggle} aria-expanded={open} className="flex min-h-8 min-w-0 flex-1 items-center justify-between gap-2 text-left">
            <span className="min-w-0 truncate text-fg">
              {chosen.label}
              {chosen.sub && <span className="ml-2 text-xs text-muted">{chosen.sub}</span>}
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <ValueBadge item={chosen} />
              <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} strokeWidth={2} aria-hidden />
            </span>
          </button>
          <span className="flex items-center">
            <button type="button" onClick={() => { setOpen(false); onClear(); }} aria-label={`${chosen.label} entfernen`} className="flex h-8 w-8 items-center justify-center rounded-md text-muted transition hover:bg-surface hover:text-fg">
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </span>
        </div>
      ) : (
        <>
          {recent.length > 0 && !open && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Zuletzt gewürfelt">
              {recent.map((i) => (
                <button key={i.name} type="button" onClick={() => pick(i)} className="flex items-center gap-1.5 rounded-full border border-line bg-app py-1 pl-3 pr-2.5 text-sm text-fg transition hover:border-accent">
                  {i.label}
                  <ValueBadge item={i} />
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={toggle}
            aria-expanded={open}
            className="flex min-h-10 items-center justify-between gap-2 rounded-md border border-line bg-app px-3 py-2 text-left text-fg outline-none transition hover:border-accent focus-visible:border-accent"
          >
            <span className="text-fg-soft">{open ? "Schließen" : `${kinds.map((t) => t.kind).join(", ").replace(/, ([^,]*)$/, " oder $1")} wählen …`}</span>
            <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} strokeWidth={2} />
          </button>
        </>
      )}

      {open && (
        <div
          className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-2 animate-[pop-in_0.14s_ease-out]"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <label className="relative block">
            <span className="sr-only">Wert suchen</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" strokeWidth={2} />
            <input
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (shown[0]) pick(shown[0]);
                }
              }}
              placeholder="Suchen …"
              className="w-full rounded-lg border border-line bg-app py-2 pl-8 pr-3 text-base text-fg outline-none focus:border-accent"
            />
          </label>

          {!q && kinds.length > 1 && (
            <div role="tablist" aria-label="Art des Werts" className="flex gap-1 rounded-lg bg-surface-2 p-1">
              {kinds.map((t) => {
                const Icon = STAT_ICONS[t.kind];
                return (
                <button
                  key={t.kind}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === t.kind}
                  onClick={() => setTab(t.kind)}
                  className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-md px-1 py-1.5 text-xs transition min-[480px]:flex-row min-[480px]:justify-center min-[480px]:gap-1.5 min-[480px]:text-sm ${activeTab === t.kind ? "bg-surface font-medium text-fg shadow-sm" : "text-muted hover:text-fg"}`}
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
                  <span className="flex items-center gap-1">
                    {t.label}
                    <NumberBadge>{items.filter((i) => i.kind === t.kind).length}</NumberBadge>
                  </span>
                </button>
                );
              })}
            </div>
          )}

          {shown.length === 0 ? (
            <p className="px-2 py-3 text-center text-sm text-muted">Nichts gefunden.</p>
          ) : (
            <ul className={`grid max-h-60 gap-0.5 overflow-y-auto ${!q && (activeTab === "Zauber" || activeTab === "Kampf") ? "grid-cols-1" : "grid-cols-1 min-[340px]:grid-cols-2"}`}>
              {shown.map((i) => (
                <li key={i.name} className="min-w-0">
                  <button type="button" onClick={() => pick(i)} aria-current={i.name === selected || undefined} className={`${tile} w-full ${i.name === selected ? "bg-accent/10" : ""}`}>
                    <span className="min-w-0">
                      <span className="block truncate">{i.label}</span>
                      {(i.sub || q) && (
                        <span className="block truncate text-xs text-muted">
                          {q ? i.kind : ""}
                          {q && i.sub ? " · " : ""}
                          {i.sub}
                        </span>
                      )}
                    </span>
                    <ValueBadge item={i} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
