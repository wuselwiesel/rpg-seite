"use client";

import { Plus, RotateCcw, X } from "lucide-react";
import { DEFAULT_SPELL_TEMPLATES, LEVEL_LABELS, MAGIC_BRANCHES, MAX_SPELL_NAME, MAX_SPELL_TEMPLATES, SPELL_LEVELS, spellCost, type BranchId, type SpellLevel, type SpellTemplate } from "@/lib/magic";

const field = "rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-fg outline-none focus:border-accent";

// Zauber-Vorlagen der Welt: Name, Zweig und Stufe. Hexen wählen im Charakterbogen daraus oder legen eigene Zauber an.
export function SpellEditor({ rows, onChange }: { rows: SpellTemplate[]; onChange: (rows: SpellTemplate[]) => void }) {
  const patch = (i: number, p: Partial<SpellTemplate>) => onChange(rows.map((s, j) => (j === i ? { ...s, ...p } : s)));

  return (
    <div className="flex flex-col gap-3">
      {rows.length === 0 && <p className="text-sm text-muted">Keine Vorlagen. Hexen legen ihre Zauber dann selbst an.</p>}
      <ul className="flex flex-col gap-2">
        {rows.map((s, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-xl border border-line p-2.5 @lg:grid-cols-[minmax(0,1fr)_11rem_9rem_auto] @lg:items-center">
            <input value={s.name} maxLength={MAX_SPELL_NAME} onChange={(e) => patch(i, { name: e.target.value })} aria-label="Name des Zaubers" placeholder="Name des Zaubers" className={`min-w-0 ${field}`} />
            <button
              type="button"
              onClick={() => onChange(rows.filter((_, j) => j !== i))}
              aria-label={`${s.name || "Zauber"} entfernen`}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-red-500 @lg:order-last"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
            <select value={s.branch} onChange={(e) => patch(i, { branch: e.target.value as BranchId })} aria-label="Zweig" className={`min-w-0 ${field}`}>
              {MAGIC_BRANCHES.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select value={s.level} onChange={(e) => patch(i, { level: Number(e.target.value) as SpellLevel })} aria-label="Stufe" className={`min-w-0 ${field}`}>
              {SPELL_LEVELS.map((l) => (
                <option key={l} value={l}>
                  Stufe {l} · {LEVEL_LABELS[l]} · {spellCost(l)} Kraft
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        {rows.length < MAX_SPELL_TEMPLATES && (
          <button type="button" onClick={() => onChange([...rows, { name: "", branch: "zauberei", level: 1 }])} className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline">
            <Plus className="h-4 w-4" strokeWidth={2} />
            Zauber hinzufügen
          </button>
        )}
        <button type="button" onClick={() => onChange(DEFAULT_SPELL_TEMPLATES.map((s) => ({ ...s })))} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
          <RotateCcw className="h-4 w-4" strokeWidth={2} />
          Standardliste
        </button>
      </div>
    </div>
  );
}
