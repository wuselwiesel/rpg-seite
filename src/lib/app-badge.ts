// Rote Zahl am App-Symbol (Dock bzw. Home-Bildschirm): in wie vielen Szenen du dran bist
type BadgeNavigator = {
  setAppBadge?: (count: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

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
