import { describe, expect, it } from "vitest";
import { DEFAULT_SPELL_TEMPLATES, MAGIC_BRANCHES, MAX_SPELLS, MAX_SPELL_TEMPLATES, isDefaultSpells, parseSpellConfig, emptyMagic, isExhausted, maxPower, normalizeMagic, powerLeft, spellCost, spellHasPrice, spellPenalty } from "./magic";
import { CLASSIC_NATURES, HEXE_NATURE, isDefaultNatures, natureHasMagic, parseNatureConfig, DEFAULT_NATURES } from "./natures";
import { magicStatusBonus, stagedNature } from "./nature-stages";
import { applyRace, emptySheet, setNatureStatus, hasErrors, magicBranchValue, magicBudget, magicMax, magicRows, normalizeSheet, splitSecrets, mergeSecrets, validateSheet, type SheetData } from "./sheet-rules";

const withAttrs = (attrs: Record<string, string>, patch: Partial<SheetData> = {}): SheetData => ({ ...emptySheet(), attrBasis: attrs, ...patch });

describe("Kosten, Erschwernis und Kraft", () => {
  it("Stufe bestimmt Kosten, Erschwernis und Preis", () => {
    expect([1, 2, 3, 4].map(spellCost)).toEqual([1, 2, 3, 4]);
    expect([1, 2, 3, 4].map(spellPenalty)).toEqual([0, -2, -4, -6]);
    expect([1, 2, 3, 4].map((l) => spellHasPrice(l))).toEqual([false, false, true, true]);
    expect([1, 2].map((l) => spellHasPrice(l, "dunkel"))).toEqual([true, true]);
  });
  it("Höchstkraft aus Intelligenz und Intuition, mindestens 1", () => {
    expect(maxPower(14, 16)).toBe(5);
    expect(maxPower(3, 3)).toBe(1);
    expect(maxPower(null, null)).toBe(1);
    expect(maxPower(19, 19)).toBe(6);
  });
  it("ausgelaugt bei 0 Kraft, nie negativ", () => {
    expect(isExhausted(5, 5)).toBe(true);
    expect(isExhausted(4, 5)).toBe(false);
    expect(powerLeft(7, 5)).toBe(0);
    expect(powerLeft(2, 5)).toBe(3);
  });
});

describe("normalizeMagic", () => {
  it("macht aus Unsinn leere Magie", () => {
    expect(normalizeMagic(null)).toEqual({ bonus: { natur: "", geist: "", zauberei: "", geisterwelt: "", dunkel: "" }, used: 0, spells: [] });
    expect(normalizeMagic("x").spells).toEqual([]);
  });
  it("säubert Zauber, Stufe, Zweig und doppelte Ids", () => {
    const m = normalizeMagic({
      bonus: { natur: "3", geist: "abc", unbekannt: "5" },
      used: 4,
      spells: [
        { id: "abc", name: "  Grenzzauber ", branch: "zauberei", level: 3, note: "x".repeat(300) },
        { id: "abc", name: "Zweiter", branch: "kaputt", level: 9 },
        { name: "", branch: "natur", level: 1 },
        "text",
      ],
    });
    expect(m.bonus).toMatchObject({ natur: "3", geist: "" });
    expect(m.bonus).not.toHaveProperty("unbekannt");
    expect(m.used).toBe(4);
    expect(m.spells.map((s) => [s.name, s.branch, s.level])).toEqual([["Grenzzauber", "zauberei", 3], ["Zweiter", "zauberei", 1]]);
    expect(m.spells[0].note).toHaveLength(200);
    expect(new Set(m.spells.map((s) => s.id)).size).toBe(2);
  });
  it("begrenzt die Zahl der Zauber und die verbrauchte Kraft", () => {
    const spells = Array.from({ length: MAX_SPELLS + 5 }, (_, i) => ({ id: `s${i}x`, name: `Z${i}`, branch: "natur", level: 1 }));
    expect(normalizeMagic({ spells }).spells).toHaveLength(MAX_SPELLS);
    expect(normalizeMagic({ used: -1 }).used).toBe(0);
    expect(normalizeMagic({ used: 500 }).used).toBe(0);
  });
  it("Vorlagen sind gültig", () => {
    expect(DEFAULT_SPELL_TEMPLATES.length).toBe(14);
    expect(normalizeMagic({ spells: DEFAULT_SPELL_TEMPLATES }).spells).toHaveLength(14);
  });
});

