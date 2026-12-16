"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Search } from "lucide-react";
import { CharacterAvatar } from "@/components/character-avatar";
import { PdfButton } from "@/components/pdf-button";
import type { FigureRow } from "@/lib/character-list-data";
import { SearchSelect } from "@/components/search-select";

type Key = "name" | "age" | "species" | "house" | "kind" | "died";
const COLUMNS: { key: Key; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "age", label: "Alter" },
  { key: "species", label: "Wesen" },
  { key: "house", label: "Haus" },
  { key: "kind", label: "Art" },
  { key: "died", label: "Todestag" },
];

// Zahl vorn im Alter („22 (augenscheinlich)“, „18 Jahre“) für die Sortierung
const ageNumber = (age: string) => {
  const m = age.match(/\d+/);
  return m ? Number(m[0]) : 100000;
};

const select = "rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-fg outline-none focus:border-accent";

// Gesamtliste aller Charaktere: sortieren (Spaltenkopf antippen), suchen, filtern, als PDF speichern (Druckdialog).
export function FiguresTable({ rows, worldName }: { rows: FigureRow[]; worldName: string }) {
  const [q, setQ] = useState("");
  const [species, setSpecies] = useState("");
  const [house, setHouse] = useState("");
  const [kind, setKind] = useState("");
  // Verstorbene stehen erst unter „Verstorben“ (oder „Alle“), damit die Liste übersichtlich bleibt
  const [life, setLife] = useState<"alive" | "dead" | "all">("alive");
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "name", dir: 1 });

  const speciesOptions = useMemo(() => [...new Set(rows.map((r) => r.species).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de")), [rows]);
  const houseOptions = useMemo(() => [...new Set(rows.map((r) => r.house).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de")), [rows]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = rows.filter(
      (r) =>
        (!needle || `${r.name} ${r.species} ${r.house} ${r.age}`.toLowerCase().includes(needle)) &&
        (!species || r.species === species) &&
        (!house || r.house === house) &&
        (!kind || r.kind === kind) &&
        (life === "all" || (life === "dead") === r.dead),
    );
    return filtered.sort((a, b) => {
      // leere Angaben stehen immer unten
      const ea = a[sort.key] === "" ? 1 : 0;
      const eb = b[sort.key] === "" ? 1 : 0;
      if (ea !== eb) return ea - eb;
      const c =
        sort.key === "age"
          ? (ageNumber(a.age) - ageNumber(b.age) || a.age.localeCompare(b.age, "de")) * sort.dir
          : a[sort.key].localeCompare(b[sort.key], "de") * sort.dir;
      return c || a.name.localeCompare(b.name, "de");
    });
  }, [rows, q, species, house, kind, life, sort]);
  const deadCount = useMemo(() => rows.filter((r) => r.dead).length, [rows]);
  // Spalte „Todestag“ nur, wenn Verstorbene in der Liste stehen
  const columns = life === "alive" ? COLUMNS.filter((c) => c.key !== "died") : COLUMNS;

  return (
    <div className="flex flex-col gap-4">
      <div className="no-print flex flex-wrap items-center gap-2">
        <label className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" strokeWidth={2} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen" aria-label="Suchen" className={`${select} w-full pl-9`} />
        </label>
        <SearchSelect value={species} onChange={setSpecies} ariaLabel="Wesen" emptyOption="Alle Wesen" placeholder="Wesen suchen …" className={select} options={speciesOptions.map((s) => ({ value: s, label: s }))} />
        <SearchSelect value={house} onChange={setHouse} ariaLabel="Haus" emptyOption="Alle Häuser" placeholder="Haus suchen …" className={select} options={houseOptions.map((s) => ({ value: s, label: s }))} />
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Art" className={select}>
          <option value="">Alle Arten</option>
          <option>Spielcharakter</option>
          <option>NPC</option>
          <option>Frei</option>
        </select>
        {deadCount > 0 && (
          <select value={life} onChange={(e) => setLife(e.target.value as "alive" | "dead" | "all")} aria-label="Lebend oder verstorben" className={select}>
            <option value="alive">Lebend</option>
            <option value="dead">† Verstorben ({deadCount})</option>
            <option value="all">Lebend und verstorben</option>
          </select>
        )}
        <PdfButton />
      </div>

      <h2 className="hidden font-serif text-2xl text-fg print:block">
        Charaktere von {worldName} ({shown.length})
      </h2>

      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[34rem] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-line bg-surface-2/60">
              {columns.map((c) => (
                <th key={c.key} scope="col" aria-sort={sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className="px-3 py-2 font-medium text-fg-soft">
                  <button type="button" onClick={() => setSort((s) => (s.key === c.key ? { key: c.key, dir: s.dir === 1 ? -1 : 1 } : { key: c.key, dir: 1 }))} className="flex items-center gap-1 hover:text-fg">
                    {c.label}
                    {sort.key === c.key && (sort.dir === 1 ? <ArrowUp className="h-3.5 w-3.5" strokeWidth={2} /> : <ArrowDown className="h-3.5 w-3.5" strokeWidth={2} />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0">
                <td className="px-3 py-2">
                  <Link href={r.wikiId ? `/wiki/${r.wikiId}` : `/characters/${r.id}`} className="flex items-center gap-2.5 text-fg transition hover:text-accent">
                    <CharacterAvatar name={r.name} avatarUrl={r.avatarUrl} size={28} deceased={r.dead} />
                    <span className={`min-w-0 ${r.dead ? "text-fg-soft" : ""}`}>{r.name}</span>
                  </Link>
                </td>
                <td className="px-3 py-2 text-fg-soft">{r.age}</td>
                <td className="px-3 py-2 text-fg-soft">{r.species}</td>
                <td className="px-3 py-2 text-fg-soft">{r.house}</td>
                <td className="px-3 py-2 text-fg-soft">{r.kind}</td>
                {life !== "alive" && <td className="px-3 py-2 text-fg-soft">{r.dead ? `† ${r.died}`.trim() : ""}</td>}
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="px-3 py-6 text-center text-muted">
                  Kein Charakter gefunden.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="no-print text-xs text-muted">{shown.length} von {rows.length} Charakteren</p>
    </div>
  );
}
