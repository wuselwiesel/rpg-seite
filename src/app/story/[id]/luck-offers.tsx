"use client";

// Glückspunkt unter „Würfeln“: gegen den letzten Treffer oder für den letzten misslungenen Wurf (lib/luck-offer.ts)
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clover } from "lucide-react";
import { CONDITIONS_EVENT } from "@/lib/dice-conditions";
import type { LuckOffer } from "@/lib/luck-offer";
import { highlightEntries } from "@/lib/scene-quote";
import { rerollHit, rerollWithLuck } from "../actions";
import { useSceneBranches } from "./scene-branches";

export function LuckOffers({
  storyPostId,
  worldId,
  writerId,
  offer,
  dismissed,
  onDismiss,
}: {
  storyPostId: string;
  worldId: string;
  writerId: string;
  offer: LuckOffer;
  // Mit „Nein“ weggeklickte Angebote (Kennung des Eintrags)
  dismissed: ReadonlySet<string>;
  onDismiss: (entryId: string) => void;
}) {
  const router = useRouter();
  const { writeTo } = useSceneBranches();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const hit = offer.hit && !dismissed.has(offer.hit.entryId) ? offer.hit : null;
  const roll = offer.roll && !dismissed.has(offer.roll.entryId) ? offer.roll : null;
  if (!hit && !roll) return null;

  const run = (action: () => Promise<{ error: string | null; entryId?: string }>) =>
    start(async () => {
      setError(null);
      const res = await action();
      if (res.error) {
        setError(res.error);
        return;
      }
      window.dispatchEvent(new Event(CONDITIONS_EVENT));
      router.refresh();
      if (res.entryId) highlightEntries([res.entryId]);
    });

  const box = (key: string, question: string, hint: string, yes: string, onYes: () => void) => (
    <div key={key} role="group" aria-label={question} className="flex flex-col gap-2.5 rounded-xl border border-emerald-600/30 bg-emerald-500/10 p-3.5">
      <p className="flex items-start gap-2 text-sm text-fg">
        <Clover className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" strokeWidth={2} aria-hidden />
        <span>
          <span className="font-medium">{question}</span>
          <span className="block text-xs text-muted">
            {hint} Noch {offer.luck} {offer.luck === 1 ? "Glückspunkt" : "Glückspunkte"}.
          </span>
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onYes} disabled={pending} className="rounded-md bg-accent-strong px-3.5 py-1.5 text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50">
          {pending ? "Würfle..." : yes}
        </button>
        <button type="button" onClick={() => onDismiss(key)} disabled={pending} className="rounded-md px-3 py-1.5 text-sm text-muted transition hover:bg-surface hover:text-fg disabled:opacity-50">
          Nein
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-2">
      {hit &&
        box(hit.entryId, `${hit.attackerName} hat dich getroffen. Glückspunkt einsetzen?`, "Der Angriff wird neu gewürfelt, der niedrigere Wurf zählt.", "Ja, neu würfeln lassen", () => run(() => rerollHit(hit.entryId)))}
      {roll &&
        box(roll.entryId, `„${roll.label}“ ist misslungen. Glückspunkt einsetzen?`, "Du würfelst dieselbe Probe noch einmal.", "Ja, nochmal würfeln", () =>
          run(() =>
            rerollWithLuck(storyPostId, worldId, {
              characterId: writerId,
              label: roll.label,
              statName: roll.statName,
              value: roll.value,
              bonus: 0,
              die: roll.die,
              targetCharacterId: roll.targetCharacterId,
              special: roll.special,
              branchId: writeTo,
              luckMax: offer.luckMax,
            }),
          ),
        )}
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
