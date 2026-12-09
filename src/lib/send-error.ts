// Meldung, wenn das Senden gar nicht erst beim Server ankam oder die Antwort ausblieb (Netz weg, Server gerade nicht erreichbar).
// Der Text bleibt in jedem Fall erhalten: im Schreibfeld und im Browser-Speicher.
export function sendFailedMessage(online: boolean = !(typeof navigator !== "undefined" && navigator.onLine === false)): string {
  return online
    ? "Der Server antwortet gerade nicht. Dein Text ist gespeichert, versuch es gleich noch einmal."
    : "Du bist gerade offline. Dein Text ist gespeichert, sende ihn, sobald das Netz wieder da ist.";
}

// Führt einen Sende-Aufruf aus, der eine Fehlermeldung (oder null) liefert. Wirft der Aufruf selbst (Netzfehler),
// kommt statt eines Absturzes dieselbe Art Meldung zurück.
// `retry`: nur für Aufrufe, die man gefahrlos wiederholen kann (die Nachricht hat eine feste Kennung, ein zweites Eintreffen wird vom Server erkannt).
export async function guardSend(call: () => Promise<string | null>, options: { retry?: boolean } = {}): Promise<string | null> {
  try {
    return await (options.retry ? withRetry(call) : call());
  } catch {
    return sendFailedMessage();
  }
}

export const SEND_TIMEOUT_MS = 20000;

// Wiederholt einen Aufruf, der wirft (Netz kurz weg) oder gar nicht antwortet (hängt), bis zu `attempts`-mal mit wachsender Pause.
// Eine Antwort des Servers, auch eine Fehlermeldung als Text, zählt als Ergebnis und wird nicht wiederholt.
export async function withRetry<T>(call: () => Promise<T>, { attempts = 3, timeoutMs = SEND_TIMEOUT_MS, delayMs = 1500 }: { attempts?: number; timeoutMs?: number; delayMs?: number } = {}): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, delayMs * i));
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([call(), new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("timeout")), timeoutMs)))]);
    } catch (e) {
      last = e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw last;
}
