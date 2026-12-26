import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { inflateSync } from 'node:zlib';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { TestFile } from './files.ts';

/** Everything is in points, from the top left corner of the page as a person sees it: turned and cropped. */
export interface PdfText {
  text: string;
  /** Where the first letter starts, at its foot. */
  x: number;
  y: number;
  width: number;
  size: number;
  /** 0 for text that a person reads without turning their head, then clockwise in degrees. */
  angle: number;
}

export interface PdfAnnotation {
  /** `Widget` for a field, `Link`, `Highlight`, `Stamp` and so on. */
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** For a field: its name and what is in it. */
  field?: string;
  value?: string | string[] | null;
  /** For a link that leads out of the file. */
  url?: string;
  /** For a comment. */
  contents?: string;
}

export interface PdfPage {
  width: number;
  height: number;
  rotate: number;
  /** The part of the sheet that is shown, as the file says it: left, bottom, right and top, in points from the bottom left corner. */
  box: number[];
  /** All the text of the page, each line on a line of its own. */
  text: string;
  /** The same text in the pieces it is written in. */
  items: PdfText[];
  annotations: PdfAnnotation[];
}

export interface PdfContent {
  pages: PdfPage[];
  /** What the file says about itself, such as `Title`. */
  info: Record<string, unknown>;
  /** Whether it is locked, with a password or only against changes. */
  isLocked: boolean;
  /** The files that readers list beside the pages, by name, with one character for each byte of them. */
  attached: Record<string, string>;
}

/** Where pdf.js is, with the files it reads beside its code. */
export const PDFJS_FOLDER = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));

/** Reads a PDF with the same pdf.js as the site, but here and not in the browser. */
export async function readPdf(file: Pick<TestFile, 'bytes'>, { password }: { password?: string } = {}): Promise<PdfContent> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const folder = (name: string) => join(PDFJS_FOLDER, name) + sep;
  const task = pdfjs.getDocument({
    data: new Uint8Array(file.bytes), // It keeps what it is given, and takes nothing but this.
    password,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    cMapUrl: folder('cmaps'),
    standardFontDataUrl: folder('standard_fonts'),
  });
  try {
    const doc: PDFDocumentProxy = await task.promise;
    const pages: PdfPage[] = [];
    for (let number = 1; number <= doc.numPages; number++) pages.push(await readPage(await doc.getPage(number), pdfjs.Util.transform));
    const info = (await doc.getMetadata()).info as Record<string, unknown>;
    return { pages, info, isLocked: Boolean(info.EncryptFilterName), attached: await readAttached(doc) };
  } finally {
    await task.destroy();
  }
}

async function readAttached(doc: PDFDocumentProxy): Promise<Record<string, string>> {
  const files = ((await doc.getAttachments()) ?? new Map()) as Map<string, { filename: string }>;
  const contents = [...files].map(async ([key, { filename }]) => [filename, Buffer.from((await doc.getAttachmentContent(key))!).toString('latin1')] as const);
  return Object.fromEntries(await Promise.all(contents));
}

type Matrix = [number, number, number, number, number, number];

async function readPage(page: PDFPageProxy, transform: (a: number[], b: number[]) => number[]): Promise<PdfPage> {
  const view = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const items = content.items.filter((item) => 'str' in item);
  const annotations = (await page.getAnnotations()) as Record<string, unknown>[];
  return {
    width: round(view.width),
    height: round(view.height),
    rotate: page.rotate,
    box: page.view,
    text: items.map((item) => item.str + (item.hasEOL ? '\n' : '')).join(''),
    items: items.filter((item) => item.str.trim() !== '').map((item) => {
      const [a, b, c, d, x, y] = transform(view.transform, item.transform) as Matrix;
      return { text: item.str, x: round(x), y: round(y), width: round(item.width), size: round(Math.hypot(c, d)), angle: (Math.round((Math.atan2(b, a) * 180) / Math.PI) + 360) % 360 };
    }),
    annotations: annotations.map((data) => {
      const [left, bottom, right, top] = data.rect as [number, number, number, number];
      const [x1, y1] = view.convertToViewportPoint(left, bottom) as [number, number];
      const [x2, y2] = view.convertToViewportPoint(right, top) as [number, number];
      const optional = { field: data.fieldName, value: data.fieldValue, url: data.url, contents: (data.contentsObj as { str: string } | undefined)?.str || undefined };
      return {
        type: String(data.subtype),
        x: round(Math.min(x1, x2)), y: round(Math.min(y1, y2)), width: round(Math.abs(x2 - x1)), height: round(Math.abs(y2 - y1)),
        ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
      };
    }),
  };
}

/** To a hundredth of a point, so that numbers can be compared. */
const round = (value: number) => Math.round(value * 100) / 100;

/**
 * All that is in the file, readable by whoever takes it apart, with one character for each byte: its own bytes, what is
 * packed in its streams, and what a program packed by itself before it put it there. What was removed from a document must
 * not be anywhere in here.
 */
export function unpackPdf(file: Pick<TestFile, 'bytes'>): string {
  const parts = [Buffer.from(file.bytes)];
  // The list gets longer on the way. Whatever is found in it is looked through like the file itself.
  for (const part of parts) {
    for (let at = 0; at + 1 < part.length; at++) {
      // What is deflated begins with two bytes that are told by this (RFC 1950, 2.2). Unpacking stops by itself where it
      // ends. The highest bit is never set: without that, every pixel of a light gray would be tried.
      if ((part[at]! & 0x8f) !== 8 || part.readUInt16BE(at) % 31 !== 0) continue;
      try {
        parts.push(inflateSync(part.subarray(at)));
      } catch {
        // They stand here by chance.
      }
    }
  }
  return parts.map((part) => part.toString('latin1')).join('\n');
}
