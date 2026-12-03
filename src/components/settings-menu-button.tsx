"use client";

import { Menu } from "lucide-react";
import { openSettingsSheet } from "./settings-sheet";

// ≡ (Handy) in der oberen Leiste: öffnet den Einstellungen-Bogen
export function SettingsMenuButton() {
  return (
    <button
      type="button"
      onClick={openSettingsSheet}
      aria-label="Einstellungen"
      data-tour="account-menu"
      className="flex h-9 w-9 items-center justify-center rounded-full text-fg-soft transition hover:bg-surface-2 hover:text-fg"
    >
      <Menu className="h-[18px] w-[18px]" strokeWidth={2} />
    </button>
  );
}
