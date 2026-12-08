import { describe, expect, it } from "vitest";
import { mergeSceneDrafts } from "./scene-draft";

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
