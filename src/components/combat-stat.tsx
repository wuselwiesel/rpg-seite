// Zahlen als Plaketten; Angriff, Abwehr und Härte haben je ein eigenes Zeichen, damit man sie auf einen Blick unterscheidet.
import { BrickWall, Shield, Swords } from "lucide-react";

const STATS = {
  angriff: { label: "Angriff", Icon: Swords, color: "text-rose-600 dark:text-rose-400" },
  abwehr: { label: "Abwehr", Icon: Shield, color: "text-sky-600 dark:text-sky-400" },
  haerte: { label: "Härte", Icon: BrickWall, color: "text-amber-600 dark:text-amber-400" },
} as const;

export type CombatStatKind = keyof typeof STATS;

export function NumberBadge({ children, className = "text-xs" }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex min-w-6 shrink-0 items-center justify-center rounded-full bg-fg/10 px-1.5 py-0.5 font-medium tabular-nums text-fg ${className}`}>{children}</span>;
}

// labelled: Name steht dabei; sonst nur Zeichen und Zahl (der Name erscheint beim Drüberfahren, siehe IconTips)
export function CombatStat({ kind, value, labelled = false, large = false }: { kind: CombatStatKind; value: React.ReactNode; labelled?: boolean; large?: boolean }) {
  const { label, Icon, color } = STATS[kind];
  return (
    <span data-tip={labelled ? undefined : label} className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-fg/10 ${large ? "gap-1.5 px-2.5 py-1" : "gap-1 px-2 py-0.5 text-xs"}`}>
      <Icon className={`${large ? "h-4 w-4" : "h-3.5 w-3.5"} shrink-0 ${color}`} strokeWidth={2} aria-hidden />
      <span className={labelled ? "text-fg-soft" : "sr-only"}>{label}</span>
      <span className={`tabular-nums text-fg ${large ? "font-serif text-2xl leading-none @4xl:text-xl" : "font-semibold"}`}>{value}</span>
    </span>
  );
}

// „Abwehr 101, Härte 10: getroffen, …“ aus den Szeneneinträgen: die beiden Werte als Plaketten
export function CombatOutcome({ text, arrow = true }: { text: string; arrow?: boolean }) {
  const match = text.match(/^(.*?)Abwehr (\d+)(?:, Härte (\d+))?: (.*)$/);
  if (!match) return <>{arrow && "→ "}{text}</>;
  const [, before, defense, hardness, after] = match;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 align-middle">
      {before.trim() && <span>{before.trim()}</span>}
      <CombatStat kind="abwehr" value={defense} labelled />
      {hardness && <CombatStat kind="haerte" value={hardness} labelled />}
      <span>→ {after}</span>
    </span>
  );
}
