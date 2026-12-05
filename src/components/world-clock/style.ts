import { Libre_Bodoni } from "next/font/google";

// Gemeinsames Aussehen von Uhr, Kalender, Mond und Wetter
export const bodoni = Libre_Bodoni({ subsets: ["latin"], weight: ["500", "700"], preload: false });

export const SHEET = "bg-white text-[#6E474C] dark:bg-[#272030] dark:text-[#EAD7D9]";
export const SHEET_SHADOW = "shadow-[0_12px_30px_rgba(74,47,51,0.12)] dark:shadow-[0_12px_30px_rgba(0,0,0,0.35)]";
export const HEADING = "text-[#4A2F33] dark:text-[#F6ECEE]";
// Heute bzw. ausgefüllt
export const SOLID = "bg-[#6E474C] text-white dark:bg-[#EAD7D9] dark:text-[#272030]";
// An diesem Tag ist etwas
export const ROSE = "bg-[#EADEDE] dark:bg-[#4A394F]";
export const QUIET = "text-[#8A6A70] transition hover:text-[#4A2F33] dark:text-[#BBA7B4] dark:hover:text-white";
export const QUIET_LINK = `min-h-10 px-1 text-sm underline underline-offset-4 ${QUIET}`;
export const ICON_BUTTON = `flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${QUIET}`;
export const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B07F86]";
