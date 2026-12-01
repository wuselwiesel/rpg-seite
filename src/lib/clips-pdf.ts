import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { PAGE_H, PAGE_W, MARGIN, TEXT_W, cleaner, wrap, type Fonts } from "@/lib/pdf-writer";

// PDF von Ausschnitten (gespeichert oder frisch markiert): Kopf mit Titel, je Ausschnitt Titel, Herkunft, Notiz und der Wortlaut mit Namen.
// Gleiche Technik und gleiche Grenzen wie das Szenen-PDF (Standardschrift: keine Emojis).

export type ClipsPdfItem = { author: string; at: string; text: string; quote?: boolean };
export type ClipsPdfClip = { title: string; meta: string; note: string | null; items: ClipsPdfItem[] };
export type ClipsPdfInput = { title: string; subtitle: string; clips: ClipsPdfClip[] };

export async function buildClipsPdf(input: ClipsPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.TimesRoman),
    bold: await doc.embedFont(StandardFonts.TimesRomanBold),
    italic: await doc.embedFont(StandardFonts.TimesRomanItalic),
  };
  const clean = cleaner(fonts.regular);
  doc.setTitle(clean(input.title));
  doc.setAuthor("Wortwinkel");
  doc.setLanguage("de");

  let page: PDFPage = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;
  const space = (h: number) => {
    if (y - h < MARGIN) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN;
    }
  };
  function write(text: string, opts: { font: PDFFont; size: number; color?: [number, number, number]; align?: "left" | "center"; indent?: number; gapBefore?: number; gapAfter?: number }) {
    const { font, size, color = [0.13, 0.13, 0.13], align = "left", indent = 0, gapBefore = 0, gapAfter = 0 } = opts;
    const lines = wrap(clean(text), font, size, TEXT_W - 2 * indent);
    if (lines.length === 0) return;
    const lead = size * 1.4;
    y -= gapBefore;
    space(lead);
    for (const line of lines) {
      space(lead);
      if (line) {
        const w = font.widthOfTextAtSize(line, size);
        const x = align === "center" ? (PAGE_W - w) / 2 : MARGIN + indent;
        page.drawText(line, { x, y: y - size, size, font, color: rgb(...color) });
      }
      y -= lead;
    }
    y -= gapAfter;
  }
  const rule = () => {
    space(20);
    y -= 8;
    page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) });
    y -= 12;
  };

  write(input.title, { font: fonts.bold, size: 24, align: "center", gapAfter: 4 });
  if (input.subtitle) write(input.subtitle, { font: fonts.regular, size: 12, color: [0.4, 0.4, 0.4], align: "center", gapAfter: 2 });
  write("Wortwinkel", { font: fonts.regular, size: 10, color: [0.6, 0.6, 0.6], align: "center", gapAfter: 8 });
  if (input.clips.length === 0) write("Noch keine Ausschnitte.", { font: fonts.italic, size: 11, color: [0.4, 0.4, 0.4], gapBefore: 12 });

  input.clips.forEach((clip, i) => {
    if (i > 0) rule();
    else y -= 8;
    // Titel und erster Namensblock zusammenhalten
    space(90);
    if (clip.title) write(clip.title, { font: fonts.bold, size: 15, gapBefore: 6, gapAfter: 2 });
    if (clip.meta) write(clip.meta, { font: fonts.italic, size: 9.5, color: [0.5, 0.5, 0.5], gapAfter: 4 });
    if (clip.note) write(clip.note, { font: fonts.italic, size: 10.5, color: [0.35, 0.35, 0.35], gapAfter: 4 });
    for (const item of clip.items) {
      write(`${item.author}${item.at ? `, ${item.at}` : ""}`, { font: fonts.bold, size: 9.5, color: [0.42, 0.24, 0.29], gapBefore: 10 });
      write(item.quote && !/^[„“"»]/.test(item.text) ? `„${item.text}“` : item.text, { font: item.quote ? fonts.italic : fonts.regular, size: 11, indent: item.quote ? 14 : 0 });
    }
  });

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const label = `${i + 1} / ${pages.length}`;
    const w = fonts.regular.widthOfTextAtSize(label, 9);
    p.drawText(label, { x: (PAGE_W - w) / 2, y: 28, size: 9, font: fonts.regular, color: rgb(0.6, 0.6, 0.6) });
  });
  return doc.save();
}
