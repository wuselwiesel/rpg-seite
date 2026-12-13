// Chat-Konversationen sollen auf Mobilgeräten den vollen Bildschirm nutzen
// (eigener Zurück-Link im Chat selbst) statt zusätzlich die globale
// Navigation (Topbar + Tabbar) einzublenden.
export function isImmersiveChatPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return /^\/(?:chats|redaktion\/chat)\/(?!new(?:\/|$))[^/]+/.test(pathname);
}

// Eine einzelne Szene: dort ist die Seitenleiste am Computer nur eine schmale Zeichenleiste (Platz für den Spieltisch)
export function isScenePath(pathname: string | null): boolean {
  return !!pathname && /^\/story\/[0-9a-f]{8}-[0-9a-f-]{27}$/.test(pathname);
}
