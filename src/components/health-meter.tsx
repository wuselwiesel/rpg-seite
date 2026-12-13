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

// Charakterbild mit Ring aus fünf Teilen: so viel Lebenskraft ist noch da
export function HealthRing({ conditions, children }: { conditions: { condition_id: string; level: string }[] | null; children: React.ReactNode }) {
  const now = conditions ? healthOf(conditions) : 0;
  return (
    <span className="relative flex h-11 w-11 shrink-0 items-center justify-center">
      {conditions && (
        <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90" aria-hidden>
          {Array.from({ length: HEALTH_MAX }, (_, i) => (
            <circle key={i} cx="22" cy="22" r="20" fill="none" strokeWidth="3" strokeDasharray="22.1 103.6" transform={`rotate(${i * 72} 22 22)`} className={i < now ? "stroke-rose-500" : "stroke-fg/15"} />
          ))}
        </svg>
      )}
      {children}
    </span>
  );
}
