"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { GitBranch, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { BRANCH_COLORS, BRANCH_NAME_MAX, type SceneBranch } from "@/lib/scene-branch";
import { createSceneBranch } from "../branch-actions";

// Filter: null = alle, MAIN = nur Hauptstrang, sonst die Kennung eines Strangs
export const MAIN = "main";

type Value = {
  branches: SceneBranch[];
  canCreate: boolean;
  find: (id: string | null | undefined) => SceneBranch | undefined;
  // In welchen Strang das nächste Geschrieben/Gewürfelte geht (null = Hauptstrang)
  writeTo: string | null;
  setWriteTo: (id: string | null) => void;
  filter: string | null;
  setFilter: (id: string | null) => void;
  create: (name: string, color: string) => Promise<string | null>;
};

const Context = createContext<Value>({
  branches: [],
  canCreate: false,
  find: () => undefined,
  writeTo: null,
  setWriteTo: () => {},
  filter: null,
  setFilter: () => {},
  create: async () => "Nicht verfügbar.",
});
export const useSceneBranches = () => useContext(Context);

export function SceneBranchProvider({
  storyPostId,
  branches,
  canCreate,
  children,
}: {
  storyPostId: string;
  branches: SceneBranch[];
  canCreate: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [fresh, setFresh] = useState<SceneBranch[]>([]);
  const [writeTo, setWriteTo] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const all = useMemo(() => {
    const byId = new Map(branches.map((b) => [b.id, b]));
    for (const b of fresh) byId.set(b.id, b);
    return [...byId.values()];
  }, [branches, fresh]);
  const find = useCallback((id: string | null | undefined) => (id ? all.find((b) => b.id === id) : undefined), [all]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`scene-branches-${storyPostId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "scene_branches", filter: `story_post_id=eq.${storyPostId}` }, (payload) => {
        if (payload.eventType === "DELETE") {
          const id = (payload.old as { id?: string }).id;
          setFresh((prev) => prev.filter((b) => b.id !== id));
          setWriteTo((cur) => (cur === id ? null : cur));
          setFilter((cur) => (cur === id ? null : cur));
        } else {
          const row = payload.new as SceneBranch;
          setFresh((prev) => [...prev.filter((b) => b.id !== row.id), { id: row.id, name: row.name, color: row.color }]);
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
      const res = await createSceneBranch(storyPostId, name, color);
      if ("error" in res) return res.error;
      setFresh((prev) => [...prev.filter((b) => b.id !== res.branch.id), res.branch]);
      setWriteTo(res.branch.id);
      return null;
    },
    [storyPostId],
  );

  const value = useMemo(() => ({ branches: all, canCreate, find, writeTo, setWriteTo, filter, setFilter, create }), [all, canCreate, find, writeTo, filter, create]);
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
  const { branches } = useSceneBranches();
  if (branches.length === 0) return null;
  return (
    <label className="flex items-center gap-2 text-xs text-muted">
      Strang
      <select name="branch_id" defaultValue={current ?? ""} className="rounded-lg border border-line bg-surface px-2 py-1 text-xs text-fg">
        <option value="">Hauptstrang</option>
        {branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function NewBranchForm({ onDone }: { onDone: () => void }) {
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

const chip = (active: boolean) =>
  `flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition active:scale-95 ${
    active ? "bg-accent-strong text-on-accent-strong" : "bg-surface-2 text-fg-soft hover:text-fg"
  }`;

// Über der Beitragsliste: nur einen Strang anzeigen und neue Stränge anlegen
export function BranchBar({ counts }: { counts: Record<string, number> }) {
  const { branches, canCreate, filter, setFilter, setWriteTo } = useSceneBranches();
  const [adding, setAdding] = useState(false);
  if (branches.length === 0 && !canCreate) return null;

  function pick(id: string | null) {
    setFilter(id);
    setWriteTo(id && id !== MAIN ? id : null);
  }

  return (
    <div className="mb-3 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Stränge">
        <GitBranch className="h-3.5 w-3.5 text-muted" strokeWidth={2.5} aria-hidden />
        {branches.length > 0 && (
          <>
            <button type="button" onClick={() => pick(null)} aria-pressed={filter === null} className={chip(filter === null)}>
              Alle
            </button>
            <button type="button" onClick={() => pick(MAIN)} aria-pressed={filter === MAIN} className={chip(filter === MAIN)}>
              Hauptstrang <span className="opacity-70">{counts[MAIN] ?? 0}</span>
            </button>
            {branches.map((b) => {
              const active = filter === b.id;
              return (
                <button key={b.id} type="button" onClick={() => pick(active ? null : b.id)} aria-pressed={active} className={chip(active)}>
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: b.color }} aria-hidden />
                  {b.name} <span className="opacity-70">{counts[b.id] ?? 0}</span>
                </button>
              );
            })}
          </>
        )}
        {canCreate && !adding && (
          <button type="button" onClick={() => setAdding(true)} className="flex shrink-0 items-center gap-1 rounded-full border border-dashed border-line px-3 py-1 text-xs text-fg-soft transition hover:text-fg">
            <Plus className="h-3 w-3" strokeWidth={2.5} />
            Neuer Strang
          </button>
        )}
      </div>
      {adding && <NewBranchForm onDone={() => setAdding(false)} />}
    </div>
  );
}

// Beim Schreiben: in welchen Strang geht der Beitrag
export function BranchPicker() {
  const { branches, canCreate, writeTo, setWriteTo, find } = useSceneBranches();
  const [adding, setAdding] = useState(false);
  if (branches.length === 0 && !canCreate) return null;
  const current = find(writeTo) ? writeTo : null;
  return (
    <div className="mb-2 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Schreiben in Strang">
        <span className="text-xs text-muted">Strang:</span>
        <button type="button" role="radio" aria-checked={current === null} onClick={() => setWriteTo(null)} className={chip(current === null)}>
          Hauptstrang
        </button>
        {branches.map((b) => (
          <button key={b.id} type="button" role="radio" aria-checked={current === b.id} onClick={() => setWriteTo(b.id)} className={chip(current === b.id)}>
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: b.color }} aria-hidden />
            {b.name}
          </button>
        ))}
        {canCreate && !adding && (
          <button type="button" onClick={() => setAdding(true)} className="flex shrink-0 items-center gap-1 rounded-full border border-dashed border-line px-3 py-1 text-xs text-fg-soft transition hover:text-fg">
            <Plus className="h-3 w-3" strokeWidth={2.5} />
            Neuer Strang
          </button>
        )}
      </div>
      {adding && <NewBranchForm onDone={() => setAdding(false)} />}
    </div>
  );
}
