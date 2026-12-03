"use client";

import { Menu } from "lucide-react";
import { openSettingsSheet } from "./settings-sheet";

// ≡ (Handy): öffnet den Einstellungen-Bogen. tone „plain“: schlichter runder Knopf mit Rand; „bare“: wie die anderen Symbole der oberen Leiste
export function SettingsMenuButton({ className = "", tone = "plain" }: { className?: string; tone?: "plain" | "bare" }) {
  const look =
    tone === "plain"
        ? "h-9 w-9 border border-line bg-surface text-fg-soft active:scale-90 hover:bg-surface-2"
        : "h-9 w-9 text-fg-soft hover:bg-surface-2 hover:text-fg";
  return (
    <button
      type="button"
      onClick={openSettingsSheet}
      aria-label="Einstellungen"
      data-tour={tone === "bare" ? "account-menu" : undefined}
      className={`flex items-center justify-center rounded-full transition ${look} ${className}`}
    >
      <Menu className="h-[18px] w-[18px]" strokeWidth={2} />
    </button>
  );
}
