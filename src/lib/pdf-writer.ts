import { type PDFFont } from "pdf-lib";

// Gemeinsame Bausteine der PDF-Erzeugung (pdf-lib ohne React): Seitenmaße, Zeichenbereinigung für die Standardschriften und Zeilenumbruch.
// Die Standardschriften (Times) können nur Latin-1/WinAnsi: Umlaute, ß und typografische Anführungszeichen gehen,
// Emojis und Sonderzeichen werden durch „?“ ersetzt beziehungsweise weggelassen.

export const PAGE_W = 595.28;
export const PAGE_H = 841.89;
export const MARGIN = 56;
export const TEXT_W = PAGE_W - 2 * MARGIN;

export type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont };

export function cleaner(font: PDFFont) {
  const allowed = new Set(font.getCharacterSet());
  return (text: string) =>
    Array.from(text.replace(/\u00a0/g, " ").replace(/[\u200b-\u200f\u2060\ufe0e\ufe0f\u{1f3fb}-\u{1f3ff}]/gu, ""))
      .map((ch) => {
        if (ch === "\n" || ch === "\t") return ch === "\t" ? " " : ch;
        if (allowed.has(ch.codePointAt(0)!)) return ch;
        // Emojis und andere nicht darstellbare Zeichen: weglassen (ein „?“ pro Zeichen wäre unruhig)
        return (ch.codePointAt(0)! > 0xffff || /\p{Extended_Pictographic}/u.test(ch)) ? "" : "?";
      })
      .join("");
}

export function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let line = "";
    for (let word of words) {
      // Sehr lange Wörter (Adressen) hart umbrechen
      while (font.widthOfTextAtSize(word, size) > maxWidth) {
        let cut = word.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > maxWidth) cut--;
        if (line) {
          lines.push(line);
          line = "";
        }
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= maxWidth) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

