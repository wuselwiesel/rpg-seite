"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Ellipsis, GitBranch, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { BRANCH_COLORS, BRANCH_NAME_MAX, MAIN_BRANCH_DEFAULT, type SceneBranch } from "@/lib/scene-branch";
import { createSceneBranch, deleteSceneBranch, renameMainBranch, renameSceneBranch } from "../branch-actions";
import { SearchSelect } from "@/components/search-select";

// Filter: null = alle, MAIN = nur Hauptstrang, sonst die Kennung eines Strangs
export const MAIN = "main";

type Value = {
  branches: SceneBranch[];
  // Name des ersten Strangs (Beiträge ohne Strang)
  mainLabel: string;
  canCreate: boolean;
  // Umbenennen und Löschen: nur die Besitzer:in der Szene
  canManage: boolean;
  find: (id: string | null | undefined) => SceneBranch | undefined;
  // In welchen Strang das nächste Geschrieben/Gewürfelte geht (null = Hauptstrang)
  writeTo: string | null;
  setWriteTo: (id: string | null) => void;
  filter: string | null;
  setFilter: (id: string | null) => void;
  create: (name: string, color: string) => Promise<string | null>;
  rename: (id: string, name: string) => Promise<string | null>;
  remove: (id: string) => Promise<string | null>;
  renameMain: (name: string) => Promise<string | null>;
  // Formular „Neuer Strang“ in der Leiste; „Hier abzweigen“ an einem Beitrag öffnet es mit Hinweis, von wem der Beitrag ist
  newOpen: boolean;
  setNewOpen: (open: boolean) => void;
  forkFrom: { id: string; who: string } | null;
  forkHere: (entryId: string, who: string) => void;
};

// Schlägt der Aufruf selbst fehl (Verbindung weg, Seite nach einer Aktualisierung veraltet), bleibt kein Knopf ewig auf „Lege an …“ hängen
const FAILED = "Das hat gerade nicht geklappt. Lade die Seite neu und versuche es noch einmal.";
async function safely<T>(run: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await run();
  } catch {
    return { error: FAILED };
  }
}

const Context = createContext<Value>({
  branches: [],
  mainLabel: MAIN_BRANCH_DEFAULT,
  canCreate: false,
  canManage: false,
  find: () => undefined,
  writeTo: null,
  setWriteTo: () => {},
  filter: null,
  setFilter: () => {},
  create: async () => "Nicht verfügbar.",
  rename: async () => "Nicht verfügbar.",
  remove: async () => "Nicht verfügbar.",
  renameMain: async () => "Nicht verfügbar.",
  newOpen: false,
  setNewOpen: () => {},
  forkFrom: null,
  forkHere: () => {},
});
export const useSceneBranches = () => useContext(Context);

