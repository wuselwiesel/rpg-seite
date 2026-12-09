// Meldung, wenn das Senden gar nicht erst beim Server ankam oder die Antwort ausblieb (Netz weg, Server gerade nicht erreichbar).
// Der Text bleibt in jedem Fall erhalten: im Schreibfeld und im Browser-Speicher.
export function sendFailedMessage(online: boolean = !(typeof navigator !== "undefined" && navigator.onLine === false)): string {
  return online
    ? "Der Server antwortet gerade nicht. Dein Text ist gespeichert, versuch es gleich noch einmal."
    : "Du bist gerade offline. Dein Text ist gespeichert, sende ihn, sobald das Netz wieder da ist.";
}

// Führt einen Sende-Aufruf aus, der eine Fehlermeldung (oder null) liefert. Wirft der Aufruf selbst (Netzfehler),
// kommt statt eines Absturzes dieselbe Art Meldung zurück.
export async function guardSend(call: () => Promise<string | null>): Promise<string | null> {
  try {
    return await call();
  } catch {
    return sendFailedMessage();
  }
}
