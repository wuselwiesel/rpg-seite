"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

// „Was hat Jade wann erlebt?“: den Kalender auf einen Charakter beschränken
export function CharacterFilter({ characters, selected, year, month, byMonth = false }: { characters: { id: string; name: string }[]; selected: string; year: number; month: number; byMonth?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label className="flex items-center gap-2 text-sm text-muted print:hidden">
      Charakter
      <select
        value={selected}
        disabled={pending}
        onChange={(e) => start(() => router.push(`/wiki/kalender?jahr=${year}&monat=${month}${e.target.value ? `&charakter=${e.target.value}` : ""}${byMonth ? "&liste=monate" : ""}`, { scroll: false }))}
        className="min-h-10 max-w-56 rounded-lg border border-line bg-app px-3 py-1.5 text-base text-fg outline-none focus:border-accent sm:text-sm"
      >
        <option value="">Alle</option>
        {characters.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
