import { beforeEach, describe, expect, it } from "vitest";
import { countAfterReads, isChatRead, isLinkRead, keepCounts, mergeReads, newestAt, noteRead, recordRead, resetReadMarks, startCounts } from "./read-marks";

const at = "2026-12-05T14:00:00.123456+00:00";
const later = "2026-12-05T14:05:00+00:00";
const ok = async () => true;
const read = (createdAt: string, characterId?: string) => ({ kind: "account" as const, chatId: "c1", createdAt, characterId, links: ["/redaktion/chat/c1"] });

beforeEach(() => resetReadMarks());

describe("Lesemarken", () => {
  it("speichert einen Zeitpunkt knapp nach der Nachricht, unabhängig von der Uhr des Geräts", async () => {
    const saved: string[] = [];
    recordRead(read(at), async (upTo) => (saved.push(upTo), true));
    expect(saved).toEqual(["2026-12-05T14:00:00.124Z"]);
    expect(Date.parse(saved[0])).toBeGreaterThan(Date.parse(at));
  });

  it("gilt bis zur gelesenen Nachricht als gelesen, spätere bleiben neu", () => {
    recordRead(read(at), ok);
    expect(isChatRead("account", "c1", at)).toBe(true);
    expect(isChatRead("account", "c1", later)).toBe(false);
    expect(isChatRead("rp", "c1", at)).toBe(false);
    expect(isLinkRead("/redaktion/chat/c1", at)).toBe(true);
    expect(isLinkRead("/redaktion/chat/c1", later)).toBe(false);
  });

  it("speichert denselben Stand nur einmal, nach einem Fehlschlag aber erneut", async () => {
    let calls = 0;
    recordRead(read(at), async () => (calls++, false));
    await countAfterReads(ok);
    recordRead(read(at), async () => (calls++, true));
    await countAfterReads(ok);
    recordRead(read(at), async () => (calls++, true));
    expect(calls).toBe(2);
  });

  it("ergänzt die Lesezeitpunkte aus der Datenbank, ohne sie zurückzusetzen", () => {
    recordRead({ kind: "rp", chatId: "a", createdAt: at, links: [] }, ok);
    noteRead("rp", "b", at);
    const merged = mergeReads("rp", [{ chat_id: "b", last_read_at: later }]);
    expect(merged).toContainEqual({ chat_id: "a", last_read_at: "2026-12-05T14:00:00.124Z" });
    expect(merged).toContainEqual({ chat_id: "b", last_read_at: later });
  });

  it("zählt erst nach laufenden Speicherungen und neu, wenn währenddessen gelesen wurde", async () => {
    const order: string[] = [];
    recordRead(read(at), async () => {
      await Promise.resolve();
      order.push("gespeichert");
      return true;
    });
    let runs = 0;
    await countAfterReads(async () => {
      order.push("gezählt");
      if (++runs === 1) recordRead(read(later), ok);
    });
    expect(order).toEqual(["gespeichert", "gezählt", "gezählt"]);
  });

  it("beginnt neu eingebaute Zähler ohne gelesene Chats", () => {
    recordRead(read(at), ok);
    expect(startCounts("k", "account", { c1: 2, c2: 1 })).toEqual({ c2: 1 });
    keepCounts("k", { c3: 4, c1: 1 });
    recordRead(read(later), ok);
    expect(startCounts("k", "account", { c1: 2 })).toEqual({ c3: 4 });
  });

  it("nimmt nur bestätigte, passende Nachrichten als Lesestand", () => {
    const messages = [
      { created_at: at, who: "du" },
      { created_at: later, who: "ich" },
      { created_at: "2027-01-01T00:00:00Z", who: "du", pending: true },
    ];
    expect(newestAt(messages, (m) => m.who === "du")).toBe(at);
    expect(newestAt(messages, () => true)).toBe(later);
    expect(newestAt([], () => true)).toBeNull();
  });
});