describe("Zweige im Bogen", () => {
  const attrs = { IG: "12", IN: "14", MU: "10", SB: "8", FF: "10", CH: "6" };
  it("rechnet wie Talente: Durchschnitt plus Bonus, höchstens 19", () => {
    const d = withAttrs(attrs, { magic: { ...emptyMagic(), bonus: { natur: "2", zauberei: "30" } } });
    const rows = Object.fromEntries(magicRows(d).map((r) => [r.id, r]));
    expect(rows.natur).toMatchObject({ basis: 12, bonus: 2, total: 14 });
    expect(rows.geist).toMatchObject({ basis: 10, total: 10 });
    expect(rows.zauberei).toMatchObject({ basis: 11, total: 19, capped: true });
    expect(magicBranchValue(d, "geisterwelt")).toBe(10);
    expect(magicBranchValue(withAttrs({}), "natur")).toBeNull();
  });
  it("Magiekraft aus den Attributen, mit Bonus der Natur", () => {
    expect(magicMax(withAttrs(attrs))).toBe(Math.round((12 + 14) / 2 / 3));
    expect(magicMax(withAttrs({ ...attrs, IG: "14", IN: "16" }, { attrBonus: { IG: "0" } }))).toBe(5);
  });
  it("Budget und Fehler", () => {
    const d = withAttrs(attrs, { magic: { ...emptyMagic(), bonus: { natur: "8", geist: "6", dunkel: "-5" } } });
    expect(magicBudget(d)).toEqual({ used: 9, remaining: 3 });
    expect(validateSheet(d).magicBonus).toEqual({ dunkel: "-3 bis 19" });
    const zuViel = withAttrs(attrs, { magic: { ...emptyMagic(), bonus: { natur: "10", geist: "5" } } });
    expect(validateSheet(zuViel).budget.join()).toContain("3 Magiepunkte zu viel");
    expect(hasErrors(validateSheet(zuViel))).toBe(true);
    expect(hasErrors(validateSheet(withAttrs(attrs)))).toBe(false);
  });
});

describe("Natur mit Magie", () => {
  const natures = parseNatureConfig([...DEFAULT_NATURES, HEXE_NATURE]);
  it("Flag bleibt erhalten, Standardliste nicht mehr Standard", () => {
    expect(natures.find((n) => n.id === "hexe")?.magic).toBe(true);
    expect(isDefaultNatures(natures)).toBe(false);
    expect(isDefaultNatures(CLASSIC_NATURES.map((n) => ({ ...n, magic: true })))).toBe(false);
    expect(natureHasMagic(natures, "hexe")).toBe(true);
    expect(natureHasMagic(natures, "werwolf")).toBe(false);
    expect(natureHasMagic(natures, "none")).toBe(false);
    // Ohne Naturliste der Welt gelten die eingebauten Naturen: die Hexe bleibt Hexe
    expect(natureHasMagic(undefined, "hexe")).toBe(true);
    expect(natureHasMagic([], "hexe")).toBe(false);
  });
  it("Hexe setzt Variante A", () => {
    const d = applyRace({ ...emptySheet(), natureDefs: natures }, "hexe");
    expect(d.race).toBe("hexe");
    expect(d.attrBonus).toMatchObject({ IG: "3", IN: "4", CH: "1", KO: "-1", KK: "-2" });
  });
  it("Magie bleibt gespeichert, auch wenn der Bogen ohne Naturen der Welt gelesen wird", () => {
    const sheet = { ...emptySheet(), race: "hexe", magic: { ...emptyMagic(), used: 2, spells: [{ id: "ab1", name: "Ortungszauber", branch: "zauberei" as const, level: 1 as const, note: "" }] } };
    const ohneWelt = normalizeSheet(JSON.parse(JSON.stringify(sheet)));
    expect(ohneWelt.race).toBe("hexe");
    expect(ohneWelt.magic.used).toBe(2);
    expect(ohneWelt.magic.spells[0].name).toBe("Ortungszauber");
    const mitWelt = normalizeSheet(JSON.parse(JSON.stringify(sheet)), undefined, natures);
    expect(mitWelt.race).toBe("hexe");
    // In einer Welt ohne Hexe wird sie zu „Keine“, die Magie bleibt gespeichert
    const ohneHexe = normalizeSheet(JSON.parse(JSON.stringify(sheet)), undefined, []);
    expect(ohneHexe.race).toBe("none");
    expect(ohneHexe.magic.used).toBe(2);
  });
  it("übersteht das Trennen und Zusammensetzen von Geheimem", () => {
    const d = normalizeSheet({ ...emptySheet(), magic: { ...emptyMagic(), used: 3, bonus: { natur: "4" } } });
    const { open, secrets } = splitSecrets(d);
    expect(mergeSecrets(open, secrets).magic).toEqual(d.magic);
  });
  it("alle Zweige haben zwei gültige Attribute", () => {
    for (const b of MAGIC_BRANCHES) expect(b.attrs).toHaveLength(2);
  });
});

