import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { BADGE_REFRESH_EVENT, refreshAppBadge, requestAppBadgeRefresh, sumCounts } from "./app-badge";

const nav = () => ({ setAppBadge: vi.fn(async () => {}), clearAppBadge: vi.fn(async () => {}) });
const answer = (body: unknown, extra: Partial<Response> = {}) =>
  vi.fn(async () => ({ ok: true, status: 200, redirected: false, json: async () => body, ...extra }) as Response);

describe("Zahl am App-Symbol", () => {
  it("zählt die Chat-Zähler zusammen, auf Wunsch nur offene Chats", () => {
    expect(sumCounts({})).toBe(0);
    expect(sumCounts({ a: 2, b: 3 })).toBe(5);
    expect(sumCounts({ a: 2, b: 3 }, new Set(["b"]))).toBe(3);
  });

  it("meldet nach dem Lesen, dass die Zahl neu geholt werden soll", () => {
    const listener = vi.fn();
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    target.addEventListener(BADGE_REFRESH_EVENT, listener);
    requestAppBadgeRefresh();
    expect(listener).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("zeigt die Zahl und räumt sie bei null weg", async () => {
    const n = nav();
    await refreshAppBadge(n, answer({ count: 3 }));
    expect(n.setAppBadge).toHaveBeenCalledWith(3);
    await refreshAppBadge(n, answer({ count: 0 }));
    expect(n.clearAppBadge).toHaveBeenCalledTimes(1);
  });

  it("räumt sie weg, wenn niemand angemeldet ist, und lässt sie bei Fehlern stehen", async () => {
    const n = nav();
    await refreshAppBadge(n, answer(null, { redirected: true }));
    expect(n.clearAppBadge).toHaveBeenCalledTimes(1);
    await refreshAppBadge(n, answer(null, { ok: false, status: 500 }));
    await refreshAppBadge(n, vi.fn(async () => Promise.reject(new Error("offline"))));
    expect(n.clearAppBadge).toHaveBeenCalledTimes(1);
    expect(n.setAppBadge).not.toHaveBeenCalled();
  });

  it("setzt der Service Worker beim Eintreffen einer Push-Meldung", async () => {
    const handlers: Record<string, (event: unknown) => void> = {};
    const n = nav();
    const showNotification = vi.fn(async () => {});
    const self = {
      addEventListener: (name: string, handler: (event: unknown) => void) => {
        if (name === "push") handlers[name] = handler;
      },
      navigator: n,
      registration: { showNotification },
    };
    runInNewContext(readFileSync("public/sw.js", "utf8"), { self, fetch: answer({ count: 2 }) });
    let done: Promise<unknown> = Promise.resolve();
    handlers.push({ data: { json: () => ({ title: "Lyra", body: "wartet auf dich" }) }, waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
    expect(showNotification).toHaveBeenCalled();
    expect(n.setAppBadge).toHaveBeenCalledWith(2);
  });
});