export function SceneBranchProvider({
  storyPostId,
  branches,
  mainName,
  canCreate,
  canManage,
  children,
}: {
  storyPostId: string;
  branches: SceneBranch[];
  mainName: string | null;
  canCreate: boolean;
  canManage: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [fresh, setFresh] = useState<SceneBranch[]>([]);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [writeTo, setWriteToState] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [mainOverride, setMainOverride] = useState<string | null | undefined>(undefined);
  const mainLabel = (mainOverride === undefined ? mainName : mainOverride)?.trim() || MAIN_BRANCH_DEFAULT;
  const [newOpen, setNewOpenState] = useState(false);
  const [forkFrom, setForkFrom] = useState<{ id: string; who: string } | null>(null);
  const setNewOpen = useCallback((open: boolean) => {
    setNewOpenState(open);
    if (!open) setForkFrom(null);
  }, []);
  const forkHere = useCallback((entryId: string, who: string) => {
    setForkFrom({ id: entryId, who });
    setNewOpenState(true);
    window.setTimeout(() => document.getElementById("strang-leiste")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  }, []);
  // Der zuletzt gewählte Strang zum Schreiben bleibt für diese Szene auf diesem Gerät gemerkt
  const writeKey = `strang-schreiben-${storyPostId}`;
  const setWriteTo = useCallback(
    (id: string | null) => {
      setWriteToState(id);
      try {
        if (id) localStorage.setItem(writeKey, id);
        else localStorage.removeItem(writeKey);
      } catch {}
    },
    [writeKey],
  );
  const restored = useRef(false);
  const all = useMemo(() => {
    const byId = new Map(branches.map((b) => [b.id, b]));
    for (const b of fresh) byId.set(b.id, b);
    return [...byId.values()].filter((b) => !removed.has(b.id));
  }, [branches, fresh, removed]);
  const find = useCallback((id: string | null | undefined) => (id ? all.find((b) => b.id === id) : undefined), [all]);

  useEffect(() => {
    if (restored.current || all.length === 0) return;
    restored.current = true;
    // Link aus einer Benachrichtigung (?strang=<Kennung> oder main): diesen Strang ansehen und darin schreiben
    const wanted = new URLSearchParams(window.location.search).get("strang");
    if (wanted === MAIN || (wanted && all.some((b) => b.id === wanted))) {
      window.setTimeout(() => {
        setFilter(wanted);
        setWriteTo(wanted === MAIN ? null : wanted);
      }, 0);
      return;
    }
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(writeKey);
    } catch {}
    if (saved && all.some((b) => b.id === saved)) {
      const id = saved;
      window.setTimeout(() => setWriteToState(id), 0);
    }
  }, [all, writeKey, setWriteTo]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`scene-branches-${storyPostId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "scene_branches", filter: `story_post_id=eq.${storyPostId}` }, (payload) => {
        if (payload.eventType === "DELETE") {
          const id = (payload.old as { id?: string }).id;
          if (id) setRemoved((prev) => new Set(prev).add(id));
          setFresh((prev) => prev.filter((b) => b.id !== id));
          setWriteToState((cur) => (cur === id ? null : cur));
          setFilter((cur) => (cur === id ? null : cur));
        } else {
          const row = payload.new as SceneBranch;
          setFresh((prev) => [...prev.filter((b) => b.id !== row.id), { id: row.id, name: row.name, color: row.color, from_entry_id: row.from_entry_id ?? null }]);
        }
        router.refresh();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [storyPostId, router]);

  const create = useCallback(
    async (name: string, color: string) => {
      const res = await safely(() => createSceneBranch(storyPostId, name, color, forkFrom?.id ?? null));
      if ("error" in res) return res.error;
      setFresh((prev) => [...prev.filter((b) => b.id !== res.branch.id), res.branch]);
      setWriteTo(res.branch.id);
      setFilter(res.branch.id);
      return null;
    },
    [storyPostId, setWriteTo, forkFrom],
  );

  const rename = useCallback(
    async (id: string, name: string) => {
      const res = await safely(() => renameSceneBranch(storyPostId, id, name));
      if ("error" in res) return res.error;
      setFresh((prev) => [...prev.filter((b) => b.id !== id), res.branch]);
      return null;
    },
    [storyPostId],
  );
  const remove = useCallback(
    async (id: string) => {
      const err = await safely(() => deleteSceneBranch(storyPostId, id));
      if (err) return typeof err === "string" ? err : err.error;
      setRemoved((prev) => new Set(prev).add(id));
      setWriteToState((cur) => (cur === id ? null : cur));
      setFilter((cur) => (cur === id ? null : cur));
      router.refresh();
      return null;
    },
    [storyPostId, router],
  );

  const renameMain = useCallback(
    async (name: string) => {
      const res = await safely(() => renameMainBranch(storyPostId, name));
      if ("error" in res) return res.error;
      setMainOverride(res.name);
      return null;
    },
    [storyPostId],
  );

  const value = useMemo(
    () => ({ branches: all, mainLabel, canCreate, canManage, find, writeTo, setWriteTo, filter, setFilter, create, rename, remove, renameMain, newOpen, setNewOpen, forkFrom, forkHere }),
    [all, mainLabel, canCreate, canManage, find, writeTo, setWriteTo, filter, create, rename, remove, renameMain, newOpen, setNewOpen, forkFrom, forkHere],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

// Versteckt im Formular: der Strang, in den geschrieben wird
export function BranchField() {
  const { writeTo, find } = useSceneBranches();
  return <input type="hidden" name="branch_id" value={find(writeTo) ? (writeTo ?? "") : ""} />;
}

// Kleine Marke über einem Beitrag, der zu einem Strang gehört
export function BranchTag({ id }: { id: string | null | undefined }) {
  const { find } = useSceneBranches();
  const branch = find(id);
  if (!branch) return null;
  return (
    <span className="mb-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: `${branch.color}22`, color: branch.color }}>
      <GitBranch className="h-3 w-3" strokeWidth={2.5} />
      {branch.name}
    </span>
  );
}

// Strang beim Bearbeiten einer Nachricht ändern
export function BranchSelect({ current }: { current: string | null | undefined }) {
  const { branches, mainLabel } = useSceneBranches();
  if (branches.length === 0) return null;
  return (
    <label className="flex items-center gap-2 text-xs text-muted">
      Strang
      <SearchSelect name="branch_id" defaultValue={current ?? ""} ariaLabel="Strang" emptyOption={mainLabel} placeholder="Strang suchen …" className="rounded-lg border border-line bg-surface px-2 py-1 text-xs text-fg" options={branches.map((b) => ({ value: b.id, label: b.name }))} />
    </label>
  );
}

export function NewBranchForm({ onDone, hint }: { onDone: () => void; hint?: string | null }) {
  const { create } = useSceneBranches();
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(BRANCH_COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    const err = await create(name, color);
    setBusy(false);
    if (err) setError(err);
    else onDone();
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-surface-2 p-3">
      {hint && <p className="text-xs text-muted">{hint}</p>}
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
          if (e.key === "Escape") onDone();
        }}
        maxLength={BRANCH_NAME_MAX}
        placeholder="Name des Strangs, z. B. „Im Keller“"
        autoFocus
        aria-label="Name des Strangs"
        className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-fg"
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5" role="radiogroup" aria-label="Farbe">
          {BRANCH_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={c}
              onClick={() => setColor(c)}
              className={`h-5 w-5 rounded-full transition ${color === c ? "ring-2 ring-fg ring-offset-2 ring-offset-surface-2" : ""}`}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={onDone} className="rounded-full px-3 py-1 text-xs text-fg-soft hover:text-fg">
            Abbrechen
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy || !name.trim()}
            className="rounded-full bg-accent-strong px-3 py-1 text-xs font-medium text-on-accent-strong disabled:opacity-50"
          >
            {busy ? "Lege an …" : "Strang anlegen"}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

// Kleines Menü am gewählten Strang: umbenennen oder löschen (nur Besitzer:in der Szene); der Hauptstrang lässt sich nur umbenennen
function ManageBranch({ branch, main, onClose }: { branch: { id: string; name: string }; main?: boolean; onClose: () => void }) {
  const { rename, remove, renameMain, mainLabel } = useSceneBranches();
  const save = (value: string) => (main ? renameMain(value) : rename(branch.id, value));
  const [name, setName] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);

  async function run(fn: () => Promise<string | null>, after?: () => void) {
    setBusy(true);
    const err = await fn();
    setBusy(false);
    setError(err);
    if (!err) after?.();
  }
  const row = "flex w-full items-center rounded-xl px-2.5 py-1.5 text-left text-sm text-fg-soft transition hover:bg-surface-2 hover:text-fg";

  return (
    <div ref={ref} role="menu" aria-label="Strang verwalten" className="menu-pop absolute left-0 top-full z-30 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border border-line bg-surface p-1.5 shadow-lg">
      {name !== null ? (
        <div className="flex flex-col gap-2 p-1">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void run(() => save(name), onClose);
              }
              if (e.key === "Escape") setName(null);
            }}
            maxLength={BRANCH_NAME_MAX}
            placeholder={main ? MAIN_BRANCH_DEFAULT : undefined}
            autoFocus
            aria-label="Neuer Name des Strangs"
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-fg"
          />
          <div className="flex justify-end gap-2 text-xs">
            <button type="button" onClick={() => setName(null)} className="rounded-full px-3 py-1 text-fg-soft hover:text-fg">
              Abbrechen
            </button>
            <button
              type="button"
              disabled={busy || (!main && !name.trim())}
              onClick={() => void run(() => save(name), onClose)}
              className="rounded-full bg-accent-strong px-3 py-1 font-medium text-on-accent-strong disabled:opacity-50"
            >
              Speichern
            </button>
          </div>
        </div>
      ) : confirm ? (
        <div className="flex flex-col gap-2 p-1 text-sm">
          <p className="text-fg-soft">
            „{branch.name}“ löschen? Die Beiträge wandern in „{mainLabel}“.
          </p>
          <div className="flex justify-end gap-2 text-xs">
            <button type="button" onClick={() => setConfirm(false)} className="rounded-full px-3 py-1 text-fg-soft hover:text-fg">
              Abbrechen
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => remove(branch.id), onClose)}
              className="rounded-full bg-red-600 px-3 py-1 font-medium text-white disabled:opacity-50"
            >
              Löschen
            </button>
          </div>
        </div>
      ) : (
        <>
          <button type="button" role="menuitem" onClick={() => setName(branch.name)} className={row}>
            Umbenennen
          </button>
          {!main && (
            <button type="button" role="menuitem" onClick={() => setConfirm(true)} className={`${row} hover:text-red-600`}>
              Löschen
            </button>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="px-2 pb-1 pt-1 text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

// Über der Beitragsliste, eine Zeile: ein weicher Streifen mit Alle · Hauptstrang · Stränge (Farbpunkt, Zahl, Punkt bei Neuem), daneben „+“ und rechts der Filterknopf.
// Am gewählten Strang erscheint (bei Besitzer:innen) ein „…“ für Umbenennen und Löschen; sonst bleibt die Leiste ruhig.
export function BranchBar({ counts, unread, trailing }: { counts: Record<string, number>; unread: Set<string>; trailing?: React.ReactNode }) {
  const { branches, mainLabel, canCreate, canManage, filter, setFilter, setWriteTo, newOpen, setNewOpen, forkFrom } = useSceneBranches();
  const [manage, setManage] = useState<string | null>(null);
  if (branches.length === 0 && !canCreate && !trailing) return null;

  function pick(id: string | null) {
    setManage(null);
    setFilter(id);
    setWriteTo(id && id !== MAIN ? id : null);
  }
  const closeManage = () => setManage(null);

  // Ein Streifenstück: Auswahlknopf, bei Besitzer:innen am gewählten Strang zusätzlich das „…“
  function segment(id: string | null, label: string, color: string | null, count?: number) {
    const key = id ?? "alle";
    const active = filter === id;
    const own = canManage && id !== null && active;
    const tint = active && color ? { backgroundColor: `${color}2b`, boxShadow: `inset 0 0 0 1px ${color}70` } : undefined;
    return (
      <span
        key={key}
        className={`group/seg relative flex shrink-0 items-center rounded-full transition ${
          active ? (color ? "text-fg" : "bg-surface text-fg shadow-sm ring-1 ring-line") : "text-fg-soft hover:bg-surface-3/70 hover:text-fg"
        }`}
        style={tint}
      >
        <button type="button" onClick={() => pick(active && id !== null ? null : id)} aria-pressed={active} className={`flex items-center gap-1.5 py-1 pl-3 text-xs font-medium ${own ? "pr-1" : "pr-3"}`}>
          {id !== null && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color ?? "var(--muted)" }} aria-hidden />}
          {label}
          {count !== undefined && <span className="tabular-nums text-muted">{count}</span>}
          {id !== null && !active && unread.has(id) && <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-label="Neues" />}
        </button>
        {own && (
          <button
            type="button"
            onClick={() => setManage((cur) => (cur === id ? null : id))}
            aria-label={`${label} verwalten`}
            aria-expanded={manage === id}
            className="mr-1 flex h-5 w-5 items-center justify-center rounded-full text-muted transition hover:bg-surface-3 hover:text-fg"
          >
            <Ellipsis className="h-3.5 w-3.5" strokeWidth={2.5} />
          </button>
        )}
        {manage === id && id !== null && <ManageBranch key={id} branch={{ id, name: label }} main={id === MAIN} onClose={closeManage} />}
      </span>
    );
  }

  return (
    <div id="strang-leiste" className="mb-3 flex scroll-mt-24 flex-col gap-2">
      <div className="flex items-center gap-2">
        {branches.length > 0 ? (
          <>
            <div className="flex min-w-0 items-center gap-0.5 rounded-full bg-surface-2/70 p-0.5 [scrollbar-width:none]" role="group" aria-label="Stränge" style={{ overflowX: manage ? "visible" : "auto" }}>
              {segment(null, "Alle", null)}
              {segment(MAIN, mainLabel, null, counts[MAIN] ?? 0)}
              {branches.map((b) => segment(b.id, b.name, b.color, counts[b.id] ?? 0))}
            </div>
            {canCreate && !newOpen && (
              <button
                type="button"
                onClick={() => setNewOpen(true)}
                aria-label="Neuer Strang"
                title="Neuer Strang"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-dashed border-line text-fg-soft transition hover:border-solid hover:text-fg"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
              </button>
            )}
          </>
        ) : (
          canCreate &&
          !newOpen && (
            <button type="button" onClick={() => setNewOpen(true)} className="flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs text-muted transition hover:bg-surface-2 hover:text-fg">
              <GitBranch className="h-3.5 w-3.5" strokeWidth={2.5} />
              Strang abzweigen
            </button>
          )
        )}
        {trailing && <div className="ml-auto shrink-0">{trailing}</div>}
      </div>
      {newOpen && <NewBranchForm onDone={() => setNewOpen(false)} hint={forkFrom ? `Neuer Strang ab dem Beitrag von ${forkFrom.who}. Er bekommt deine nächsten Beiträge.` : null} />}
    </div>
  );
}

// Beim Schreiben: ein kleiner Knopf „Schreibt in: …“ (nur sichtbar, wenn es Stränge gibt)
export function BranchPicker() {
  const { branches, mainLabel, writeTo, setWriteTo, setFilter, find, canCreate, setNewOpen } = useSceneBranches();
  // Wer in einen Strang schreibt, liest ihn auch gleich: die Ansicht wechselt mit
  const choose = (id: string | null) => {
    setWriteTo(id);
    setFilter(id ?? MAIN);
    setOpen(false);
  };
  const [open, setOpen] = useState(false);
  // Steht der Knopf rechts, öffnet die Liste nach links, damit sie nicht aus dem Bild ragt
  const [alignRight, setAlignRight] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  if (branches.length === 0) return null;
  const current = find(writeTo);
  const item = (active: boolean) =>
    `flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-sm transition ${active ? "bg-accent-strong/15 text-accent" : "text-fg-soft hover:bg-surface-2 hover:text-fg"}`;
  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        onClick={() => {
          const left = ref.current?.getBoundingClientRect().left ?? 0;
          setAlignRight(left + 248 > window.innerWidth);
          setOpen((v) => !v);
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 text-xs text-fg-soft transition hover:text-fg"
      >
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: current?.color ?? "var(--muted)" }} aria-hidden />
        Schreibt in: <span className="font-medium text-fg">{current?.name ?? mainLabel}</span>
        <ChevronDown className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} strokeWidth={2.5} />
      </button>
      {open && (
        <div role="listbox" aria-label="Schreiben in Strang" className={`menu-pop absolute bottom-full ${alignRight ? "right-0" : "left-0"} z-30 mb-1 max-h-64 w-60 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-line bg-surface p-1.5 shadow-lg`}>
          <button
            type="button"
            role="option"
            aria-selected={!current}
            onClick={() => choose(null)}
            className={item(!current)}
          >
            <span className="h-2 w-2 rounded-full bg-muted" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{mainLabel}</span>
          </button>
          {branches.map((b) => (
            <button
              key={b.id}
              type="button"
              role="option"
              aria-selected={current?.id === b.id}
              onClick={() => choose(b.id)}
              className={item(current?.id === b.id)}
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: b.color }} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{b.name}</span>
            </button>
          ))}
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setNewOpen(true);
                window.setTimeout(() => document.getElementById("strang-leiste")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
              }}
              className={item(false)}
            >
              <Plus className="h-3 w-3" strokeWidth={2.5} />
              Neuer Strang
            </button>
          )}
        </div>
      )}
    </div>
  );
}
