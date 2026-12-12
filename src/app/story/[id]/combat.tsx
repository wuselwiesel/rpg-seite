"use client";

// Kampf in der Szene (lib/combat.ts): Stand eines Angriffs und die Knöpfe „Glückspunkt“, „Rückzug“ und „Treffen lassen“ am Angriffseintrag
import { createContext, useContext, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clover, Footprints, Swords } from "lucide-react";
import { canForceHit, FORCE_HIT_ENTRIES, FORCE_HIT_HOURS, STATUS_LABELS, type CombatAttack } from "@/lib/combat";
import { CONDITIONS_EVENT } from "@/lib/dice-conditions";
import { forceCombatHit, getHitLuck, rerollHit, retreatFromCombat } from "../actions";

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
  const [error, setError] = useState<string | null>(null);
  const [luck, setLuck] = useState(0);
  const attack = attacks[entryId];
  // Glückspunkt nur gegen den letzten Treffer auf einen eigenen Charakter
  const luckOffer =
    !!attack?.luckOpen && mine.includes(attack.targetId) && !Object.values(attacks).some((a) => a.targetId === attack.targetId && a.status === "hit" && a.createdAt > attack.createdAt);
  useEffect(() => {
    if (!luckOffer) return;
    let cancelled = false;
    void getHitLuck(entryId).then((left) => {
      if (!cancelled) setLuck(left);
    });
    return () => {
      cancelled = true;
    };
  }, [luckOffer, entryId, attacks]);
  if (!attack) return null;
  const isTarget = mine.includes(attack.targetId);
  const isAttacker = mine.includes(attack.attackerId);
  // Nur bei Angriffen aus der Zeit vor der festen Abwehr (oder wenn das Eintragen scheiterte)
  const open = attack.status === "open";
  const all = Object.values(attacks);
  // Rückzug nur am neuesten Angriff, an dem ein eigener Charakter beteiligt ist
  const newestMine = all.filter((a) => mine.includes(a.targetId) || mine.includes(a.attackerId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const canRetreat = !attack.over && attack.status !== "void" && newestMine?.entryId === entryId;

  const run = (action: () => Promise<{ error: string | null }>) =>
    start(async () => {
      setError(null);
      const res = await action();
      if (res.error) {
        setError(res.error);
        return;
      }
      window.dispatchEvent(new Event(CONDITIONS_EVENT));
      router.refresh();
    });

  return (
    <div className="flex basis-full flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${TONE[attack.status]}`}>
          <Swords className="h-3 w-3" strokeWidth={2.25} aria-hidden />
          {STATUS_LABELS[attack.status]}
        </span>
        {luckOffer && luck > 0 && (
          <button type="button" onClick={() => run(() => rerollHit(entryId))} disabled={pending} className={`${button} border-emerald-600/40`} title="Der Angriff wird neu gewürfelt, der niedrigere Wurf zählt.">
            <Clover className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={2} aria-hidden />
            Glückspunkt: neu würfeln lassen ({luck} übrig)
          </button>
        )}
        {open && isAttacker && !isTarget && canForceHit(attack.createdAt, attack.laterEntries) && (
          <button type="button" onClick={() => run(() => forceCombatHit(entryId))} disabled={pending} className={button}>
            <Swords className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            Treffen lassen
          </button>
        )}
        {canRetreat && (
          <button type="button" onClick={() => run(() => retreatFromCombat(entryId))} disabled={pending} className={button}>
            <Footprints className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            Rückzug
          </button>
        )}
        {open && isAttacker && !isTarget && !canForceHit(attack.createdAt, attack.laterEntries) && (
          <span className="text-xs text-muted">
            Nach {FORCE_HIT_HOURS} Stunden oder {FORCE_HIT_ENTRIES} Beiträgen kannst du treffen lassen.
          </span>
        )}
      </div>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
