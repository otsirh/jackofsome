import { PDFCatalog, PDFName, PDFPageLeaf, PDFStream, type PDFDocument } from '@cantoo/pdf-lib';
import { mendList } from '@jackofsome/pdf/lost-pages';
import { loadMended } from '@jackofsome/pdf/odd-form';
import { keepOnce } from '@jackofsome/pdf/same';
import { isSigned } from '@jackofsome/pdf/signatures';
import { save as write } from '@jackofsome/pdf/write';
import { readJpeg, withoutNotes } from './jpeg.ts';
import { COARSEST, densityOf, levels, sizeAt, type Level } from './levels.ts';
import { pack } from './pack.ts';
import { findPictures, pixelsOf, withJpeg, type Picture, type Pixels } from './pictures.ts';
import { shownSizes } from './shown.ts';

/**
 * Makes a JPEG of a picture at a size and a quality, with as many samples a pixel as it came
 * with. Null if it cannot. One that has no room for this size may make a smaller picture, but
 * below `least` nobody could read it any more, and it is not taken.
 */
export type Recode = (pixels: Pixels, size: Size, quality: number, least: Size) => Promise<Uint8Array | null>;

interface Size {
  width: number;
  height: number;
}

export interface Progress {
  /** Which pass over the pictures this is, from 1. Each tries another level. */
  attempt: number;
  /** The picture being worked on, from 1, and how many there are. */
  picture: number;
  pictures: number;
}

export interface Options {
  /** Bytes the new file should fit in. */
  limit: number;
  recode: Recode;
  signal?: AbortSignal;
  onProgress?: (progress: Progress) => void;
}

export interface Outcome {
  /** The new file. Null if none could be made that is smaller than the original. */
  bytes: Uint8Array | null;
  /** How many pictures in it were stored again, with some loss. */
  recoded: number;
  /** How many pictures of a kind that can be stored again were not, because that went wrong: the browser may be short of memory. */
  failed: number;
  /** How many others were not because they are not whole: they were cut off or damaged before they came into the file. */
  broken: number;
  /** Bytes of everything that is never touched: text, fonts, drawings, pictures of other kinds. */
  rest: number;
  /** Whether something was left out that no reader shows, but the program that made the file would look for. */
  leftOut: boolean;
  /** Whether it carries a digital signature, which does not hold for the new file. */
  signed: boolean;
}

/**
 * Opens a file for `compress`. The bytes are copied, so the caller can let go of them at
 * once. The password is null for a file that is not locked, as `openDocument` tells, and so it
 * does whether the pages have to be listed anew. That gives a copy in which this is done, with
 * a form that pdf.js can read, but one of many files is read again as it came.
 */
export const load = async (bytes: Uint8Array, password: string | null = null, isRelisted = false, signal?: AbortSignal): Promise<PDFDocument> =>
  loadMended(isRelisted ? (await mendList(bytes, password, signal)).bytes : bytes, password, signal);

/** Written whole and anew. */
const save = (doc: PDFDocument) => write(doc, { rewrite: true });

/** What a step down the levels usually leaves of the pictures. */
const STEP = 0.8;
/** A file this close under the limit is not worth another pass to get closer. */
const NEAR = 0.8;
/** After this many passes the search settles for what fits, if anything does by then. */
const PASSES = 5;
/**
 * A picture is stored again, and loses a little, only if that gains something: a level as fine
 * as the picture already is gives back about the same bytes, and those are not worth any loss.
 */
const GAIN = 0.95;

/**
 * Makes the file fit in `limit` bytes by storing its pictures again, smaller and more roughly,
 * and only as much as the limit asks for. Text, fonts and drawings stay as they are, so the
 * limit may be out of reach: then what comes back is the smallest file this can make.
 * `original` is the size of the file that `doc` was opened from. The document is changed.
 */
