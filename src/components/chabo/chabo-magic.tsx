"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, Info, Minus, Plus, Sparkles, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ensureSpellPage, ensureWorldSpellPages } from "@/app/wiki/spell-actions";
import { SPELL_TAG, spellInfoFor } from "@/lib/spell-wiki";
import {
  DEFAULT_SPELL_TEMPLATES,
  LEVEL_LABELS,
  MAGIC_BONUS_BUDGET,
  MAGIC_BONUS_MAX,
  MAGIC_BONUS_MIN,
  MAGIC_BRANCHES,
  MAX_SPELLS,
  MAX_SPELL_NAME,
  MAX_SPELL_NOTE,
  SPELL_LEVELS,
  branchOf,
  isExhausted,
  newSpellId,
  powerLeft,
  spellCost,
  spellHasPrice,
  type BranchId,
  type MagicData,
  type Spell,
  type SpellLevel,
  type SpellTemplate,
} from "@/lib/magic";
import { magicBudget, magicMax, magicRows, type SheetData, type SheetErrors } from "@/lib/sheet-rules";

const card = "flex flex-col gap-6 rounded-2xl border border-line bg-surface p-5 @xl:p-8 @4xl:gap-5 @4xl:p-6";
const numInput =
  "w-full min-w-0 rounded-lg border border-line bg-app px-2 py-2 text-center text-base @4xl:py-1 @4xl:text-sm text-fg outline-none focus:border-accent aria-[invalid=true]:border-red-500";
const textInput = "w-full rounded-lg border border-line bg-app px-3 py-2.5 text-sm text-fg outline-none focus:border-accent";
const selectInput = "rounded-lg border border-line bg-app px-2.5 py-2 text-sm text-fg outline-none focus:border-accent";
const gridView = "grid grid-cols-[minmax(0,1fr)_2.25rem_2.75rem_3rem] items-center gap-x-2.5 @xl:grid-cols-[minmax(0,1fr)_4rem_6rem_4.5rem] @xl:gap-x-5";
const gridEdit = "grid grid-cols-[minmax(0,1fr)_2.25rem_3.75rem_3rem] items-center gap-x-2.5 @xl:grid-cols-[minmax(0,1fr)_4rem_6rem_4.5rem] @xl:gap-x-5";
const iconBtn = "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-fg";

const signed = (n: number) => `${n > 0 ? "+" : "−"}${Math.abs(n)}`;

// Der Bereich „Magie“ im Charakterbogen: Magiekraft, fünf Zweige, Zauberliste. Nur bei Naturen mit Magie (Hexe).
// Wiki-Seite eines Zaubers (Kurztext = das „i“ im Bogen), nach Name ohne Beachtung der Schreibweise
type SpellPageRef = { id: string; lead: string | null };
const spellKey = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();

