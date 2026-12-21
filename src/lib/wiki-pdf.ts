import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { PAGE_H, PAGE_W, MARGIN, TEXT_W, cleaner, wrap, type Fonts } from "@/lib/pdf-writer";

// Ganzes Wiki einer Welt als ein PDF (pdf-lib, Standardschrift wie beim Szenen-PDF: keine Emojis, keine Bilder).
// Titelseite, Inhaltsverzeichnis mit Seitenzahlen, dann jede Seite in der Reihenfolge der Seitenleiste.

export type WikiPdfBlock = { kind: "heading" | "sub" | "para" | "item" | "quote"; text: string };
export type WikiPdfPage = {
  title: string;
  // Ordnerpfad („Orte › Hafen“), leer = ohne Ordner
  trail: string;
  // Unterseite: 1 = Unterseite einer Seite, 2 = darunter …
  depth: number;
  typeLabel: string | null;
  lead: string | null;
  fields: { title: string; text: string }[];
  blocks: WikiPdfBlock[];
};
export type WikiPdfInput = { worldName: string; subtitle: string; pages: WikiPdfPage[] };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

// Wiki-Verweise und Erwähnungen lesbar machen: [[Seite|Text]] → Text, [[Seite]] → Seite, @[Name](id) → Name
export function plainWikiText(text: string): string {
  return text
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/@\[([^\]]+)\]\([0-9a-f-]{36}\)/gi, "$1");
}

// HTML des Editors in Absätze, Überschriften, Listenpunkte und Zitate zerlegen
export function htmlToBlocks(html: string): WikiPdfBlock[] {
  const marked = (html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<h[1-2]\b[^>]*>/gi, "\u0001heading\u0002")
    .replace(/<h[3-6]\b[^>]*>/gi, "\u0001sub\u0002")
    .replace(/<li\b[^>]*>/gi, "\u0001item\u0002")
    .replace(/<blockquote\b[^>]*>/gi, "\u0001quote\u0002")
    .replace(/<(p|div|pre|tr|figcaption)\b[^>]*>/gi, "\u0001para\u0002")
    .replace(/<\/blockquote>/gi, "\u0001qend\u0002")
    .replace(/<\/li>/gi, "\u0001iend\u0002")
    .replace(/<\/(h[1-6]|p|div|pre|tr|ul|ol|table|figcaption)>/gi, "\u0001end\u0002")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]*>/g, "");
  const blocks: WikiPdfBlock[] = [];
  let quote = false;
  let inItem = false;
  for (const chunk of marked.split("\u0001")) {
    const m = /^(heading|sub|item|quote|para|end|qend|iend)\u0002([\s\S]*)$/.exec(chunk);
    const tag = m ? m[1] : "para";
    const raw = m ? m[2] : chunk;
    if (tag === "quote") quote = true;
    else if (tag === "qend") quote = false;
    if (tag === "item") inItem = true;
    else if (tag === "iend") inItem = false;
    const text = plainWikiText(decode(raw))
      .split("\n")
      .map((l) => l.replace(/[ \t]+/g, " ").trim())
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (!text) continue;
    const kind: WikiPdfBlock["kind"] = tag === "heading" || tag === "sub" ? tag : inItem ? "item" : quote ? "quote" : "para";
    blocks.push({ kind, text });
  }
  return blocks;
}

