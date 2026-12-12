import { describe, expect, it } from "vitest";
import { canonicalLocation, findLocationPageId, placeKey } from "./location-link";

const pages = [
  { id: "a", title: "Das Gutshaus Blackwood", aliases: ["Blackwood-Anwesen"] },
  { id: "b", title: "Schattenbibliothek" },
  { id: "c", title: "Gutshaus" },
];

describe("findLocationPageId", () => {
  it("findet die Seite über den Titel, Groß- und Kleinschreibung egal", () => {
    expect(findLocationPageId(pages, "schattenbibliothek")).toBe("b");
    expect(findLocationPageId(pages, "  Schattenbibliothek ")).toBe("b");
  });
  it("findet die Seite über einen Alternativnamen", () => {
    expect(findLocationPageId(pages, "blackwood-anwesen")).toBe("a");
  });
  it("der Titel hat Vorrang vor einem Alternativnamen", () => {
    expect(findLocationPageId([{ id: "x", title: "Hafen", aliases: ["Gutshaus"] }, ...pages], "Gutshaus")).toBe("c");
  });
  it("teilweise Übereinstimmung zählt nicht", () => {
    expect(findLocationPageId(pages, "Gutshaus Blackwood")).toBeNull();
  });
  it("ohne Ort oder ohne Seite gibt es keinen Link", () => {
    expect(findLocationPageId(pages, null)).toBeNull();
    expect(findLocationPageId(pages, "  ")).toBeNull();
    expect(findLocationPageId([], "Hafen")).toBeNull();
  });
});

describe("placeKey", () => {
  it("behandelt Apostrophe, Großschreibung und Leerzeichen als gleich", () => {
    expect(placeKey("Lucian's Haus")).toBe(placeKey("Lucians Haus"));
    expect(placeKey("Lucian’s  Haus ")).toBe(placeKey("lucians haus"));
    expect(placeKey("Lucians Haus")).not.toBe(placeKey("Lucians Hof"));
    expect(findLocationPageId([{ id: "l", title: "Lucian's Haus" }], "Lucians Haus")).toBe("l");
  });

  it("übernimmt die Schreibweise der ältesten passenden Seite", () => {
    expect(canonicalLocation(["Lucian's Haus", "Lucians Haus"], "lucians haus")).toBe("Lucian's Haus");
    expect(canonicalLocation(["Hafen"], "Alte Mühle")).toBe("Alte Mühle");
  });
});
