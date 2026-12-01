import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildClipsPdf } from "./clips-pdf";
import { clipsToPdfInput } from "./clips";

describe("buildClipsPdf", () => {
  it("erzeugt ein PDF mit Umlauten, Emojis und Zitaten", async () => {
    const bytes = await buildClipsPdf({
      title: "Wichtige Momente 🍂",
      subtitle: "Kaelen Rabenstein",
      clips: [{ title: "Der Abschied", meta: "Szene: Hafen · gespeichert am 01.12.2026", note: "Notiz äöüß", items: [{ author: "Lyra 🦊", at: "01.12.2026, 20:15", text: "„Hallo“ – ein Test 😀\n\nZweiter Absatz", quote: true }] }],
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
  it("bricht viele lange Ausschnitte auf mehrere Seiten um", async () => {
    const long = "Dies ist ein langer Satz, der sich wiederholt. ".repeat(300);
    const clips = Array.from({ length: 4 }, (_, i) => ({ title: `Ausschnitt ${i}`, meta: "", note: null, items: [{ author: "A", at: "", text: long }] }));
    const bytes = await buildClipsPdf({ title: "Lang", subtitle: "", clips });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(3);
  });
  it("leere Sammlung bricht nicht ab", async () => {
    const bytes = await buildClipsPdf({ title: "Leer", subtitle: "", clips: [] });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
  it("wandelt gespeicherte Ausschnitte mit Absätzen um", () => {
    const input = clipsToPdfInput("Sammlung", "Figur", [{ id: "1", title: "T", note: " Notiz ", scene_title: "Hafen", story_post_id: null, items: [{ id: "a", author: "Lyra", html: "<p>Eins</p><p>Zwei &amp; drei</p>", at: "2026-12-01T19:15:00Z" }], created_at: "2026-12-01T19:15:00Z" }]);
    expect(input.clips[0].note).toBe("Notiz");
    expect(input.clips[0].items[0].text).toBe("Eins\nZwei & drei");
    expect(input.clips[0].meta).toContain("Szene: Hafen");
  });
});
