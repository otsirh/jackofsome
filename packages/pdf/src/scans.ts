import { drawObject, PDFArray, PDFDict, PDFDocument, PDFName, PDFObjectCopier, PDFRawStream, PDFRef, type PDFObject } from '@cantoo/pdf-lib';
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { Digest } from './digest.ts';
import { jbig2 } from './jbig2.ts';
import { openPlainly } from './open.ts';
import { TOLD_APART } from './shown.ts';

const name = PDFName.of;
const [FILTER, PARMS, SHAPES, LENGTH] = [name('Filter'), name('DecodeParms'), name('JBIG2Globals'), name('Length')];
/** A scan that cannot be read: it begins with shapes, and there are none. Anything shorter than this pdf.js takes for a white one. */
const UNREADABLE = new Uint8Array(11);

/** Scans that are made of the same shapes, by what these are. */
export type Scans = ReadonlyMap<string, PDFRef[]>;

/**
 * The scans in a file that do not have what they are made of in themselves. Some programs take a scanned page apart into
 * shapes, a letter or the stroke of a pen, and write each of them only once for many pages. With `last` it is only about the
 * ones with a higher number.
 */
export function scansIn({ context }: PDFDocument, last = 0): Scans {
  const scans = new Map<string, PDFRef[]>();
  const known = new Map<PDFRef, PDFRef[]>();
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    const place = ref.objectNumber > last ? shapesOf(object) : undefined;
    const shapes = place && context.lookup(place);
    if (!place || !(shapes instanceof PDFRawStream)) continue;
    let alike = known.get(place);
    if (!alike) {
      // The same shapes may be in several places: in a file that was put together from single pages each page has those of all.
      const digest = new Digest();
      digest.bytes(shapes.getContents());
      alike = scans.get(`${digest}`) ?? [];
      scans.set(`${digest}`, alike);
      known.set(place, alike);
    }
    alike.push(ref);
  }
  return scans;
}

/** Where the shapes are that a scan is made of, if it does not have them in itself. */
function shapesOf(scan: PDFObject | undefined): PDFRef | undefined {
  const says = scan instanceof PDFRawStream ? scan.dict.lookup(PARMS) : undefined;
  // If it is packed in several ways, this is a list.
  const all = says instanceof PDFArray ? says.asArray().map((_, index) => says.lookup(index)) : [says];
  return all.map((one) => (one instanceof PDFDict ? one.get(SHAPES) : undefined)).find((one) => one instanceof PDFRef);
}

/** What pdf.js makes of a scan: eight dots in a byte. None if it cannot be read, and one without dots if there is nothing in it. */
type Picture = { data: Uint8Array; width: number; height: number } | null | undefined;

/**
 * The scans in a new file that were parted from some that are made of the same shapes. `before` is what there was in the file
 * that they come from. If the new one has those of other files as well, they are the ones with a higher number than `last`.
 */
export const partedScans = (result: PDFDocument, before: Scans, last?: number): PDFRef[] =>
  [...scansIn(result, last)].flatMap(([shapes, scans]) => (scans.length === before.get(shapes)?.length ? [] : scans));

/**
 * The shapes in a new file are also those of the scans that are not in it: a name that somebody wrote by hand, and every
 * letter of a page. So the scans that were parted from others are written anew, dot by dot as pdf.js shows them, and the
 * shapes are taken out.
 */
export async function rewriteScans(result: PDFDocument, scans: PDFRef[], givenUp?: AbortSignal): Promise<void> {
  if (scans.length === 0) return;
  const { context } = result;
  const { doc, close } = await openPlainly(await alone(result, scans), null, TOLD_APART, givenUp);
  try {
    for (const [index, ref] of scans.entries()) {
      givenUp?.throwIfAborted();
      const scan = context.lookup(ref) as PDFRawStream;
      const page = await doc.getPage(index + 1);
      const { fnArray, argsArray } = await page.getOperatorList();
      const [drawn] = (argsArray[fnArray.indexOf(OPS.paintImageXObject)] ?? []) as [string?];
      const picture = drawn === undefined ? null : await new Promise<Picture>((resolve) => page.objs.get(drawn, resolve));
      page.cleanup();

      const place = shapesOf(scan)!;
      for (const old of [scan, context.lookup(place)]) {
        // How long it is may be written in a place of its own, and the more shapes there are, the longer are both.
        const length = old instanceof PDFRawStream && old.dict.get(LENGTH);
        if (length instanceof PDFRef) context.delete(length);
      }
      context.delete(place);
      scan.dict.set(FILTER, name('JBIG2Decode'));
      scan.dict.delete(PARMS);
      context.assign(ref, PDFRawStream.of(scan.dict, written(picture)));
    }
  } finally {
    close();
  }
}

function written(picture: Picture): Uint8Array {
  // Nobody has seen anything of it, so nothing of it comes along.
  if (!picture) return UNREADABLE;
  return picture.data.length === 0 ? picture.data : jbig2(picture.data, picture.width, picture.height);
}

/** A file with each of these scans on a page of its own. Nothing is said there of colours, masks and the like, so its dots are shown as they are. */
async function alone({ context }: PDFDocument, scans: PDFRef[]): Promise<Uint8Array> {
  const result = await PDFDocument.create({ updateMetadata: false });
  const copier = PDFObjectCopier.for(context, result.context);
  for (const ref of scans) {
    const { dict, contents } = context.lookup(ref) as PDFRawStream;
    const scan = result.context.stream(contents, { Type: 'XObject', Subtype: 'Image', ColorSpace: 'DeviceGray', BitsPerComponent: 1 });
    for (const key of [name('Width'), name('Height'), FILTER, PARMS]) {
      const value = dict.get(key);
      if (value) scan.dict.set(key, copier.copy(value));
    }
    const page = result.addPage();
    page.pushOperators(drawObject(page.node.newXObject('Scan', result.context.register(scan))));
  }
  return result.save();
}
