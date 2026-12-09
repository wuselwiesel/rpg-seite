import { describe, expect, it } from "vitest";
import { DEFAULT_SPELL_TEMPLATES } from "./magic";
import { DEFAULT_SPELL_INFO, SPELL_TAG, spellInfoFor, spellPage } from "./spell-wiki";

describe("Wiki-Seiten zu Zaubern", () => {
  it("jeder Standard-Zauber hat eine Beschreibung, der Kurztext passt ins Wiki (höchstens 300 Zeichen)", () => {
    for (const t of DEFAULT_SPELL_TEMPLATES) {
      const info = spellInfoFor(t.name);
      expect(info, t.name).not.toBeNull();
      expect(info!.lead.length, t.name).toBeLessThanOrEqual(300);
      expect(info!.wirkung && info!.anwendung && info!.grenzen).toBeTruthy();
    }
    expect(Object.keys(DEFAULT_SPELL_INFO)).toHaveLength(DEFAULT_SPELL_TEMPLATES.length);
  });

  it("baut die Seite mit Abschnitten, Eckdaten und Schlagwort", () => {
    const p = spellPage({ name: "Grenzzauber", branch: "zauberei", level: 3 });
    expect(p.title).toBe("Grenzzauber");
    expect(p.tags).toEqual([SPELL_TAG]);
    expect(p.content).toContain("<h2>Wirkung</h2>");
    expect(p.fields.map((f) => f.title)).toEqual(["Zweig", "Stufe", "Kosten"]);
    expect(p.fields[1].text).toBe("3 · stark");
    expect(p.fields[2].text).toBe("3 Magiekraft, dazu ein Preis");
    expect(p.lead).toBeTruthy();
  });

  it("eigener Zauber: leere Abschnitte, kein Kurztext, Text wird maskiert", () => {
    const p = spellPage({ name: "Nebel <b>rufen</b>", branch: "natur", level: 1 });
    expect(p.lead).toBeNull();
    expect(p.content).toBe("<h2>Wirkung</h2><p></p><h2>Anwendung</h2><p></p><h2>Preis und Grenzen</h2><p></p>");
    expect(p.title).toBe("Nebel <b>rufen</b>");
    expect(p.fields[2].text).toBe("1 Magiekraft");
  });
});
