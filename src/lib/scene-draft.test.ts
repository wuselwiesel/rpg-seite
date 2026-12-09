import { describe, expect, it } from "vitest";
import { mergeSceneDrafts, recoverUnsentScene, sceneUnsentKey, sceneUnsentValue } from "./scene-draft";
import { holdUnsent } from "./unsent";

function store(init: Record<string, string>) {
  const map = new Map(Object.entries(init));
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    all: () => Object.fromEntries(map),
  };
}

const draft = (content: string) => JSON.stringify({ content });

describe("mergeSceneDrafts", () => {
  it("führt alte Entwürfe je Charakter zusammen und lässt andere Szenen in Ruhe", () => {
    const s = store({
      "draft:entry:a:lyra": draft("<p>Lyra</p>"),
      "draft:entry:a:narrator": draft("<p>Nacht</p>"),
      "draft:entry:b:lyra": draft("<p>andere Szene</p>"),
    });
    mergeSceneDrafts(s, "a");
    expect(s.all()).toEqual({
      "draft:entry:a": draft("<p>Lyra</p><p>Nacht</p>"),
      "draft:entry:b:lyra": draft("<p>andere Szene</p>"),
    });
  });

  it("behält den gemeinsamen Entwurf vorn und doppelt gleiche Texte nicht", () => {
    const s = store({
      "draft:entry:a": draft("<p>neu</p>"),
      "draft:entry:a:lyra": draft("<p>neu</p>"),
      "draft:entry:a:kaelen": "kaputt",
    });
    mergeSceneDrafts(s, "a");
    expect(s.all()).toEqual({ "draft:entry:a": draft("<p>neu</p>") });
  });

  it("übernimmt ein Erzähler-Bündel, wenn es sonst keines gibt", () => {
    const s = store({ "draft:bundle:a:narrator": "{}" });
    mergeSceneDrafts(s, "a");
    expect(s.all()).toEqual({ "draft:bundle:a": "{}" });
  });
});

describe("nie bestätigte Nachrichten einer Szene", () => {
  function emptyStore() {
    const data = new Map<string, string>();
    return {
      get length() {
        return data.size;
      },
      key: (i: number) => [...data.keys()][i] ?? null,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
  }

  it("merkt nichts vor, wenn es keinen Text gibt", () => {
    expect(sceneUnsentValue("<p></p>", [])).toBe("");
    expect(sceneUnsentValue("", [{ html: "<p> </p>" }])).toBe("");
  });

  it("legt den Text vor den aktuellen Entwurf", () => {
    const s = emptyStore();
    holdUnsent(s, sceneUnsentKey("sz"), sceneUnsentValue("<p>Alt</p>", []));
    s.setItem("draft:entry:sz", JSON.stringify({ content: "<p>Neu</p>" }));
    expect(recoverUnsentScene(s, "sz")).toBe(true);
    expect(JSON.parse(s.getItem("draft:entry:sz")!)).toEqual({ content: "<p>Alt</p><p>Neu</p>" });
    // nur einmal
    expect(recoverUnsentScene(s, "sz")).toBe(false);
  });

  it("holt gebündelte Abschnitte zurück und hängt vorhandene an", () => {
    const s = emptyStore();
    const seg = { characterId: "c1", html: "<p>Eins</p>" };
    holdUnsent(s, sceneUnsentKey("sz"), sceneUnsentValue("", [seg]));
    s.setItem("draft:bundle:sz", JSON.stringify({ segments: JSON.stringify([{ characterId: "c2", html: "<p>Zwei</p>" }]) }));
    expect(recoverUnsentScene(s, "sz")).toBe(true);
    const merged = JSON.parse(JSON.parse(s.getItem("draft:bundle:sz")!).segments);
    expect(merged.map((m: { html: string }) => m.html)).toEqual(["<p>Eins</p>", "<p>Zwei</p>"]);
    expect(s.getItem("draft:entry:sz")).toBeNull();
  });

  it("lässt andere Szenen in Ruhe", () => {
    const s = emptyStore();
    holdUnsent(s, sceneUnsentKey("a"), sceneUnsentValue("<p>A</p>", []));
    expect(recoverUnsentScene(s, "b")).toBe(false);
    expect(s.getItem("draft:entry:b")).toBeNull();
  });
});
