import { describe, expect, it } from "vitest";
import { cleanCollectionName, countByCollection, groupByAuthor, matchesQuery, quoteItemsFromEntries, quoteItemsFromExcerpts, quotesIn, type WikiQuote } from "./wiki-quotes";

const quote = (over: Partial<WikiQuote> = {}): WikiQuote => ({
  id: "q1",
  collection_id: "c1",
  story_post_id: null,
  scene_title: "Nebelhafen",
  entry_ids: [],
  items: [{ author: "Lyra", text: "Ich bleibe." }],
  note: null,
  created_by: null,
  created_at: "2026-12-01T10:00:00Z",
  ...over,
});

describe("wiki-quotes", () => {
  it("räumt Sammlungsnamen auf", () => {
    expect(cleanCollectionName("  Liebes   erklärungen \n")).toBe("Liebes erklärungen");
    expect(cleanCollectionName("x".repeat(100))).toHaveLength(60);
  });

  it("macht aus Nachrichten Text mit Absätzen und lässt leere weg", () => {
    const items = quoteItemsFromEntries([
      { id: "1", author: "Lyra", html: "<p>Eins</p><p>Zwei &amp; drei</p>", at: "" },
      { id: "2", author: "Tom", html: "<p> </p>", at: "" },
    ]);
    expect(items).toEqual([{ author: "Lyra", text: "Eins\nZwei & drei" }]);
  });

  it("kürzt lange Texte und begrenzt die Zahl der Stellen", () => {
    const long = quoteItemsFromExcerpts([{ author: "A", text: "a".repeat(5000) }]);
    expect(long[0].text).toHaveLength(1500);
    const many = quoteItemsFromExcerpts(Array.from({ length: 20 }, () => ({ author: "A", text: "x" })));
    expect(many).toHaveLength(12);
  });

  it("fasst Stellen derselben Person nacheinander zusammen", () => {
    expect(
      groupByAuthor([
        { author: "Lyra", text: "a" },
        { author: "Lyra", text: "b" },
        { author: "Tom", text: "c" },
        { author: "Lyra", text: "d" },
      ]),
    ).toEqual([
      { author: "Lyra", texts: ["a", "b"] },
      { author: "Tom", texts: ["c"] },
      { author: "Lyra", texts: ["d"] },
    ]);
  });

  it("filtert nach Sammlung, neueste zuerst, und zählt", () => {
    const list = [quote({ id: "a", created_at: "2026-12-01T00:00:00Z" }), quote({ id: "b", collection_id: "c2" }), quote({ id: "c", created_at: "2026-12-05T00:00:00Z" })];
    expect(quotesIn(list, null).map((q) => q.id)).toEqual(["c", "b", "a"]);
    expect(quotesIn(list, "c1").map((q) => q.id)).toEqual(["c", "a"]);
    expect(countByCollection(list).get("c1")).toBe(2);
  });

  it("sucht in Text, Name, Szene und Notiz", () => {
    expect(matchesQuery(quote(), "bleibe")).toBe(true);
    expect(matchesQuery(quote(), "LYRA")).toBe(true);
    expect(matchesQuery(quote(), "nebelhafen")).toBe(true);
    expect(matchesQuery(quote({ note: "wichtig" }), "wichtig")).toBe(true);
    expect(matchesQuery(quote(), "xyz")).toBe(false);
    expect(matchesQuery(quote(), "  ")).toBe(true);
  });
});
