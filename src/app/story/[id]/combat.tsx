"use client";

// Kampf in der Szene (lib/combat.ts): Stand eines Angriffs und die Knöpfe „Abwehren“, „Rückzug“ und „Treffen lassen“ am Angriffseintrag
import { createContext, useContext, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Footprints, Shield, Swords } from "lucide-react";
import { canForceHit, FORCE_HIT_ENTRIES, FORCE_HIT_HOURS, STATUS_LABELS, type CombatAttack } from "@/lib/combat";
import { CONDITIONS_EVENT } from "@/lib/dice-conditions";
import { defendAttack, forceCombatHit, getDefenseOptions, retreatFromCombat, type DefenseOption } from "../actions";

type Value = { attacks: Record<string, CombatAttack>; mine: string[] };
const Context = createContext<Value>({ attacks: {}, mine: [] });

export function CombatProvider({ attacks, mine, children }: { attacks: CombatAttack[]; mine: string[]; children: React.ReactNode }) {
  const byId = Object.fromEntries(attacks.map((a) => [a.entryId, a]));
  return <Context.Provider value={{ attacks: byId, mine }}>{children}</Context.Provider>;
}

const TONE: Record<CombatAttack["status"], string> = {
  open: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  blocked: "bg-green-500/15 text-green-700 dark:text-green-400",
  hit: "bg-red-500/15 text-red-700 dark:text-red-400",
  void: "bg-surface-2 text-muted",
};

const button = "inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-xs font-medium text-fg transition hover:bg-surface-2 disabled:opacity-50";

export function CombatBar({ entryId }: { entryId: string }) {
  const { attacks, mine } = useContext(Context);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [options, setOptions] = useState<DefenseOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const attack = attacks[entryId];
  if (!attack) return null;
  const isTarget = mine.includes(attack.targetId);
  const isAttacker = mine.includes(attack.attackerId);
  const open = attack.status === "open";

  const run = (action: () => Promise<{ error: string | null }>) =>
    start(async () => {
      setError(null);
      const res = await action();
      if (res.error) {
        setError(res.error);
        return;
      }
      setOptions(null);
      window.dispatchEvent(new Event(CONDITIONS_EVENT));
      router.refresh();
    });

  const openDefense = () =>
    start(async () => {
      setError(null);
      const res = await getDefenseOptions(entryId);
      if (res.error) setError(res.error);
      else setOptions(res.options);
    });

  return (
    <div className="flex basis-full flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${TONE[attack.status]}`}>
          <Swords className="h-3 w-3" strokeWidth={2.25} aria-hidden />
          {STATUS_LABELS[attack.status]}
        </span>
        {open && isTarget && !options && (
          <button type="button" onClick={openDefense} disabled={pending} className={`${button} border-accent/50`}>
            <Shield className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            Abwehren
          </button>
        )}
        {open && isAttacker && !isTarget && canForceHit(attack.createdAt, attack.laterEntries) && (
          <button type="button" onClick={() => run(() => forceCombatHit(entryId))} disabled={pending} className={button}>
            <Swords className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            Treffen lassen
          </button>
        )}
        {open && (isTarget || isAttacker) && (
          <button type="button" onClick={() => run(() => retreatFromCombat(entryId))} disabled={pending} className={button}>
            <Footprints className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            Rückzug
          </button>
        )}
        {open && isAttacker && !isTarget && !canForceHit(attack.createdAt, attack.laterEntries) && (
          <span className="text-xs text-muted">
            Antwortet niemand, kannst du nach {FORCE_HIT_HOURS} Stunden oder {FORCE_HIT_ENTRIES} Beiträgen treffen lassen.
          </span>
        )}
      </div>
      {options && open && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface-2/60 p-2">
          <p className="text-xs text-muted">Wie wehrst du dich gegen „{attack.talent}“?</p>
          <div className="grid gap-1.5 sm:grid-cols-3">
            {options.map((o) => (
              <button
                key={o.id}
                type="button"
                title={o.hint}
                disabled={pending || o.value === null}
                onClick={() => run(() => defendAttack(entryId, o.id))}
                className="flex flex-col items-start rounded-md border border-line bg-surface px-2.5 py-1.5 text-left transition hover:border-accent disabled:opacity-50"
              >
                <span className="flex w-full items-baseline justify-between gap-2 text-sm font-medium text-fg">
                  {o.label}
                  <span className="tabular-nums text-fg-soft">{o.value ?? "–"}</span>
                </span>
                <span className="text-xs text-muted">{o.value === null ? "Fehlt im Bogen" : o.hint}</span>
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setOptions(null)} className="self-start px-1 text-xs text-muted hover:text-fg">
            Abbrechen
          </button>
        </div>
      )}
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