export async function buildWikiPdf(input: WikiPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.TimesRoman),
    bold: await doc.embedFont(StandardFonts.TimesRomanBold),
    italic: await doc.embedFont(StandardFonts.TimesRomanItalic),
  };
  const clean = cleaner(fonts.regular);
  const title = `Wiki – ${input.worldName}`;
  doc.setTitle(clean(title));
  doc.setAuthor("Wortwinkel");
  doc.setLanguage("de");

  let page: PDFPage = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;
  const newPage = () => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN;
  };
  const space = (h: number) => {
    if (y - h < MARGIN) newPage();
  };
  function write(text: string, opts: { font: PDFFont; size: number; color?: [number, number, number]; indent?: number; gapBefore?: number; gapAfter?: number; bullet?: boolean }) {
    const { font, size, color = [0.13, 0.13, 0.13], indent = 0, gapBefore = 0, gapAfter = 0, bullet = false } = opts;
    const lines = wrap(clean(text), font, size, TEXT_W - indent);
    if (lines.length === 0) return;
    const lead = size * 1.4;
    y -= gapBefore;
    space(lead);
    lines.forEach((line, i) => {
      space(lead);
      if (bullet && i === 0) page.drawText("•", { x: MARGIN + indent - 10, y: y - size, size, font: fonts.regular, color: rgb(...color) });
      if (line) page.drawText(line, { x: MARGIN + indent, y: y - size, size, font, color: rgb(...color) });
      y -= lead;
    });
    y -= gapAfter;
  }

  // Inhalt: jede Wiki-Seite beginnt auf einer neuen Seite, Unterseiten folgen direkt darunter
  const startIndex: number[] = [];
  input.pages.forEach((p, i) => {
    if (i > 0) {
      if (p.depth === 0) newPage();
      else {
        space(120);
        y -= 18;
      }
    }
    startIndex.push(doc.getPageCount() - 1);
    if (p.trail) write(p.trail, { font: fonts.regular, size: 9, color: [0.55, 0.55, 0.55], gapAfter: 2 });
    write(p.title, { font: fonts.bold, size: p.depth === 0 ? 22 : 17, gapAfter: 2 });
    if (p.typeLabel) write(p.typeLabel, { font: fonts.italic, size: 10, color: [0.45, 0.45, 0.45], gapAfter: 4 });
    if (p.lead) write(p.lead, { font: fonts.italic, size: 12, color: [0.25, 0.25, 0.25], gapBefore: 4, gapAfter: 4 });
    if (p.fields.length > 0) {
      y -= 4;
      for (const f of p.fields) write(`${f.title}: ${plainWikiText(f.text)}`, { font: fonts.regular, size: 10, color: [0.3, 0.3, 0.3], indent: 8 });
      y -= 6;
    }
    for (const b of p.blocks) {
      if (b.kind === "heading") write(b.text, { font: fonts.bold, size: 14, gapBefore: 10, gapAfter: 2 });
      else if (b.kind === "sub") write(b.text, { font: fonts.bold, size: 12, gapBefore: 8, gapAfter: 1 });
      else if (b.kind === "item") write(b.text, { font: fonts.regular, size: 11, indent: 16, bullet: true });
      else if (b.kind === "quote") write(b.text, { font: fonts.italic, size: 11, indent: 16, color: [0.3, 0.3, 0.3], gapBefore: 4, gapAfter: 4 });
      else write(b.text, { font: fonts.regular, size: 11, gapAfter: 5 });
    }
    if (p.blocks.length === 0 && !p.lead && p.fields.length === 0) write("Noch leer.", { font: fonts.italic, size: 10, color: [0.55, 0.55, 0.55] });
  });

  // Inhaltsverzeichnis: eine Zeile je Wiki-Seite (gekürzt), Ordner als Zwischenzeile; vorne eingefügt
  type TocLine = { text: string; indent: number; folder: boolean; target: number | null };
  const toc: TocLine[] = [];
  let lastTrail: string | null = null;
  input.pages.forEach((p, i) => {
    if (p.depth === 0 && p.trail !== lastTrail) {
      toc.push({ text: p.trail || "Ohne Ordner", indent: 0, folder: true, target: null });
      lastTrail = p.trail;
    }
    toc.push({ text: p.title, indent: 12 + p.depth * 12, folder: false, target: startIndex[i] });
  });
  const TOC_SIZE = 10.5;
  const TOC_LEAD = TOC_SIZE * 1.5;
  const firstTocLines = Math.floor((PAGE_H - 2 * MARGIN - 40) / TOC_LEAD);
  const moreTocLines = Math.floor((PAGE_H - 2 * MARGIN) / TOC_LEAD);
  const tocPages = input.pages.length === 0 ? 0 : 1 + Math.max(0, Math.ceil((toc.length - firstTocLines) / moreTocLines));
  const front = 1 + tocPages;

  const cover = doc.insertPage(0, [PAGE_W, PAGE_H]);
  const center = (p: PDFPage, text: string, at: number, font: PDFFont, size: number, color: [number, number, number]) => {
    for (const [k, line] of wrap(clean(text), font, size, TEXT_W).entries()) {
      const w = font.widthOfTextAtSize(line, size);
      p.drawText(line, { x: (PAGE_W - w) / 2, y: at - k * size * 1.3, size, font, color: rgb(...color) });
    }
  };
  center(cover, "Wiki", PAGE_H - 250, fonts.regular, 14, [0.45, 0.45, 0.45]);
  center(cover, input.worldName, PAGE_H - 290, fonts.bold, 30, [0.13, 0.13, 0.13]);
  center(cover, input.subtitle, PAGE_H - 340, fonts.regular, 11, [0.45, 0.45, 0.45]);
  center(cover, "Wortwinkel", MARGIN + 20, fonts.regular, 10, [0.6, 0.6, 0.6]);

  let li = 0;
  for (let t = 0; t < tocPages; t++) {
    const p = doc.insertPage(1 + t, [PAGE_W, PAGE_H]);
    let ty = PAGE_H - MARGIN;
    if (t === 0) {
      p.drawText("Inhalt", { x: MARGIN, y: ty - 20, size: 20, font: fonts.bold, color: rgb(0.13, 0.13, 0.13) });
      ty -= 40;
    }
    const cap = t === 0 ? firstTocLines : moreTocLines;
    for (let n = 0; n < cap && li < toc.length; n++, li++) {
      const line = toc[li];
      const font = line.folder ? fonts.bold : fonts.regular;
      const num = line.target === null ? "" : String(line.target + front + 1);
      const numW = fonts.regular.widthOfTextAtSize(num, TOC_SIZE);
      let text = clean(line.text);
      const maxW = TEXT_W - line.indent - numW - 16;
      while (text.length > 1 && font.widthOfTextAtSize(text, TOC_SIZE) > maxW) text = `${text.slice(0, -2)}…`;
      if (line.folder) ty -= 4;
      p.drawText(text, { x: MARGIN + line.indent, y: ty - TOC_SIZE, size: TOC_SIZE, font, color: rgb(0.13, 0.13, 0.13) });
      if (num) p.drawText(num, { x: PAGE_W - MARGIN - numW, y: ty - TOC_SIZE, size: TOC_SIZE, font: fonts.regular, color: rgb(0.45, 0.45, 0.45) });
      ty -= TOC_LEAD;
    }
  }
  if (input.pages.length === 0) {
    const p = doc.getPage(1);
    p.drawText(clean("Noch keine Wiki-Seiten."), { x: MARGIN, y: PAGE_H - MARGIN - 14, size: 12, font: fonts.italic, color: rgb(0.4, 0.4, 0.4) });
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    if (i === 0) return;
    const label = `${i + 1} / ${pages.length}`;
    const w = fonts.regular.widthOfTextAtSize(label, 9);
    p.drawText(label, { x: (PAGE_W - w) / 2, y: 28, size: 9, font: fonts.regular, color: rgb(0.6, 0.6, 0.6) });
  });
  return doc.save();
}
