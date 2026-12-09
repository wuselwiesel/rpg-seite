// Welt und Charakter stehen in Cookies, die für den ganzen Browser gelten (alle Tabs und das Fenster der installierten App).
// Wechselt man in einem Tab, zeigt ein anderer, noch offener Tab beim nächsten Seitenwechsel plötzlich die andere Welt, bei vertauschter Kopfzeile.
// Der Tab, in dem man gerade arbeitet, soll aber seine eigene Auswahl behalten: Beim Zurückkehren in den Tab wird das Cookie wieder auf das gesetzt, was er zeigt.

export const WORLD_COOKIE = "active_world_id";
export const CHARACTER_COOKIE = "active_character_id";

export function readCookie(cookieString: string, name: string): string | null {
  const hit = cookieString.split("; ").find((c) => c.startsWith(`${name}=`));
  if (!hit) return null;
  try {
    return decodeURIComponent(hit.slice(name.length + 1));
  } catch {
    return hit.slice(name.length + 1);
  }
}

// Welche Cookies weichen von dem ab, was der Tab zeigt? Fehlt ein Cookie, gilt das als Abweichung; wird nichts gezeigt, bleibt das Cookie unberührt.
export function selectionMismatch(cookieString: string, shown: { worldId: string | null; characterId: string | null }): { world?: string; character?: string } {
  const out: { world?: string; character?: string } = {};
  if (shown.worldId && readCookie(cookieString, WORLD_COOKIE) !== shown.worldId) out.world = shown.worldId;
  if (shown.characterId && readCookie(cookieString, CHARACTER_COOKIE) !== shown.characterId) out.character = shown.characterId;
  return out;
}
