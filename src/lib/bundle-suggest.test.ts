import { describe, expect, it } from "vitest";
import { recentCharacterIds, suggestBundleCharacter } from "./bundle-suggest";

const own = [{ id: "tilo" }, { id: "lucian" }, { id: "chase" }, { id: "nick" }];

describe("suggestBundleCharacter", () => {
  it("schlägt den zuletzt benutzten vor, nicht den ersten der Liste", () => {
    expect(suggestBundleCharacter(own, ["lucian"], ["lucian", "chase", "tilo"])).toBe("chase");
  });
  it("überspringt, wer schon in der Nachricht steht", () => {
    expect(suggestBundleCharacter(own, ["lucian", "chase"], ["lucian", "chase", "nick"])).toBe("nick");
  });
  it("nimmt ohne Verlauf die Reihenfolge der Liste", () => {
    expect(suggestBundleCharacter(own, ["tilo"], [])).toBe("lucian");
  });
  it("hängt nie benutzte hinter die zuletzt benutzten", () => {
    expect(suggestBundleCharacter(own, ["lucian"], ["lucian", "nick"])).toBe("nick");
  });
  it("ignoriert fremde IDs im Verlauf", () => {
    expect(suggestBundleCharacter(own, ["lucian"], ["fremd", "chase"])).toBe("chase");
  });
  it("wählt bei lauter benutzten einen anderen als den letzten", () => {
    expect(suggestBundleCharacter(own, ["tilo", "lucian", "chase", "nick"], ["nick", "tilo"])).toBe("tilo");
  });
  it("kommt mit einem einzigen Charakter klar und liefert bei keinem null", () => {
    expect(suggestBundleCharacter([{ id: "a" }], ["a"], ["a"])).toBe("a");
    expect(suggestBundleCharacter([], [], [])).toBeNull();
  });
});

describe("recentCharacterIds", () => {
  it("entfernt Doppelte und behält die Reihenfolge", () => {
    expect(recentCharacterIds([{ character_id: "a" }, { character_id: "b" }, { character_id: "a" }])).toEqual(["a", "b"]);
  });
});