export async function compress(doc: PDFDocument, original: number, options: Options): Promise<Outcome> {
  const signed = isSigned(doc);
  // Many programs pack a file loosely, or put the same thing into it for every page, and some leave in it what no page
  // shows any more. Without all that it is often a good deal smaller with nothing lost.
  await keepOnce(doc);
  await pack(doc, options.signal);
  const packed = await save(doc);
  const without = packed.length > options.limit ? await leaveOutPrivate(doc, Math.max(options.limit, packed.length * GAIN)) : null;
  const plain = without ?? packed;
  const leftOut = without !== null;
  const pictures = findPictures(doc);
  if (plain.length <= options.limit || pictures.length === 0) {
    const stored = pictures.reduce((sum, picture) => sum + picture.stream.contents.length, 0);
    return { bytes: plain.length < original ? plain : null, recoded: 0, failed: 0, broken: 0, rest: plain.length - stored, leftOut, signed };
  }
  const rest = await sizeAround(doc, pictures);
  // Not waited for here, so that the files written above are let go of while the pictures are worked on.
  return search(doc, pictures, original, rest, options).then((found) => ({ ...found, leftOut, signed }));
}

/** Where a program keeps what is only for itself: Illustrator all of the drawing, and Photoshop all of the layers. */
const PRIVATE = PDFName.of('PieceInfo');

/**
 * Writes the file without what programs keep in it for themselves. No reader shows any of that, and often it is most of
 * the file, so it goes before a picture gets any coarser. But whoever wants to go on with the drawing would miss it: if
 * the file does not get as small as asked for, it stays, and nothing is given back.
 */
async function leaveOutPrivate(doc: PDFDocument, goal: number): Promise<Uint8Array | null> {
  const objects = doc.context.enumerateIndirectObjects();
  const holders = objects.flatMap(([, object]) => {
    // Not in just any list, where the word may be the name that somebody gave a picture.
    const dict = object instanceof PDFStream ? object.dict : object instanceof PDFPageLeaf || object instanceof PDFCatalog ? object : null;
    const value = dict?.get(PRIVATE);
    return dict && value ? [{ dict, value }] : [];
  });
  if (holders.length === 0) return null;
  for (const { dict } of holders) dict.delete(PRIVATE);
  const bytes = await save(doc);
  if (bytes.length <= goal) return bytes;
  // What only this led to was thrown away before the file was written.
  for (const [ref, object] of objects) doc.context.assign(ref, object);
  for (const { dict, value } of holders) dict.set(PRIVATE, value);
  return null;
}

/**
 * How many bytes the file takes besides its pictures. Their palettes do not count: each goes along with the picture that has its colours from there.
 * If there are many of them, it may be only this that leaves the pictures any room within the limit.
 */
async function sizeAround(doc: PDFDocument, pictures: Picture[]): Promise<number> {
  const objects = doc.context.enumerateIndirectObjects();
  for (const picture of pictures) doc.context.assign(picture.ref, withJpeg(doc, picture, new Uint8Array(), picture.width, picture.height));
  const { length } = await save(doc);
  // What only the old ones need was thrown away before the file was written.
  for (const [ref, object] of objects) doc.context.assign(ref, object);
  return length;
}

interface Attempt {
  /** The file, if the pass was finished. */
  bytes: Uint8Array | null;
  /** Its size: measured if the pass was finished, and otherwise guessed from the pictures it got to. */
  size: number;
  /** What the level makes of the pictures, guessed likewise. Also of those left as they were for gaining too little. */
  made: number;
  recoded: number;
  failed: number;
  broken: number;
}

