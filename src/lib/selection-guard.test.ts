import { describe, expect, it } from "vitest";
import { readCookie, selectionMismatch } from "./selection-guard";

const W1 = "11111111-1111-1111-1111-111111111111";
const W2 = "22222222-2222-2222-2222-222222222222";
const C1 = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const C2 = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

describe("selection-guard", () => {
  it("liest Cookies", () => {
    expect(readCookie(`a=1; active_world_id=${W1}; b=2`, "active_world_id")).toBe(W1);
    expect(readCookie("a=1", "active_world_id")).toBeNull();
    expect(readCookie("active_world_id_x=1", "active_world_id")).toBeNull();
  });

  it("meldet keine Abweichung, wenn Cookie und Anzeige übereinstimmen", () => {
    expect(selectionMismatch(`active_world_id=${W1}; active_character_id=${C1}`, { worldId: W1, characterId: C1 })).toEqual({});
  });

  it("erkennt eine Welt, die ein anderer Tab gewechselt hat", () => {
    expect(selectionMismatch(`active_world_id=${W2}; active_character_id=${C2}`, { worldId: W1, characterId: C1 })).toEqual({ world: W1, character: C1 });
  });

  it("erkennt nur den Charakter", () => {
    expect(selectionMismatch(`active_world_id=${W1}; active_character_id=${C2}`, { worldId: W1, characterId: C1 })).toEqual({ character: C1 });
  });

  it("ein fehlendes Cookie wird auf das Angezeigte gesetzt, nichts Angezeigtes lässt es in Ruhe", () => {
    expect(selectionMismatch("", { worldId: W1, characterId: C1 })).toEqual({ world: W1, character: C1 });
    expect(selectionMismatch(`active_world_id=${W2}`, { worldId: null, characterId: null })).toEqual({});
  });
});
