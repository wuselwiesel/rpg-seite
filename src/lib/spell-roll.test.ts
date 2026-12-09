import { describe, expect, it } from "vitest";
import { DEFAULT_NATURES, HEXE_NATURE } from "./natures";
import { applyRace, emptySheet, setNatureStatus, type SheetData } from "./sheet-rules";
import { SPELL_PREFIX, exhaustedModifier, isSpellStat, spellOptions, spellRoll, spellStatName } from "./spell-roll";

const spell = (id: string, name: string, branch: "natur" | "zauberei" | "dunkel", level: 1 | 2 | 3 | 4) => ({ id, name, branch, level, note: "" });

function witch(patch: Partial<SheetData["magic"]> = {}, status = "geuebt"): SheetData {
  const base = applyRace({ ...emptySheet(), natureDefs: [...DEFAULT_NATURES, HEXE_NATURE], attrBasis: { IG: "10", IN: "10", MU: "10", SB: "10", FF: "10", CH: "10" } }, "hexe");
  const d = setNatureStatus(base, status);
  return { ...d, magic: { ...d.magic, ...patch } };
}

describe("Zauberwurf", () => {
  it("erkennt Zauber an der Vorsilbe", () => {
    expect(isSpellStat("Zauber: Ortungszauber")).toBe(true);
    expect(isSpellStat("Mut")).toBe(false);
    expect(isSpellStat(null)).toBe(false);
    expect(spellStatName({ name: " Grenzzauber " })).toBe(`${SPELL_PREFIX}Grenzzauber`);
  });

  it("rechnet Wert, Kosten und Erschwernis nach Stufe und Erfahrung", () => {
    const d = witch({ spells: [spell("a", "Ortung", "zauberei", 1), spell("b", "Grenze", "zauberei", 3)] }, "geuebt");
    const a = spellRoll(d, "Zauber: Ortung")!;
    const b = spellRoll(d, "Zauber: Grenze")!;
    // Zauberei = Ø aus Intelligenz (13) und Fingerfertigkeit (10) = 12 (gerundet), Geübte Hexe gibt keine Zugabe
    expect([a.cost, a.penalty, a.price]).toEqual([1, 0, false]);
    expect([b.cost, b.penalty, b.price]).toEqual([3, -4, true]);
    expect(b.attrs).toEqual(["Intelligenz", "Fingerfertigkeit"]);
    // Novizin ist schwerer, Großhexe leichter
    expect(spellRoll(witch({ spells: [spell("a", "Ortung", "zauberei", 1)] }, "novizin"), "Zauber: Ortung")!.penalty).toBe(-2);
    expect(spellRoll(witch({ spells: [spell("a", "Ortung", "zauberei", 1)] }, "gross"), "Zauber: Ortung")!.penalty).toBe(2);
  });

  it("zählt übrige Kraft aus der Höchstkraft", () => {
    const d = witch({ used: 2, spells: [spell("a", "Ortung", "zauberei", 1)] });
    const r = spellRoll(d, "Zauber: Ortung")!;
    expect(r.left).toBe(r.max - 2);
  });

  it("kennt keinen Zauber, den es nicht gibt, und keinen Zweig ohne Werte", () => {
    expect(spellRoll(witch(), "Zauber: Nichts")).toBeNull();
    expect(spellRoll(witch({ spells: [spell("a", "Ortung", "zauberei", 1)] }), "Mut")).toBeNull();
    const empty: SheetData = { ...emptySheet(), magic: { bonus: {}, used: 0, spells: [spell("a", "Ortung", "zauberei", 1)] } };
    expect(spellRoll(empty, "Zauber: Ortung")).toBeNull();
  });

  it("listet gleiche Namen nur einmal", () => {
    const d = witch({ spells: [spell("a", "Feuer", "natur", 2), spell("b", "Feuer", "natur", 4), spell("c", "Tarnung", "zauberei", 2)] });
    expect(spellOptions(d).map((o) => o.name)).toEqual(["Zauber: Feuer", "Zauber: Tarnung"]);
  });

  it("ausgelaugt erst bei 0 Kraft", () => {
    const d = witch();
    expect(exhaustedModifier(d)).toBe(0);
    expect(exhaustedModifier({ ...d, magic: { ...d.magic, used: 99 } })).toBe(-2);
  });
});
