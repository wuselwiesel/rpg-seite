// Abfrage nebenbei, ohne die Warteschlange der Serveraktionen zu belegen (app/api/hintergrund)
import type { Reads } from "@/app/api/hintergrund/route";

export async function backgroundRead<K extends keyof Reads>(name: K, ...args: Parameters<Reads[K]>): Promise<Awaited<ReturnType<Reads[K]>>> {
  const res = await fetch("/api/hintergrund", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, args }) });
  if (!res.ok) throw new Error(`Abfrage ${name}: ${res.status}`);
  return res.json();
}
