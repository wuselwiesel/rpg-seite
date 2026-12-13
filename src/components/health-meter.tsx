import { Heart } from "lucide-react";
import { HEALTH_MAX, healthOf, KNOCKED_OUT, WOUND_LABELS, WOUNDED } from "@/lib/combat";

// Lebenskraft (Kampf): Herzen wie die Punkte der Magiekraft, abgeleitet aus „Verletzt“ und „Kampfunfähig“
export function HealthMeter({ conditions, label = true }: { conditions: { condition_id: string; level: string }[]; label?: boolean }) {
  const now = healthOf(conditions);
  const wound = conditions.find((c) => c.condition_id === WOUNDED)?.level;
  const state = conditions.some((c) => c.condition_id === KNOCKED_OUT) ? "kampfunfähig" : wound ? `Verletzt ${WOUND_LABELS[wound]?.toLowerCase() ?? wound}` : "unverletzt";
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted" role="group" aria-label={`Lebenskraft ${now} von ${HEALTH_MAX}, ${state}`}>
      {label && "Lebenskraft:"}
      <span className="inline-flex items-center gap-0.5" aria-hidden data-tip={`Lebenskraft ${now} von ${HEALTH_MAX} (${state})`}>
        {Array.from({ length: HEALTH_MAX }, (_, i) => (
          <Heart key={i} className={`h-3.5 w-3.5 ${i < now ? "fill-rose-500 text-rose-500" : "text-rose-500/40"}`} strokeWidth={2} />
        ))}
      </span>
      {label && (
        <span className={now <= 1 ? "font-medium text-red-600 dark:text-red-400" : "text-fg-soft"}>
          {now} von {HEALTH_MAX} · {state}
        </span>
      )}
    </span>
  );
}
