// Rote Zahl am App-Symbol (Dock bzw. Home-Bildschirm): in wie vielen Szenen du dran bist
type BadgeNavigator = {
  setAppBadge?: (count: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

// Nach dem Lesen (Glocke geöffnet, Chat gelesen): Zahl am App-Symbol gleich neu holen statt erst nach einer Minute
export const BADGE_REFRESH_EVENT = "wortwinkel:app-badge";
export function requestAppBadgeRefresh() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(BADGE_REFRESH_EVENT));
}

export async function refreshAppBadge(nav: BadgeNavigator, fetchFn: typeof fetch = fetch): Promise<void> {
  if (!nav.setAppBadge || !nav.clearAppBadge) return;
  try {
    const response = await fetchFn("/api/badge", { cache: "no-store" });
    // Weitergeleitet heißt: nicht (mehr) angemeldet
    if (response.redirected || response.status === 401) return await nav.clearAppBadge();
    if (!response.ok) return;
    const count = Number(((await response.json()) as { count?: unknown }).count) || 0;
    await (count > 0 ? nav.setAppBadge(count) : nav.clearAppBadge());
  } catch {
    /* Offline: die alte Zahl stehen lassen */
  }
}

// Summe der Zähler je Chat; mit only nur diese Chats (z. B. ohne archivierte)
export function sumCounts(counts: Record<string, number>, only?: Set<string>): number {
  return Object.entries(counts).reduce((sum, [id, n]) => (only && !only.has(id) ? sum : sum + n), 0);
}
