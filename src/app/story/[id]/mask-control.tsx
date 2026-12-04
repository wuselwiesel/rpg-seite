"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { VenetianMask } from "lucide-react";
import { confirmDialog } from "@/components/confirm-dialog";
import { MASK_COLORS, type OwnMask } from "@/lib/scene-mask";
import { revealSceneMask, saveSceneMask } from "../actions";
import { useSceneMasks } from "./scene-masks";

export async function confirmReveal(storyPostId: string, mask: OwnMask, characterName: string): Promise<string | null> {
  const ok = await confirmDialog({
    message: `„${mask.label}“ enttarnen? Danach sehen alle bei jeder verborgenen Nachricht dieser Szene, dass es ${characterName} war. Das lässt sich nicht zurücknehmen.`,
    confirmLabel: "Enttarnen",
    danger: false,
  });
  return ok ? revealSceneMask(storyPostId, mask.id) : null;
}

// Beim Schreiben: den gewählten Charakter in dieser Szene verbergen (Bezeichnung und Farbe), ändern oder enttarnen
export function MaskControl({ storyPostId, characterId, characterName, mask }: { storyPostId: string; characterId: string; characterName: string; mask: OwnMask | null }) {
  const router = useRouter();
  const { rememberOwn } = useSceneMasks();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [color, setColor] = useState<string>(MASK_COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function edit() {
    setLabel(mask?.label ?? "");
    setColor(mask?.color ?? MASK_COLORS[0]);
    setError(null);
    setOpen(true);
  }

  function save() {
    if (!label.trim()) return setError("Bitte eine Bezeichnung eingeben.");
    startTransition(async () => {
      const result = await saveSceneMask(storyPostId, characterId, label, color);
      if ("error" in result) return setError(result.error);
      setError(null);
      rememberOwn({ id: result.id, label: label.trim(), color, characterId });
      setOpen(false);
      router.refresh();
    });
  }

  function reveal() {
    if (!mask) return;
    startTransition(async () => {
      const err = await confirmReveal(storyPostId, mask, characterName);
      setError(err);
      if (!err) router.refresh();
    });
  }

  const link = "rounded-full border border-line px-3 py-1 text-xs font-medium text-fg-soft transition hover:bg-surface-3 hover:text-fg disabled:opacity-50";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {mask ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-xs text-muted">
              <VenetianMask className="h-3.5 w-3.5" strokeWidth={2} style={{ color: mask.color }} />
              Verborgen als <span className="font-semibold" style={{ color: mask.color }}>{mask.label}</span>
            </span>
            <button type="button" onClick={edit} disabled={pending} className={link}>
              Ändern
            </button>
            <button type="button" onClick={reveal} disabled={pending} className={link}>
              Enttarnen
            </button>
          </>
        ) : (
          <button type="button" onClick={open ? () => setOpen(false) : edit} aria-expanded={open} className={`inline-flex items-center gap-1.5 ${link}`}>
            <VenetianMask className="h-3.5 w-3.5" strokeWidth={2} />
            {characterName} verbergen
          </button>
        )}
      </div>

      {open && (
        <div className="flex flex-col gap-2 rounded-xl bg-surface-2 p-3">
          <label className="flex flex-col gap-1 text-sm text-fg-soft">
            Bezeichnung, die alle sehen
            <input
              type="text"
              value={label}
              maxLength={40}
              autoFocus
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  save();
                }
              }}
              placeholder="z. B. Unbekannte Gestalt"
              className="rounded-md border border-line bg-surface px-3 py-2 text-base text-fg outline-none focus:border-accent sm:text-sm"
            />
          </label>
          <div role="radiogroup" aria-label="Farbe" className="flex flex-wrap gap-2">
            {MASK_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={`Farbe ${c}`}
                onClick={() => setColor(c)}
                className={`h-7 w-7 rounded-full transition ${color === c ? "ring-2 ring-fg ring-offset-2 ring-offset-surface-2" : ""}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <p className="text-xs text-muted">
            Nachrichten und Würfe von {characterName} erscheinen ab jetzt ohne Bild und Namen. Was schon da steht, bleibt, wie es ist. Enttarnen kannst nur du.
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={pending} className="rounded-md bg-accent-strong px-3 py-1.5 text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50">
              {pending ? "Speichert..." : mask ? "Speichern" : "Verbergen"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-md px-3 py-1.5 text-sm text-muted hover:text-fg">
              Abbrechen
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
