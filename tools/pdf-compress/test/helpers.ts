import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFStream, type PDFContext, type PDFPage, type PDFRef } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { compress, load, type Options, type Outcome, type Progress, type Recode } from '../src/engine/compress.ts';

export const n = PDFName.of;
/** What goes into a dictionary, written the short way. */
type Entries = NonNullable<Parameters<PDFContext['stream']>[1]>;

/** A file made on the spot, saved the loose way old programs save. */
export async function make(build: (doc: PDFDocument) => void | Promise<void>): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  await build(doc);
  return doc.save({ useObjectStreams: false });
}

/**
 * Bytes that pass for a JPEG wherever only its frame is read: the size and the samples a
 * pixel that it claims, then filler up to `length`. `notes` go in as a camera would add them.
 */
export function fakeJpeg(width: number, height: number, components: number, length: number, notes: number[][] = []): Uint8Array {
  const segment = (marker: number, content: number[]) => [0xff, marker, (content.length + 2) >> 8, (content.length + 2) & 0xff, ...content];
  const parts = Array.from({ length: components }, (_, index) => index + 1);
  const head = [
    0xff, 0xd8,
    ...notes.flatMap(([marker, ...content]) => segment(marker!, content)),
    ...segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, components, ...parts.flatMap((id) => [id, 0x11, 0])]),
    ...segment(0xda, [components, ...parts.flatMap((id) => [id, 0]), 0, 63, 0]),
  ];
  const bytes = new Uint8Array(Math.max(length, head.length + 2));
  // Filler that no two pictures share, and that never looks like a marker.
  for (let at = 0; at < bytes.length; at++) bytes[at] = (at * 31 + width + length) % 251;
  bytes.set(head);
  bytes.set([0xff, 0xd9], bytes.length - 2);
  return bytes;
}

/** A picture kept in the file, for pages to show by name. */
export function picture(doc: PDFDocument, bytes: Uint8Array, entries: Entries): PDFRef {
  return doc.context.register(PDFRawStream.of(doc.context.obj({ Type: 'XObject', Subtype: 'Image', BitsPerComponent: 8, ...entries }), bytes));
}

export function jpeg(doc: PDFDocument, width: number, height: number, length: number, entries: Entries = {}): PDFRef {
  const space = 'ColorSpace' in entries ? {} : { ColorSpace: 'DeviceRGB' };
  return picture(doc, fakeJpeg(width, height, 3, length), { Width: width, Height: height, Filter: 'DCTDecode', ...space, ...entries });
}

/** A page with content written by hand, and the pictures it may show by name. */
export function page(doc: PDFDocument, size: [number, number], content: string, pictures: Record<string, PDFRef> = {}): PDFPage {
  const added = doc.addPage(size);
  added.node.set(n('Contents'), doc.context.register(doc.context.flateStream(content)));
  added.node.set(n('Resources'), doc.context.obj({ XObject: pictures }));
  return added;
}

/** A4 pages, each filled by a picture of its own: what a scanner makes. */
export function scan(doc: PDFDocument, pages: number, width = 2480, height = 3508, length = 1_500_000): void {
  for (let index = 0; index < pages; index++) {
    page(doc, [595, 842], 'q 595 0 0 842 0 0 cm /Im0 Do Q', { Im0: jpeg(doc, width, height, length + index) });
  }
}

export interface Call {
  width: number;
  height: number;
  quality: number;
  form: string;
  components: number;
}

/**
 * Stands in for the browser. What it "makes" takes bytes in proportion to the pixels, and
 * more of them the higher the quality, which is about how a real JPEG behaves.
 */
export function codec(bytesPerPixel = 0.12): { recode: Recode; calls: Call[] } {
  const calls: Call[] = [];
  const recode: Recode = async ({ form, components }, { width, height }, quality) => {
    calls.push({ width, height, quality, form, components });
    return fakeJpeg(width, height, components, Math.round(width * height * bytesPerPixel * quality ** 2));
  };
  return { recode, calls };
}

export interface Run extends Outcome {
  /** The file that came out: the new one, or the original if nothing smaller could be made. */
  file: Uint8Array;
  size: number;
  /** How far each pass over the pictures got. */
  passes: Progress[];
}

export async function run(bytes: Uint8Array, limit: number, recode: Recode, more: Partial<Options> & { password?: string | null } = {}): Promise<Run> {
  const passes: Progress[] = [];
  const outcome = await compress(await load(bytes.slice(), more.password), bytes.length, {
    limit, recode, ...more, onProgress: (progress) => (passes[progress.attempt - 1] = progress),
  });
  const file = outcome.bytes ?? bytes;
  return { ...outcome, file, size: file.length, passes };
}

/** The picture a page shows under this name, as it stands in a file. */
export async function shownOn(bytes: Uint8Array, name: string, pageIndex = 0): Promise<PDFRawStream> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages()[pageIndex]!.node.Resources()!.lookup(n('XObject'), PDFDict).lookup(n(name), PDFStream) as PDFRawStream;
}

export const numberOf = (stream: PDFRawStream, key: string) => Number(String(stream.dict.lookup(n(key))));

export async function texts(bytes: Uint8Array, password?: string): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), password, verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: doc.numPages }, async (_, index) => {
    const { items } = await (await doc.getPage(index + 1)).getTextContent();
    return items.map((item) => ('str' in item ? item.str : '')).join('');
  }));
}