/** Finds the mildest level at which the file fits, or settles for the harshest. */
async function search(doc: PDFDocument, pictures: Picture[], original: number, rest: number, { limit, recode, signal, onProgress }: Options): Promise<Omit<Outcome, 'leftOut' | 'signed'>> {
  const shown = shownSizes(doc);
  const density = new Map(pictures.map((picture) => [picture, densityOf(picture, shown.get(picture.ref))]));
  const ladder = levels(Math.max(...density.values()));
  // The largest first: they show soonest that a level is not enough.
  pictures.sort((a, b) => b.stream.contents.length - a.stream.contents.length);
  const stored = pictures.reduce((sum, picture) => sum + picture.stream.contents.length, 0);
  const objects = doc.context.enumerateIndirectObjects();

  /** The picture as a JPEG at a level, or why there is none. */
  const again = async (picture: Picture, level: Level) => {
    let pixels: Pixels | null;
    try {
      pixels = await pixelsOf(picture, signal);
    } catch {
      // There is no room to unpack them in, and the next picture may be smaller. Or the work was given up, which is noticed before that one.
      return 'failed';
    }
    if (!pixels) return 'broken';
    const sized = (most: number) => sizeAt(picture, density.get(picture)!, most);
    const least = sized(COARSEST);
    const jpeg = await recode(pixels, sized(level.density), level.quality, least);
    const made = jpeg && readJpeg(jpeg);
    if (!made || made.components !== picture.components || made.width > picture.width || made.height > picture.height) return 'failed';
    if (made.width < least.width || made.height < least.height) return 'failed';
    return { bytes: withoutNotes(jpeg), width: made.width, height: made.height };
  };

  let passes = 0;
  /** One pass over the pictures. Given up as soon as the level proves too mild, unless told to go on to the end. */
  const attempt = async (level: Level, toTheEnd: boolean): Promise<Attempt> => {
    passes++;
    let size = rest;
    let made = 0;
    let seen = 0;
    let recoded = 0;
    let failed = 0;
    let broken = 0;
    // An earlier pass may have left its own pictures here, and thrown away what only the old ones need, such as a palette.
    for (const [ref, object] of objects) doc.context.assign(ref, object);
    for (const [index, picture] of pictures.entries()) {
      signal?.throwIfAborted();
      onProgress?.({ attempt: passes, picture: index + 1, pictures: pictures.length });
      const result = await again(picture, level);
      if (result === 'failed') failed++;
      if (result === 'broken') broken++;
      const jpeg = typeof result === 'string' ? null : result;
      const smaller = jpeg && jpeg.bytes.length <= picture.stream.contents.length * GAIN ? withJpeg(doc, picture, jpeg.bytes, jpeg.width, jpeg.height) : null;
      if (smaller) {
        doc.context.assign(picture.ref, smaller);
        recoded++;
      }
      size += (smaller ?? picture.stream).contents.length;
      made += (jpeg?.bytes ?? picture.stream.contents).length;
      seen += picture.stream.contents.length;
      // The pictures not reached are taken to shrink as much as the ones before them.
      if (!toTheEnd && size > limit) return { bytes: null, recoded, failed, broken, size: rest + ((size - rest) * stored) / seen, made: (made * stored) / seen };
    }
    signal?.throwIfAborted();
    const bytes = await save(doc);
    return { bytes, recoded, failed, broken, size: bytes.length, made };
  };

  // What the limit leaves for the pictures. With nothing left, only the harshest level is worth a pass.
  const room = limit - rest;
  // The middle of what counts as close, so that a guess a little off either way still lands there.
  const aim = (room * (1 + NEAR)) / 2;
  let tooMild = -1;
  let enough = ladder.length;
  let best: Attempt | null = null;
  /** The pass before: with this one it shows what a step does to the pictures of this file. */
  let before: { level: number; made: number } | null = null;
  for (let level = room > 0 ? 0 : ladder.length - 1; ;) {
    const last = level === ladder.length - 1;
    const tried = await attempt(ladder[level]!, last);
    if (tried.bytes && tried.size <= limit) [enough, best] = [level, tried];
    else tooMild = level;
    if (last) best ??= tried;
    // Done when the levels next to this one are known, or the file is close under the limit, or it has taken long enough.
    if (enough - tooMild <= 1 || (best && (best.size >= limit * NEAR || passes >= PASSES))) break;
    // What a step leaves of the pictures, going by the last two passes, and how many steps away that puts the aim.
    // By what the levels made, not by what was kept: a level too mild to gain anything still shows where the next ones lead.
    const now = { level, made: tried.made };
    const step = before ? (now.made / before.made) ** (1 / (now.level - before.level)) : STEP;
    const guess = level + Math.round(Math.log(aim / now.made) / Math.log(step));
    before = now;
    // A pass given up early only guesses its size, so two passes may show what no step does. Then, and when
    // the guesses have gone on for long, it is the middle of the levels still open: that is sure to end.
    const lost = !(step > 0.5 && step < 0.95) || passes >= PASSES * 2;
    // Never a level that is already known.
    level = lost ? Math.ceil((tooMild + enough) / 2) : Math.min(enough - 1, Math.max(tooMild + 1, guess));
  }
  const { bytes, recoded, failed, broken } = best!;
  return bytes && bytes.length < original ? { bytes, recoded, failed, broken, rest } : { bytes: null, recoded: 0, failed, broken, rest };
}
