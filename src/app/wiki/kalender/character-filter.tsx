"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { SearchSelect } from "@/components/search-select";

// „Was hat Jade wann erlebt?“: den Kalender auf einen Charakter beschränken
export function CharacterFilter({ characters, selected, year, month, byMonth = false }: { characters: { id: string; name: string }[]; selected: string; year: number; month: number; byMonth?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label className="flex items-center gap-2 text-sm text-muted print:hidden">
      Charakter
      <SearchSelect
        value={selected}
        disabled={pending}
        onChange={(v) => start(() => router.push(`/wiki/kalender?jahr=${year}&monat=${month}${v ? `&charakter=${v}` : ""}${byMonth ? "&liste=monate" : ""}`, { scroll: false }))}
        ariaLabel="Charakter"
        emptyOption="Alle"
        placeholder="Charakter suchen …"
        className="min-h-10 max-w-56 rounded-lg border border-line bg-app px-3 py-1.5 text-base text-fg outline-none focus:border-accent sm:text-sm"
        options={characters.map((c) => ({ value: c.id, label: c.name }))}
      />
    </label>
  );
}
