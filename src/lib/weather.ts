// Wetter einer Szene: acht Arten mit Zeichnung (Pfad in einem 64er-Raster, nur Linien).

const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const CLOUD = "M20 46a10 10 0 0 1-1-20 14 14 0 0 1 27-2 11 11 0 0 1 0 22z";
const CLOUD_UP = "M20 38a10 10 0 0 1-1-20 14 14 0 0 1 27-2 11 11 0 0 1 0 22z";

export const WEATHER = [
  { id: "klar", name: "Klar", d: `${circle(32, 32, 12)}M32 7v7M32 50v7M7 32h7M50 32h7M14 14l5 5M45 45l5 5M50 14l-5 5M19 45l-5 5` },
  { id: "leicht", name: "Leicht bewölkt", d: `${circle(23, 21, 8)}M23 5v4M7 21h4M12 10l3 3M34 10l-3 3M25 53a8 8 0 0 1-1-16 12 12 0 0 1 23-1 9 9 0 0 1-1 17z` },
  { id: "wolken", name: "Bewölkt", d: CLOUD },
  { id: "regen", name: "Regen", d: `${CLOUD_UP}M22 46l-4 10M34 46l-4 10M46 46l-4 10` },
  { id: "gewitter", name: "Gewitter", d: `${CLOUD_UP}M34 40l-8 11h9l-6 11` },
  { id: "schnee", name: "Schnee", d: `${CLOUD_UP}${circle(21, 48, 1.5)}${circle(33, 55, 1.5)}${circle(44, 47, 1.5)}${circle(22, 59, 1.5)}${circle(45, 58, 1.5)}` },
  { id: "nebel", name: "Nebel", d: "M14 20h36M8 30h42M16 40h42M10 50h34" },
  { id: "sturm", name: "Sturm", d: "M7 24h30a7 7 0 1 0-7-7M7 34h42a7 7 0 1 1-7 7M7 44h20a6 6 0 1 1-6 6" },
] as const;

export type WeatherId = (typeof WEATHER)[number]["id"];

// Klarer Himmel bei Nacht: Sterne statt Sonne
const STARS = "M22 12l3 9 9 3-9 3-3 9-3-9-9-3 9-3zM45 33l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM47 11v8M43 15h8";

export const weatherById = (id: string | null | undefined) => WEATHER.find((w) => w.id === id) ?? null;

export function weatherPath(id: string, minute: number): string {
  const found = weatherById(id);
  if (!found) return "";
  const night = minute < 6 * 60 || minute >= 20 * 60;
  return found.id === "klar" && night ? STARS : found.d;
}

export const MIN_TEMPERATURE = -90;
export const MAX_TEMPERATURE = 70;

// „-3“ → -3; leer → null; Unsinn → undefined
export function parseTemperature(raw: unknown): number | null | undefined {
  const text = String(raw ?? "").trim().replace(",", ".").replace("−", "-");
  if (!text) return null;
  const n = Math.round(Number(text));
  return Number.isFinite(n) && n >= MIN_TEMPERATURE && n <= MAX_TEMPERATURE ? n : undefined;
}

export const formatTemperature = (t: number) => `${t < 0 ? "−" : ""}${Math.abs(t)}°`;
