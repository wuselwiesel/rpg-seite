import { describe, expect, it } from "vitest";
import { authorName, isMaskKey, maskKey, maskedRollValues, realCharacterIds, withMask } from "./scene-mask";
import type { StoryEntry } from "./types";

const mask = { id: "m1", label: "Schattenwesen", color: "#a855f7" };
const entry = { id: "e1", character_id: null as unknown as string, characters: null, mask } as unknown as StoryEntry;

describe("verborgene Charaktere", () => {
  it("zeigt statt des Charakters das Profil", () => {
    const shown = withMask(entry);
    expect(shown.character_id).toBe(maskKey("m1"));
    expect(shown.characters?.name).toBe("Schattenwesen");
    expect(shown.characters?.avatar_url).toBeNull();
    expect(shown.characters?.owner_id).toBe("");
  });

  it("markiert nur das eigene Profil als eigenes", () => {
    expect(withMask(entry, new Set(["m1"]), "ich").characters?.owner_id).toBe("ich");
  });

  it("nennt bei Würfen auf ein Profil nur die Bezeichnung", () => {
    const roll = { id: "e3", character_id: "c1", roll_target_mask: { label: "Schattenwesen" } } as unknown as StoryEntry;
    expect(withMask(roll).roll_target_character?.name).toBe("Schattenwesen");
  });

  it("lässt offene Beiträge unverändert", () => {
    const open = { id: "e2", character_id: "c1" } as unknown as StoryEntry;
    expect(withMask(open)).toBe(open);
  });

  it("filtert Platzhalter aus Datenbankabfragen und kennt den Namen", () => {
    expect(realCharacterIds(["c1", maskKey("m1"), null])).toEqual(["c1"]);
    expect(isMaskKey("c1")).toBe(false);
    expect(authorName({ characters: null, mask: { label: "Schattenwesen" } })).toBe("Schattenwesen");
    expect(authorName({ characters: null })).toBe("Unbekannt");
  });

  it("versteckt den Anteil der Zustände im Grundwert einer Probe", () => {
    // Wert 60, Zustand -20, eigener Bonus +5: gewürfelt wird gegen 45
    expect(maskedRollValues(45, 5)).toEqual({ value: 40, bonus: 5 });
    expect(maskedRollValues(40, 0)).toEqual({ value: 40, bonus: 0 });
    expect(maskedRollValues(15, 30)).toEqual({ value: 15, bonus: 0 });
  });
});
