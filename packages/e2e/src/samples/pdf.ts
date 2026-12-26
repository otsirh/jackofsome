import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { PDFDocument, PDFFont, PDFPage } from '@cantoo/pdf-lib';
import type { TestFile } from '../files.ts';

/** Where a line of text starts: the foot of its first letter, in points from the top left corner of the page. */
export interface Line {
  text: string;
  x: number;
  y: number;
  /** In points, 14 if left out. */
  size?: number;
}

export interface PageSketch {
  /** Lines at places of their own, or a text that starts at the top of the page. */
  text?: string | Line[];
  /** Width and height in points, before the page is turned. A4 if left out. */
  size?: [width: number, height: number];
  /** The page is shown turned clockwise. What is on it turns with it. */
  rotate?: 90 | 180 | 270;
  /** Anything else, with pdf-lib itself. Its distances are from the bottom left corner. */
  draw?: (page: PDFPage, tools: { doc: PDFDocument; font: PDFFont }) => unknown;
}

export interface PdfOptions {
  /** The file asks for this before it opens. */
  password?: string;
  title?: string;
}

const A4: [number, number] = [595, 842];

/**
 * A PDF like the ones programs make, from a short description of its pages. A page can be just its text.
 * The font has Cyrillic in it. For damaged and odd files see `rawPdf`.
 */
export async function pdf(name: string, pages: (string | PageSketch)[], { password, title }: PdfOptions = {}): Promise<TestFile> {
  // Large, and most tests do without them.
  const [{ degrees, PDFDocument }, { default: fontkit }] = await Promise.all([import('@cantoo/pdf-lib'), import('@cantoo/fontkit')]);
  // The same file every time: no time of making in it, and no random name for the font.
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(readFont(), { subset: true, customName: 'Arimo' });
  if (title !== undefined) doc.setTitle(title);

  for (const sketch of pages) {
    const { text = [], size = A4, rotate, draw } = typeof sketch === 'string' ? { text: sketch } : sketch;
    const page = doc.addPage(size);
    const lines: Line[] = typeof text === 'string' ? text.split('\n').map((line, index) => ({ text: line, x: 60, y: 80 + index * 22 })) : text;
    for (const line of lines) page.drawText(line.text, { x: line.x, y: size[1] - line.y, size: line.size ?? 14, font });
    await draw?.(page, { doc, font });
    if (rotate) page.setRotation(degrees(rotate));
  }
  if (password !== undefined) doc.encrypt({ userPassword: password, ownerPassword: `${password}, to change it` });
  return { name, bytes: await doc.save() };
}

/** The file of a font, with Latin and Cyrillic letters. It is there on every computer. */
export function readFont(): Uint8Array {
  return readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf'));
}
