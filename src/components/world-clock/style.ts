import { Libre_Bodoni } from "next/font/google";

// Gemeinsames Aussehen von Uhr, Kalender, Mond und Wetter. Nur Farben der gewählten Palette (globals.css),
// damit alles in jeder Farbvariante, hell wie dunkel, zur App passt.
export const bodoni = Libre_Bodoni({ subsets: ["latin"], weight: ["500", "700"], preload: false });

export const SHEET = "bg-surface text-fg-soft";
export const SHEET_SHADOW = "border border-line shadow-[0_10px_26px_color-mix(in_srgb,var(--fg)_8%,transparent)] dark:shadow-[0_10px_26px_rgba(0,0,0,0.35)]";
export const HEADING = "text-fg";
// Heute bzw. ausgefüllt
export const SOLID = "bg-accent text-surface";
// An diesem Tag ist etwas bzw. ausgewählt
export const TINT = "bg-accent/20 text-fg";
export const QUIET = "text-muted transition hover:text-fg";
export const QUIET_LINK = `min-h-10 px-1 text-sm underline underline-offset-4 ${QUIET}`;
export const ICON_BUTTON = `flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${QUIET}`;
export const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
