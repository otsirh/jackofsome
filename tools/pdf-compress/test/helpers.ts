import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFStream, type PDFContext, type PDFPage, type PDFRef } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { compress, load, type Options, type Outcome, type Progress, type Recode } from '../src/engine/compress.ts';

export const n = PDFName.of;
/** What goes into a dictionary, written the short way. */
export type Entries = NonNullable<Parameters<PDFContext['stream']>[1]>;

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

/** Bytes that do not pack: what a photo or a font looks like to the file. */
export function noise(length: number, seed = 1): Uint8Array {
  return new Uint8Array(length).map(() => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 24);
}

/** What a PNG writer does to rows: each byte becomes how far it is from a guess, with the way of guessing in front of the row. */
export function guessed(samples: Uint8Array, row: number, step: number, ways: number[]): Uint8Array {
  const out = new Uint8Array(samples.length + samples.length / row);
  for (let y = 0; y < samples.length / row; y++) {
    const way = ways[y % ways.length]!;
    out[y * (row + 1)] = way;
    for (let x = 0; x < row; x++) {
      const left = x >= step ? samples[y * row + x - step]! : 0;
      const above = y > 0 ? samples[(y - 1) * row + x]! : 0;
      const corner = x >= step && y > 0 ? samples[(y - 1) * row + x - step]! : 0;
      const paeth = () => {
        const [a, b, c] = [Math.abs(above - corner), Math.abs(left - corner), Math.abs(left + above - 2 * corner)];
        return a <= b && a <= c ? left : b <= c ? above : corner;
      };
      const guess = [0, left, above, Math.floor((left + above) / 2), paeth()][way]!;
      out[y * (row + 1) + 1 + x] = samples[y * row + x]! - guess;
    }
  }
  return out;
}

/** Four bytes as five letters, the way PostScript keeps its files readable. */
export function ascii85(bytes: Uint8Array): Uint8Array {
  let text = '';
  for (let at = 0; at < bytes.length; at += 4) {
    const some = [...bytes.subarray(at, at + 4)];
    let value = [0, 1, 2, 3].reduce((sum, index) => sum * 256 + (some[index] ?? 0), 0);
    let letters = '';
    for (let index = 0; index < 5; index++, value = Math.floor(value / 85)) letters = String.fromCharCode(33 + (value % 85)) + letters;
    text += value === 0 && some.length === 4 && letters === '!!!!!' ? 'z' : letters.slice(0, some.length + 1);
  }
  return new TextEncoder().encode(`${text}~>`);
}

/** The packing of old programs, without ever using what it remembers: every byte as a code of nine bits. */
export function lzw(bytes: Uint8Array): Uint8Array {
  const codes = [...bytes].flatMap((byte, at) => (at % 200 === 0 ? [256, byte] : [byte]));
  const bits = [...codes, 257].map((code) => code.toString(2).padStart(9, '0')).join('');
  return Uint8Array.from(bits.match(/.{1,8}/g)!, (eight) => parseInt(eight.padEnd(8, '0'), 2));
}

/** Codes of LZW, each in as many bits as the reader of it expects by then. `early`: how many codes sooner than it has to a code gets another bit. */
export function asCodes(codes: number[], early = 1): Uint8Array {
  const out: number[] = [];
  let [bits, held, sent] = [0, 0, 0];
  for (const code of codes) {
    // The next code that the reader is to give away, which it does with every code but the first.
    const next = 257 + Math.max(1, sent) + early;
    const width = next >= 2048 ? 12 : next >= 1024 ? 11 : next >= 512 ? 10 : 9;
    bits = ((bits & 0xff) << width) | code;
    for (held += width; held >= 8; held -= 8) out.push((bits >> (held - 8)) & 0xff);
    sent = code === 256 ? 0 : sent + 1;
  }
  if (held > 0) out.push((bits << (8 - held)) & 0xff);
  return Uint8Array.from(out);
}

/** The same packing as programs do it: a piece that has come before gets a code, and when all are given away it begins anew. */
export function lzwInFull(bytes: Uint8Array, early = 1): Uint8Array {
  const out = [256];
  const codes = new Map<string, number>();
  let piece = '';
  const codeOf = (text: string) => codes.get(text) ?? text.charCodeAt(0);
  for (const byte of bytes) {
    const longer = piece + String.fromCharCode(byte);
    if (longer.length === 1 || codes.has(longer)) {
      piece = longer;
      continue;
    }
    out.push(codeOf(piece));
    codes.set(longer, 258 + codes.size);
    if (codes.size === 4094 - 258) {
      out.push(256);
      codes.clear();
    }
    piece = String.fromCharCode(byte);
  }
  return asCodes([...out, ...(piece ? [codeOf(piece)] : []), 257], early);
}

/** Two letters a byte. */
export const hex = (bytes: Uint8Array): Uint8Array => new TextEncoder().encode(`${Buffer.from(bytes).toString('hex')}>`);

/** Runs of the same byte as a count and that byte, and everything else as a count and the bytes. */
export function runs(bytes: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let at = 0; at < bytes.length; ) {
    let same = 1;
    while (same < 128 && bytes[at + same] === bytes[at]) same++;
    if (same > 1) {
      out.push(257 - same, bytes[at]!);
      at += same;
      continue;
    }
    let count = 1;
    while (count < 128 && at + count < bytes.length && bytes[at + count] !== bytes[at + count + 1]) count++;
    out.push(count - 1, ...bytes.subarray(at, at + count));
    at += count;
  }
  return Uint8Array.from([...out, 128]);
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
  const found: string[] = [];
  // One after another: asked for all at once, pdf.js does not find a page that is listed twice.
  for (let number = 1; number <= doc.numPages; number++) {
    const { items } = await (await doc.getPage(number)).getTextContent();
    found.push(items.map((item) => ('str' in item ? item.str : '')).join(''));
  }
  return found;
}
