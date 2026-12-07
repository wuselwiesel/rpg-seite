"use client";

import { useCallback, useState, useTransition } from "react";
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
  // Aufgeklappt bei verborgenem Charakter: erst die Wahl (Ändern/Enttarnen), nach „Ändern“ das Formular
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState("");
  const [color, setColor] = useState<string>(MASK_COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Der Knopf steht ganz unten: Aufgeklapptes ins Bild holen (am Handy läge es sonst unter der Leiste)
  const bringIntoView = useCallback((el: HTMLDivElement | null) => el?.scrollIntoView({ block: "nearest", behavior: "smooth" }), []);

  function edit() {
    setLabel(mask?.label ?? "");
    setColor(mask?.color ?? MASK_COLORS[0]);
    setError(null);
    setEditing(true);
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

  // Nicht in startTransition: Die Rückfrage würde sonst erst nach dem Ende der Aktion erscheinen, auf das sie selbst wartet
  async function reveal() {
    if (!mask) return;
    const err = await confirmReveal(storyPostId, mask, characterName);
    setError(err);
    if (!err) {
      setOpen(false);
      router.refresh();
    }
  }

  const link = "rounded-full border border-line px-3 py-1 text-xs font-medium text-fg-soft transition hover:bg-surface-3 hover:text-fg disabled:opacity-50";
  const title = mask ? `Verborgen als ${mask.label}` : `${characterName} verbergen`;

  function toggle() {
    if (open) return setOpen(false);
    setError(null);
    if (mask) {
      setEditing(false);
      setOpen(true);
    } else edit();
  }

  return (
    <>
      {/* Nur das Zeichen; was es tut, steht beim Darüberfahren daneben und nach dem Antippen darunter */}
      <button type="button" onClick={toggle} aria-expanded={open} aria-label={title} className="group/mask ml-auto flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-muted transition hover:bg-surface-2 hover:text-fg">
        {mask ? (
          // Ist der Charakter verborgen, bleibt die Bezeichnung immer sichtbar, damit man nicht aus Versehen falsch schreibt
          <span className="mr-1.5 max-w-40 truncate text-xs font-semibold" style={{ color: mask.color }}>
            {mask.label}
          </span>
        ) : (
          <span aria-hidden className="max-w-0 overflow-hidden whitespace-nowrap text-xs opacity-0 transition-all duration-200 group-hover/mask:mr-1.5 group-hover/mask:max-w-60 group-hover/mask:opacity-100 group-focus-visible/mask:mr-1.5 group-focus-visible/mask:max-w-60 group-focus-visible/mask:opacity-100">
            {title}
          </span>
        )}
        <VenetianMask className="h-4 w-4 shrink-0" strokeWidth={2} style={mask ? { color: mask.color } : undefined} />
      </button>

      {open && mask && !editing && (
        <div ref={bringIntoView} className="order-last flex basis-full scroll-mb-28 flex-wrap items-center gap-2 rounded-xl bg-surface-2 p-3">
          <span className="mr-auto text-xs text-muted">
            {characterName} erscheint als <span className="font-semibold" style={{ color: mask.color }}>{mask.label}</span>
          </span>
          <button type="button" onClick={edit} disabled={pending} className={link}>
            Ändern
          </button>
          <button type="button" onClick={reveal} disabled={pending} className={link}>
            Enttarnen
          </button>
        </div>
      )}

      {open && editing && (
        <div ref={bringIntoView} className="order-last flex basis-full scroll-mb-28 flex-col gap-2 rounded-xl bg-surface-2 p-3">
          <p className="text-sm font-medium text-fg">{mask ? "Verborgenes Profil ändern" : `${characterName} verbergen`}</p>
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
      {error && <p role="alert" className="order-last basis-full text-xs text-red-600 dark:text-red-400">{error}</p>}
    </>
  );
}
