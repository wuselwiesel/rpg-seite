import { describe, expect, it } from "vitest";
import { holdUnsent, releaseUnsent, takeUnsent } from "./unsent";
import { guardSend, sendFailedMessage, withRetry } from "./send-error";

function memoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}

describe("unsent", () => {
  it("merkt Text vor und gibt ihn nach der Antwort wieder frei", () => {
    const store = memoryStore();
    const id = holdUnsent(store, "chat:1", "Hallo");
    expect(takeUnsent(store, "chat:1")).toEqual(["Hallo"]);
    // take hat den Speicher geleert
    expect(store.data.size).toBe(0);

    const id2 = holdUnsent(store, "chat:1", "Noch eins");
    releaseUnsent(store, "chat:1", id2);
    expect(takeUnsent(store, "chat:1")).toEqual([]);
    releaseUnsent(store, "chat:1", id); // unbekannte Kennung schadet nicht
  });

  it("hält mehrere Nachrichten in der richtigen Reihenfolge und trennt die Felder", () => {
    const store = memoryStore();
    holdUnsent(store, "a", "zweite", 2000);
    holdUnsent(store, "a", "erste", 1000);
    holdUnsent(store, "b", "andere", 1500);
    expect(takeUnsent(store, "a", 3000)).toEqual(["erste", "zweite"]);
    expect(takeUnsent(store, "b", 3000)).toEqual(["andere"]);
  });

  it("merkt leeren Text nicht vor und wirft sehr alten weg", () => {
    const store = memoryStore();
    expect(holdUnsent(store, "a", "   ")).toBe("");
    expect(store.data.size).toBe(0);
    holdUnsent(store, "a", "alt", 0);
    expect(takeUnsent(store, "a", 8 * 24 * 60 * 60 * 1000)).toEqual([]);
  });

  it("übersteht kaputte Einträge", () => {
    const store = memoryStore();
    store.setItem("unsent:a", "{kaputt");
    expect(takeUnsent(store, "a")).toEqual([]);
    store.setItem("unsent:a", JSON.stringify([{ id: 1 }, "x"]));
    expect(takeUnsent(store, "a")).toEqual([]);
  });
});

describe("guardSend", () => {
  it("gibt die Meldung des Servers weiter", async () => {
    expect(await guardSend(async () => "Nicht erlaubt")).toBe("Nicht erlaubt");
    expect(await guardSend(async () => null)).toBeNull();
  });

  it("macht aus einem Netzfehler eine Meldung statt eines Absturzes", async () => {
    const msg = await guardSend(async () => {
      throw new Error("fetch failed");
    });
    expect(msg).toBe(sendFailedMessage(true));
    expect(sendFailedMessage(false)).toContain("offline");
  });
});

describe("withRetry", () => {
  it("wiederholt einen Aufruf, der wirft, und liefert das erste Ergebnis", async () => {
    let n = 0;
    const result = await withRetry(
      async () => {
        n++;
        if (n < 3) throw new Error("Failed to fetch");
        return "ok";
      },
      { delayMs: 0 },
    );
    expect(result).toBe("ok");
    expect(n).toBe(3);
  });

  it("wiederholt eine Antwort mit Fehlermeldung nicht", async () => {
    let n = 0;
    const result = await withRetry(async () => (n++, "Zu viele Nachrichten"), { delayMs: 0 });
    expect(result).toBe("Zu viele Nachrichten");
    expect(n).toBe(1);
  });

  it("gibt nach allen Versuchen auf und bricht hängende Aufrufe ab", async () => {
    let n = 0;
    await expect(withRetry(() => (n++, new Promise<string>(() => {})), { attempts: 2, timeoutMs: 20, delayMs: 0 })).rejects.toThrow("timeout");
    expect(n).toBe(2);
  });

  it("guardSend mit retry meldet erst nach dem letzten Versuch", async () => {
    let n = 0;
    const msg = await guardSend(async () => { n++; throw new Error("x"); }, { retry: true });
    expect(msg).toContain("Dein Text ist gespeichert");
    expect(n).toBe(3);
  }, 15000);
});
