import { describe, expect, it } from "vitest";
import { newPageFromSelectionHref, sceneNoteLine, titleFromSelection } from "./scene-note";

const SCENE = "33333333-3333-4333-8333-333333333333";
const ENTRY = "11111111-1111-4111-8111-111111111111";

describe("titleFromSelection", () => {
  it("nimmt Namen und kurze Begriffe als Titel", () => {
    expect(titleFromSelection("Lucian Marlowe")).toBe("Lucian Marlowe");
    expect(titleFromSelection("  die   Blutbindung ")).toBe("die Blutbindung");
  });
  it("entfernt Anführungszeichen und Satzzeichen am Rand", () => {
    expect(titleFromSelection("„Schwarzmarkt“,")).toBe("Schwarzmarkt");
    expect(titleFromSelection("Haus Ainsworth.")).toBe("Haus Ainsworth");
  });
  it("gibt bei Sätzen und zu langem Text nichts zurück", () => {
    expect(titleFromSelection("Er öffnete die Tür und sah sich lange im Raum um")).toBe("");
    expect(titleFromSelection("Komm. Jetzt sofort")).toBe("");
    expect(titleFromSelection("x")).toBe("");
    expect(titleFromSelection("a".repeat(61))).toBe("");
  });
});

describe("newPageFromSelectionHref", () => {
  it("setzt Titel, Zitat, Szene und Beitrag", () => {
    const href = newPageFromSelectionHref("Lucian Marlowe", SCENE, ENTRY);
    const params = new URLSearchParams(href.split("?")[1]);
    expect(href.startsWith("/wiki/new?")).toBe(true);
    expect(params.get("title")).toBe("Lucian Marlowe");
    expect(params.get("zitat")).toBe("Lucian Marlowe");
    expect(params.get("szene")).toBe(SCENE);
    expect(params.get("beitrag")).toBe(ENTRY);
  });
  it("lässt den Titel bei einem ganzen Satz leer und den Beitrag bei ungültiger Kennung weg", () => {
    const params = new URLSearchParams(newPageFromSelectionHref("Er öffnete die Tür und sah sich lange im Raum um", SCENE, "kaputt").split("?")[1]);
    expect(params.has("title")).toBe(false);
    expect(params.get("zitat")).toBe("Er öffnete die Tür und sah sich lange im Raum um");
    expect(params.has("beitrag")).toBe(false);
  });
});

describe("newPageFromSelectionHref Zitat", () => {
  it("lässt Komma, Semikolon und Doppelpunkt am Ende weg, Satzzeichen bleiben", () => {
    const q = (t: string) => new URLSearchParams(newPageFromSelectionHref(t, SCENE, ENTRY).split("?")[1]).get("zitat");
    expect(q("Stufe 3,")).toBe("Stufe 3");
    expect(q("Er ging.")).toBe("Er ging.");
  });
});

describe("newPageFromSelectionHref mit eigenem Titel", () => {
  it("nimmt den eigenen Titel und behält das Zitat", () => {
    const params = new URLSearchParams(newPageFromSelectionHref("Er sah Morgan an", SCENE, ENTRY, "  Morgan  Ainsworth ").split("?")[1]);
    expect(params.get("title")).toBe("Morgan Ainsworth");
    expect(params.get("zitat")).toBe("Er sah Morgan an");
  });
});

describe("sceneNoteLine", () => {
  it("baut die Zeile mit Link zur Stelle und maskiert den Text", () => {
    expect(sceneNoteLine("„<b>Tür</b>“", { id: SCENE, title: "Nacht & Nebel" }, ENTRY)).toBe(
      `<p>„&lt;b&gt;Tür&lt;/b&gt;“ <a href="/story/${SCENE}#beitrag-${ENTRY}">Szene: Nacht &amp; Nebel</a></p>`,
    );
    expect(sceneNoteLine("Notiz", { id: SCENE, title: "T" }, null)).toBe(`<p>Notiz <a href="/story/${SCENE}">Szene: T</a></p>`);
  });
});