describe("Erfahrung der Hexe", () => {
  const hexe = (status: string) => ({ race: "hexe", status });

  it("wählt beim Wechsel zur Hexe den Lehrling und setzt die Selbstbeherrschung", () => {
    const sheet = applyRace({ ...emptySheet(), natureDefs: [...DEFAULT_NATURES, HEXE_NATURE] }, "hexe");
    expect(sheet.natureStatus).toBe("lehrling");
    expect(sheet.attrBonus.SB).toBe("-2");
    expect(setNatureStatus(sheet, "meisterin").attrBonus.SB).toBe("");
    expect(setNatureStatus(sheet, "novizin").attrBonus.SB).toBe("-3");
  });

  it("gibt Magiekraft und Zauberwurf nach der Erfahrung, ohne Wahl gilt der Lehrling", () => {
    expect(magicStatusBonus(hexe("novizin"))).toEqual({ power: 0, spell: -2 });
    expect(magicStatusBonus(hexe("gross"))).toEqual({ power: 2, spell: 2 });
    expect(magicStatusBonus(hexe(""))).toEqual({ power: 0, spell: -1 });
    expect(magicStatusBonus({ race: "werwolf", status: "welpe" })).toEqual({ power: 0, spell: 0 });
    expect(magicStatusBonus(null)).toEqual({ power: 0, spell: 0 });
  });

  it("erhöht die höchste Magiekraft um die Erfahrung", () => {
    const base = applyRace({ ...emptySheet(), natureDefs: [...DEFAULT_NATURES, HEXE_NATURE], attrBasis: { IG: "11", IN: "12" } }, "hexe");
    const novice = setNatureStatus(base, "novizin");
    expect(magicMax(setNatureStatus(base, "gross"))).toBe(magicMax(novice) + 2);
  });

  it("hat keinen Rang", () => {
    expect(stagedNature("hexe")?.ranks).toEqual([]);
    expect(stagedNature("hexe")?.conditionIds).toBeUndefined();
  });
});

describe("Zauber-Vorlagen der Welt", () => {
  it("fehlender oder kaputter Wert gilt als Standardliste", () => {
    expect(parseSpellConfig(null)).toBe(DEFAULT_SPELL_TEMPLATES);
    expect(parseSpellConfig("x")).toBe(DEFAULT_SPELL_TEMPLATES);
    expect(isDefaultSpells(parseSpellConfig(DEFAULT_SPELL_TEMPLATES))).toBe(true);
  });

  it("eine leere Liste bleibt leer", () => {
    expect(parseSpellConfig([])).toEqual([]);
  });

  it("säubert Einträge: Namen, doppelte, Zweig und Stufe", () => {
    const list = parseSpellConfig([
      { name: "  Feuer   entfachen ", branch: "natur", level: 2 },
      { name: "feuer entfachen", branch: "geist", level: 3 },
      { name: "", branch: "natur", level: 1 },
      { name: "Unbekannt", branch: "xyz", level: 9 },
      "kaputt",
    ]);
    expect(list).toEqual([
      { name: "Feuer entfachen", branch: "natur", level: 2 },
      { name: "Unbekannt", branch: "zauberei", level: 1 },
    ]);
  });

  it("begrenzt die Anzahl", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ name: `Zauber ${i}`, branch: "natur", level: 1 }));
    expect(parseSpellConfig(many)).toHaveLength(MAX_SPELL_TEMPLATES);
  });
});
