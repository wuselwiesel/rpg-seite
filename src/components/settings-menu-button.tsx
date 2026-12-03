"use client";

import { Menu } from "lucide-react";
import { openSettingsSheet } from "./settings-sheet";

// ≡ (Handy): öffnet den Einstellungen-Bogen. tone „hero“: im eigenen Profil auf dem Titelbild (dunkel getönt); „plain“: schlichter runder Knopf mit Rand; „bare“: wie die anderen Symbole der oberen Leiste
export function SettingsMenuButton({ className = "", tone = "hero" }: { className?: string; tone?: "hero" | "plain" | "bare" }) {
  const look =
    tone === "hero"
      ? "h-10 w-10 bg-black/35 text-white backdrop-blur-sm hover:bg-black/50"
      : tone === "plain"
        ? "h-9 w-9 border border-line bg-surface text-fg-soft active:scale-90 hover:bg-surface-2"
        : "h-9 w-9 text-fg-soft hover:bg-surface-2 hover:text-fg";
  return (
    <button
      type="button"
      onClick={openSettingsSheet}
      aria-label="Einstellungen"
      data-tour={tone === "hero" ? "account-menu" : undefined}
      className={`flex items-center justify-center rounded-full transition ${look} ${className}`}
    >
      <Menu className={tone === "hero" ? "h-5 w-5" : "h-[18px] w-[18px]"} strokeWidth={2} />
    </button>
  );
}