export function ChaboMagic({
  characterId,
  data,
  editing,
  canEdit,
  errors,
  natureName,
  templates = DEFAULT_SPELL_TEMPLATES,
  onChange,
}: {
  characterId: string;
  data: SheetData;
  editing: boolean;
  // Die Besitzer:in darf die Kraft auch außerhalb des Bearbeitens anpassen (sie ändert sich im Spiel ständig)
  canEdit: boolean;
  errors: SheetErrors;
  natureName?: string;
  templates?: SpellTemplate[];
  onChange: (magic: MagicData) => void;
}) {
  const [pick, setPick] = useState("");
  // Zauber, dessen Beschreibung gerade offen ist; die Wiki-Seiten der Zauber dieser Welt
  const [openInfo, setOpenInfo] = useState<string | null>(null);
  const [pages, setPages] = useState<Record<string, SpellPageRef>>({});
  const [pagesVersion, setPagesVersion] = useState(0);
  const magic = data.magic;
  const rows = magicRows(data);
  const bud = magicBudget(data);
  const max = magicMax(data);
  const used = Math.min(magic.used, max);
  const left = powerLeft(magic.used, max);
  const exhausted = isExhausted(magic.used, max);
  const set = (patch: Partial<MagicData>) => onChange({ ...magic, ...patch });
  const setSpell = (id: string, patch: Partial<Spell>) => set({ spells: magic.spells.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const addSpell = (s: Pick<Spell, "name" | "branch" | "level">) => set({ spells: [...magic.spells, { id: newSpellId(), note: "", ...s }] });
  const missingAttrs = rows.every((r) => r.basis == null);

  // Wiki-Seiten der Zauber laden. Fehlen Seiten zu den Vorlagen der Welt, legt die Besitzerin sie einmal an (danach neu laden).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const { data: ch } = await supabase.from("characters").select("world_id").eq("id", characterId).maybeSingle<{ world_id: string }>();
      if (!ch || cancelled) return;
      const load = async () => {
        const { data: rows } = await supabase.from("wiki_pages").select("id, title, lead").eq("world_id", ch.world_id).contains("tags", [SPELL_TAG]).returns<{ id: string; title: string; lead: string | null }[]>();
        return Object.fromEntries((rows ?? []).map((r) => [spellKey(r.title), { id: r.id, lead: r.lead }]));
      };
      let found = await load();
      if (cancelled) return;
      setPages(found);
      if (canEdit && pagesVersion === 0 && (await ensureWorldSpellPages(characterId))) {
        found = await load();
        if (!cancelled) setPages(found);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- neu laden nur, wenn eine Seite dazukam (pagesVersion) oder der Charakter wechselt
  }, [characterId, pagesVersion]);

  // Beim Verlassen des Namensfeldes bekommt ein neuer, eigener Zauber seine Wiki-Seite im Ordner „Magie“
  function makePage(s: Spell) {
    const name = s.name.trim();
    if (!canEdit || name.length < 2 || name === "Neuer Zauber" || pages[spellKey(name)]) return;
    void ensureSpellPage(characterId, name, s.branch, s.level).then((made) => made && setPagesVersion((v) => v + 1));
  }

  const info = (s: Spell) => {
    const page = pages[spellKey(s.name)];
    return { page, lead: page?.lead || spellInfoFor(s.name)?.lead || null };
  };
  const infoToggle = (s: Spell) => (
    <button
      type="button"
      onClick={() => setOpenInfo((cur) => (cur === s.id ? null : s.id))}
      aria-expanded={openInfo === s.id}
      aria-label={`Beschreibung von ${s.name || "Zauber"}`}
      title="Beschreibung"
      className={`${iconBtn} ${openInfo === s.id ? "bg-surface-2 text-accent" : ""}`}
    >
      <Info className="h-4 w-4" strokeWidth={2} />
    </button>
  );
  const infoPanel = (s: Spell) => {
    if (openInfo !== s.id) return null;
    const { page, lead } = info(s);
    const branch = branchOf(s.branch);
    return (
      <div role="region" aria-label={`Beschreibung von ${s.name || "Zauber"}`} className="flex flex-col gap-2 rounded-xl border border-line bg-surface-2/60 p-3 text-sm">
        <p className="text-fg-soft [overflow-wrap:anywhere]">{lead ?? "Noch keine Beschreibung. Sie steht auf der Wiki-Seite des Zaubers."}</p>
        <p className="text-xs text-muted">
          {branch?.name} · Stufe {s.level} ({LEVEL_LABELS[s.level]}) · {spellCost(s.level)} Kraft{spellHasPrice(s.level) ? " · verlangt einen Preis" : ""}
        </p>
        {page ? (
          <Link href={`/wiki/${page.id}`} className="flex w-fit items-center gap-1.5 text-sm text-accent hover:underline">
            <BookOpen className="h-4 w-4" strokeWidth={2} />
            Zur Wiki-Seite
          </Link>
        ) : (
          <p className="text-xs text-muted">Die Wiki-Seite wird angelegt, sobald der Zauber einen Namen hat und gespeichert ist.</p>
        )}
      </div>
    );
  };

  return (
    <section aria-label="Magie" className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-serif text-xl text-fg">
          <Sparkles className="h-5 w-5 text-accent" strokeWidth={2} aria-hidden />
          Magie
        </h2>
        {natureName && <span className="rounded-lg bg-surface-2 px-2.5 py-1 text-xs text-fg-soft">{natureName}</span>}
      </div>

      <div className="flex flex-col gap-2" role="group" aria-label={`Magiekraft ${left} von ${max}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2 text-sm">
            <span className="text-fg-soft">Magiekraft</span>
            <span className={`font-serif text-xl ${exhausted ? "text-red-600 dark:text-red-400" : "text-fg"}`}>
              {left} <span className="text-sm text-muted">von {max}</span>
            </span>
          </div>
          {canEdit && (
            <div className="flex items-center gap-1">
              <button type="button" aria-label="Eine Kraft weniger" disabled={left <= 0} onClick={() => set({ used: Math.min(max, magic.used + 1) })} className={`${iconBtn} disabled:opacity-40`}>
                <Minus className="h-4 w-4" strokeWidth={2} />
              </button>
              <button type="button" aria-label="Eine Kraft mehr" disabled={used <= 0} onClick={() => set({ used: Math.max(0, Math.min(max, magic.used) - 1) })} className={`${iconBtn} disabled:opacity-40`}>
                <Plus className="h-4 w-4" strokeWidth={2} />
              </button>
              <button type="button" disabled={magic.used === 0} onClick={() => set({ used: 0 })} className="rounded-lg px-2.5 py-1.5 text-sm text-accent transition hover:bg-surface-2 disabled:opacity-40">
                Voll erholt
              </button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5" aria-hidden>
          {Array.from({ length: max }, (_, i) => (
            <span key={i} className={`h-4 w-4 rounded-full border-2 border-accent ${i < left ? "bg-accent" : ""}`} />
          ))}
        </div>
        <p className={`text-xs ${exhausted ? "text-red-600 dark:text-red-400" : "text-muted"}`}>
          {exhausted ? "Ausgelaugt: alle Würfe sind schwerer, bis die Kraft sich erholt hat." : "Erholt sich durch Ruhe, Natur und den Zirkel."}
        </p>
      </div>

      <div className="flex flex-col">
        <div className="mb-1 flex flex-wrap items-end justify-between gap-2">
          <h3 className="font-serif text-lg text-fg">Zweige</h3>
          {editing && (
            <p className={`text-sm ${bud.remaining < 0 ? "font-medium text-red-600 dark:text-red-400" : "text-fg-soft"}`}>
              Magiepunkte {bud.used} von {MAGIC_BONUS_BUDGET}
            </p>
          )}
        </div>
        <div className={`${editing ? gridEdit : gridView} border-b border-line pb-2 text-xs font-medium text-muted`}>
          <span>Zweig</span>
          <span className="text-center">Basis</span>
          <span className="text-center">Bonus</span>
          <span className="text-right">Gesamt</span>
        </div>
        <ul>
          {rows.map((r) => (
            <li key={r.id} className={`${editing ? gridEdit : gridView} border-b border-line py-3 last:border-0 @4xl:py-2`}>
              <div className="min-w-0">
                <p className="text-[15px] leading-snug text-fg [overflow-wrap:anywhere] @4xl:text-sm">{r.name}</p>
                <p className={`text-xs ${r.dark ? "text-red-600 dark:text-red-400" : "text-muted"}`}>{r.hint}</p>
              </div>
              <span className="text-center text-base text-fg-soft" title={r.basis == null ? "Noch nicht berechenbar" : `Durchschnitt aus ${r.attrs.join(" und ")}`}>
                {r.basis ?? "–"}
              </span>
              {editing ? (
                <input
                  type="number"
                  inputMode="numeric"
                  min={MAGIC_BONUS_MIN}
                  max={MAGIC_BONUS_MAX}
                  value={magic.bonus[r.id] ?? ""}
                  placeholder="0"
                  aria-label={`Bonus ${r.name}`}
                  aria-invalid={Boolean(errors.magicBonus[r.id])}
                  title={errors.magicBonus[r.id]}
                  onChange={(e) => set({ bonus: { ...magic.bonus, [r.id]: e.target.value } })}
                  className={numInput}
                />
              ) : (
                <span className={`text-center text-base ${r.bonus ? "font-medium text-accent" : "text-muted"}`}>{r.bonus ? signed(r.bonus) : "–"}</span>
              )}
              <span className="flex justify-end">
                <span className={`inline-flex h-11 min-w-11 items-center justify-center rounded-xl px-2 font-serif text-2xl @4xl:h-8 @4xl:min-w-9 @4xl:text-xl ${r.total == null ? "text-muted" : "bg-surface-2 text-fg"}`} title={r.capped ? "Auf 19 gedeckelt" : undefined}>
                  {r.total ?? "–"}
                  {r.capped && <span className="text-sm text-muted">*</span>}
                </span>
              </span>
            </li>
          ))}
        </ul>
        {missingAttrs && <p className="mt-2 text-xs text-muted">Die Zweige werden aus Intelligenz, Intuition, Mut, Selbstbeherrschung, Fingerfertigkeit und Charisma berechnet. Trag erst die Attribute ein.</p>}
        {editing && bud.remaining < 0 && (
          <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
            {-bud.remaining} Magiepunkte zu viel (max. {MAGIC_BONUS_BUDGET})
          </p>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="font-serif text-lg text-fg">Zauber</h3>
        {magic.spells.length === 0 && !editing && <p className="text-sm text-muted">Noch keine Zauber.</p>}
        <ul className="flex flex-col">
          {magic.spells.map((s) => {
            const branch = branchOf(s.branch);
            const name = s.name || "Zauber";
            return editing ? (
              <li key={s.id} className="flex flex-col gap-2 border-b border-line py-3 first:pt-0 last:border-0">
                <div className="flex items-center gap-2">
                  <input value={s.name} maxLength={MAX_SPELL_NAME} placeholder="Name des Zaubers" aria-label="Name des Zaubers" onChange={(e) => setSpell(s.id, { name: e.target.value })} onBlur={() => makePage(s)} className={textInput} />
                  {infoToggle(s)}
                  <button type="button" aria-label={`${name} entfernen`} onClick={() => set({ spells: magic.spells.filter((x) => x.id !== s.id) })} className={iconBtn}>
                    <X className="h-4 w-4" strokeWidth={2} />
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 @xl:grid-cols-2">
                  <select aria-label="Zweig" value={s.branch} onChange={(e) => setSpell(s.id, { branch: e.target.value as BranchId })} className={`${selectInput} w-full min-w-0`}>
                    {MAGIC_BRANCHES.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <select aria-label="Stufe" value={s.level} onChange={(e) => setSpell(s.id, { level: Number(e.target.value) as SpellLevel })} className={`${selectInput} w-full min-w-0`}>
                    {SPELL_LEVELS.map((l) => (
                      <option key={l} value={l}>
                        Stufe {l} · {LEVEL_LABELS[l]} · {spellCost(l)} Kraft
                      </option>
                    ))}
                  </select>
                </div>
                <input value={s.note} maxLength={MAX_SPELL_NOTE} placeholder="Eigene Notiz zu diesem Zauber" aria-label="Notiz zum Zauber" onChange={(e) => setSpell(s.id, { note: e.target.value })} className={textInput} />
                {infoPanel(s)}
              </li>
            ) : (
              <li key={s.id} className="flex flex-col gap-0.5 border-b border-line py-3 first:pt-0 last:border-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <p className="text-[15px] font-medium text-fg [overflow-wrap:anywhere]">{name}</p>
                    <p className="text-xs text-muted">
                      Stufe {s.level} · {spellCost(s.level)} Kraft
                    </p>
                  </div>
                  <span className="-my-1.5 -mr-1.5">{infoToggle(s)}</span>
                </div>
                <p className={`text-xs ${branch?.id === "dunkel" ? "text-red-600 dark:text-red-400" : "text-muted"}`}>
                  {branch?.name}
                  {spellHasPrice(s.level) ? " · verlangt einen Preis" : ""}
                </p>
                {s.note && <p className="text-sm text-fg-soft [overflow-wrap:anywhere]">{s.note}</p>}
                {openInfo === s.id && <div className="mt-2">{infoPanel(s)}</div>}
              </li>
            );
          })}
        </ul>

        {editing && magic.spells.length < MAX_SPELLS && (
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-fg-soft">
              <span className="sr-only">Vorlage übernehmen</span>
              <select
                value={pick}
                onChange={(e) => {
                  const t = templates[Number(e.target.value)];
                  setPick("");
                  if (t) addSpell(t);
                }}
                className={`${selectInput} w-full min-w-0`}
              >
                <option value="">Vorlage übernehmen …</option>
                {MAGIC_BRANCHES.map((b) => {
                  const list = templates.map((t, i) => ({ t, i })).filter((x) => x.t.branch === b.id);
                  return list.length ? (
                    <optgroup key={b.id} label={b.name}>
                      {list.map(({ t, i }) => (
                        <option key={i} value={i}>
                          {t.name} · Stufe {t.level}
                        </option>
                      ))}
                    </optgroup>
                  ) : null;
                })}
              </select>
            </label>
            <button type="button" onClick={() => addSpell({ name: "Neuer Zauber", branch: "zauberei", level: 1 })} className="flex w-fit items-center gap-1.5 text-sm text-accent hover:underline">
              <Plus className="h-4 w-4" strokeWidth={2} />
              Eigener Zauber
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
