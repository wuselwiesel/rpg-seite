// Zustände als Zeichen: die Farbe zeigt die Art, Punkte die Stärke, der Name erscheint beim Drüberfahren (IconTips).
import {
  Angry, Bandage, BatteryLow, Brain, Cannabis, Coffee, CloudLightning, Droplet, Flame, Ghost, HeartCrack, HeartPulse, Hexagon, Moon, PawPrint, Shuffle, Skull, Snowflake, Sun, Thermometer, TrendingDown, TriangleAlert, Wine, Zap, type LucideIcon,
} from "lucide-react";
import { CONDITION_LEVELS, DICE_CONDITIONS } from "@/lib/dice-conditions";

const ICONS: Record<string, LucideIcon> = {
  betrunken: Wine,
  high: Cannabis,
  verletzt: Bandage,
  erschoepft: BatteryLow,
  krank: Thermometer,
  verkatert: Coffee,
  vergiftet: Skull,
  kampfunfaehig: HeartCrack,
  unterkuehlt: Snowflake,
  ausnahmezustand: CloudLightning,
  panik: HeartPulse,
  wut: Angry,
  schock: TriangleAlert,
  erregung: Flame,
  verliebt: Shuffle,
  blutdurst: Droplet,
  vollmond: Moon,
  verflucht: Ghost,
  manipuliert: Brain,
  geschwaecht: TrendingDown,
  wolfsgestalt: PawPrint,
  rune: Hexagon,
  adrenalin: Zap,
  ausgeruht: Sun,
};

const GROUP_COLORS: Record<string, string> = {
  Rausch: "text-violet-600 dark:text-violet-400",
  Körper: "text-rose-600 dark:text-rose-400",
  "Kopf und Gefühle": "text-amber-600 dark:text-amber-400",
  Übernatürlich: "text-sky-600 dark:text-sky-400",
  Vorteil: "text-emerald-600 dark:text-emerald-400",
};

export function ConditionIcon({ id, className = "h-4 w-4" }: { id: string; className?: string }) {
  const Icon = ICONS[id];
  const group = DICE_CONDITIONS.find((c) => c.id === id)?.group ?? "";
  return Icon ? <Icon className={`${className} shrink-0 ${GROUP_COLORS[group] ?? "text-muted"}`} strokeWidth={2} aria-hidden /> : null;
}

// Stärke 1 bis 4
export function LevelDots({ step }: { step: number }) {
  return (
    <span className="inline-flex gap-0.5 text-fg-soft" aria-hidden>
      {CONDITION_LEVELS.map((l, i) => (
        <span key={l.id} className={`h-1 w-1 rounded-full bg-current ${i < step ? "" : "opacity-25"}`} />
      ))}
    </span>
  );
}
