import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildWikiPdf, htmlToBlocks, plainWikiText } from "./wiki-pdf";

describe("htmlToBlocks", () => {
  it("zerlegt Überschriften, Absätze, Listen und Zitate", () => {
    const html = "<h2>Geschichte</h2><p>Der Hafen &amp; die <strong>Glocke</strong>.</p><ul><li><p>Erster</p></li><li>Zweiter</li></ul><blockquote><p>Still.</p><p>Ganz still.</p></blockquote><p>Danach</p>";
    expect(htmlToBlocks(html)).toEqual([
      { kind: "heading", text: "Geschichte" },
      { kind: "para", text: "Der Hafen & die Glocke." },
      { kind: "item", text: "Erster" },
      { kind: "item", text: "Zweiter" },
      { kind: "quote", text: "Still." },
      { kind: "quote", text: "Ganz still." },
      { kind: "para", text: "Danach" },
    ]);
  });

  it("behält Zeilenumbrüche und lässt leere Absätze und Bilder weg", () => {
    expect(htmlToBlocks('<p>Zeile eins<br>Zeile zwei</p><p></p><p><img src="x.png"></p>')).toEqual([{ kind: "para", text: "Zeile eins\nZeile zwei" }]);
  });

  it("macht Wiki-Verweise und Erwähnungen lesbar", () => {
    expect(plainWikiText("Siehe [[Nebelhafen]] und [[Glocke|die Glocke]], frag @[Lyra](0b1c2d3e-0000-4000-8000-000000000000).")).toBe("Siehe Nebelhafen und die Glocke, frag Lyra.");
  });
});

describe("buildWikiPdf", () => {
  it("erzeugt Titelseite, Inhalt und eine Seite je Wiki-Seite", async () => {
    const bytes = await buildWikiPdf({
      worldName: "Nebelhafen",
      subtitle: "2 Seiten",
      pages: [
        { title: "Hafen", trail: "Orte", depth: 0, typeLabel: "Ort", lead: "Am Meer.", fields: [{ title: "Lage", text: "Küste" }], blocks: [{ kind: "para", text: "Text 🐚 mit Emoji" }] },
        { title: "Kai", trail: "Orte", depth: 1, typeLabel: null, lead: null, fields: [], blocks: [] },
        { title: "Lyra", trail: "", depth: 0, typeLabel: null, lead: null, fields: [], blocks: [{ kind: "item", text: "Punkt" }] },
      ],
    });
    const doc = await PDFDocument.load(bytes);
    // Titelseite, Inhalt, Hafen (mit Unterseite Kai), Lyra
    expect(doc.getPageCount()).toBe(4);
    expect(doc.getTitle()).toBe("Wiki – Nebelhafen");
  });

  it("geht auch ohne Seiten", async () => {
    const doc = await PDFDocument.load(await buildWikiPdf({ worldName: "Leer", subtitle: "", pages: [] }));
    expect(doc.getPageCount()).toBe(2);
  });
});
