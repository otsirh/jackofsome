import { mergeUint8Arrays, PDFArray, PDFDict, PDFName, PDFNull, PDFNumber, PDFRawStream, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { breathe } from '@jackofsome/kit';
import { lockedFiles } from '@jackofsome/pdf/attached';
import { AT_ONCE } from '@jackofsome/pdf/content';
import { sweep } from '@jackofsome/pdf/write';
import { from85, fromHex, fromLzw, fromRuns, type Undo } from './filters.ts';
import { listed } from './pictures.ts';

const name = PDFName.of;

const FLATE = name('FlateDecode');
const LZW = name('LZWDecode');
/** The other ways of packing that lose nothing. Flate gets the same bytes smaller than any of them. */
const OTHERS = new Map<PDFObject, Undo>([[name('ASCIIHexDecode'), fromHex], [name('ASCII85Decode'), from85], [name('RunLengthDecode'), fromRuns], [LZW, fromLzw]]);
/** What packs pictures, and packs them better than any of these. It stays, and only what is around it may go. */
const FOR_PICTURES: PDFObject[] = ['DCTDecode', 'CCITTFaxDecode', 'JBIG2Decode', 'JPXDecode'].map(name);

/** So many bytes of one file are unpacked at most. A small file may hold more than there is time for, but no real one does. */
const MOST = 2 ** 30;
/** What takes no more bytes than this gets no smaller: it takes nearly as many to say how something is packed. */
const TINY = 30;
/** So many bytes are packed in one go. Unpacked, even these may be a thousand times as many. */
const PIECE = 2 ** 14;

/** One of the ways in which a stream is packed, with its settings. The first of several is undone first. */
interface Step {
  filter: PDFObject;
  parms: PDFDict | undefined;
}

/** How many bytes may still be unpacked. */
interface Room {
  left: number;
}

/**
 * Packs again what the file holds loosely, so that the same bytes come out of fewer: what is not packed at all, what is
 * written in letters or in the way of old programs, and what was packed in haste, as macOS and iOS do with every PDF that
 * they make. What gets no smaller stays as it is, and so does what is damaged, locked, or packed in a way that is not known here.
 */
export async function pack(doc: PDFDocument, signal?: AbortSignal, most = MOST): Promise<void> {
  // What nothing points to does not come into the new file, and is not worth the time.
  sweep(doc);
  const room = { left: most };
  const locked = lockedFiles(doc);
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream && !isDescription(object.dict) && !locked.has(object)) doc.context.assign(ref, await tightest(object, room, signal));
    await breathe();
  }
}

/**
 * What a file or a picture says about itself (XMP) is there also for programs that look for it without knowing PDF. It is
 * never packed for that reason, and in an archive (PDF/A) it must not be.
 */
const isDescription = (dict: PDFDict) => dict.lookup(name('Type')) === name('Metadata') || dict.lookup(name('Subtype')) === name('XML');

/** The stream in the smallest form that gives the same bytes. That may be the one it has. */
async function tightest(stream: PDFRawStream, room: Room, signal?: AbortSignal): Promise<PDFRawStream> {
  let best = stream;
  try {
    for await (const { contents, steps } of formsOf(stream.contents, stepsOf(stream.dict), room, signal)) {
      // pdf.js turns the samples of a picture that is not packed round in the file itself, if its Decode says so, and once more each time it shows it.
      if (steps.length === 0 && stream.dict.has(name('Decode'))) continue;
      const made = PDFRawStream.of(withSteps(stream.dict, steps), contents);
      if (made.sizeInBytes() < best.sizeInBytes()) best = made;
    }
  } catch {
    signal?.throwIfAborted();
    // What is in there is damaged, or there is no room for it. Every form that has come out by then is whole.
  }
  return best;
}

interface Form {
  contents: Uint8Array;
  steps: Step[];
}

/** Other forms of what is packed in these steps, from the outside in, for as long as every reader gets the same out of them. */
async function* formsOf(contents: Uint8Array, steps: Step[] | null, room: Room, signal?: AbortSignal): AsyncGenerator<Form> {
  if (!steps) return;
  const [step, ...inner] = steps;
  if (!step) {
    if (contents.length > TINY) yield { contents: await deflate(contents, signal), steps: [{ filter: FLATE, parms: undefined }] };
  } else if (step.filter === FLATE) {
    if (isInHaste(contents)) yield { contents: await deflate(contents, signal, room), steps };
  } else if (OTHERS.has(step.filter)) {
    const [early, predictor] = step.filter === LZW ? [settingOf(step, 'EarlyChange'), settingOf(step, 'Predictor')] : [1, 1];
    const plain = predictor !== null && (early === 0 || early === 1) ? OTHERS.get(step.filter)!(contents, Math.min(room.left, AT_ONCE), early) : null;
    if (!plain) return;
    room.left -= plain.length;
    if (predictor === 1) {
      yield { contents: plain, steps: inner };
      yield* formsOf(plain, inner, room, signal);
    } else {
      // Its rows were changed so that they pack better. They stay changed, and the settings that say how go along.
      yield { contents: await deflate(plain, signal), steps: [{ ...step, filter: FLATE }, ...inner] };
    }
  }
}

/** The steps in which a stream is packed. Null if one of them is not known here, or if readers may not agree on what they are. */
function stepsOf(dict: PDFDict): Step[] | null {
  // What it holds is in another file, or it goes by names that only some readers know.
  if (['F', 'FFilter', 'FDecodeParms', 'DP'].some((key) => dict.has(name(key)))) return null;
  const [filters, parms] = ['Filter', 'DecodeParms'].map((key) => dict.lookup(name(key)));
  // The settings are in a list if the filters are, and stand alone otherwise.
  if (parms && parms instanceof PDFArray !== filters instanceof PDFArray) return null;
  const settings = listed(parms).map((one) => (one === PDFNull ? undefined : one));
  const steps = listed(filters).map((filter, index) => ({ filter, parms: settings[index] }));
  const isKnown = (step: { filter?: PDFObject; parms?: PDFObject }): step is Step =>
    (step.filter === FLATE || OTHERS.has(step.filter!) || FOR_PICTURES.includes(step.filter!)) && (!step.parms || step.parms instanceof PDFDict);
  return steps.every(isKnown) ? steps : null;
}

/** The same entries for a stream that is packed in these steps. */
function withSteps(dict: PDFDict, steps: Step[]): PDFDict {
  const made = dict.clone();
  const say = (key: string, values: (PDFObject | undefined)[]) => {
    made.delete(name(key));
    if (values.some(Boolean)) made.set(name(key), values.length === 1 ? values[0]! : dict.context.obj(values.map((value) => value ?? PDFNull)));
  };
  say('Filter', steps.map(({ filter }) => filter));
  say('DecodeParms', steps.map(({ parms }) => parms));
  return made;
}

/** A setting that counts as 1 if nothing is said. Null if what is said is not a number. */
function settingOf({ parms }: Step, key: string): number | null {
  const value = parms?.lookup(name(key));
  return value === undefined ? 1 : value instanceof PDFNumber ? value.asNumber() : null;
}

/** Whether whoever packed it took little time for that. The second byte says so, and the third whether anything was packed at all. */
const isInHaste = ([, effort = 255, first = 255]: Uint8Array) => effort >> 6 < 2 || (first & 6) === 0;

/**
 * The bytes as Flate packs them when it takes its time. With `room` they are packed that way already: then they are
 * unpacked and packed anew a piece at a time, and what is in them is never there as a whole. Fails if they are damaged,
 * or if more is in them than there is room for.
 */
async function deflate(bytes: Uint8Array, signal?: AbortSignal, room?: Room): Promise<Uint8Array> {
  const packer = new CompressionStream('deflate');
  const unpacker = room && new DecompressionStream('deflate');
  // When this fails, so does the reading below.
  unpacker?.readable.pipeThrough(within(room!)).pipeTo(packer.writable).catch(() => {});

  const write = async () => {
    const writer = (unpacker ?? packer).writable.getWriter();
    for (let at = 0; at < bytes.length; at += PIECE) {
      await breathe();
      signal?.throwIfAborted();
      await writer.write((bytes as Uint8Array<ArrayBuffer>).subarray(at, at + PIECE));
    }
    await writer.close();
  };
  const read = async () => {
    const reader = packer.readable.getReader();
    const parts: Uint8Array[] = [];
    for (let part = await reader.read(); !part.done; part = await reader.read()) parts.push(part.value);
    return mergeUint8Arrays(parts);
  };
  return (await Promise.all([read(), write()]))[0];
}

/** Lets bytes through for as long as there is room for them. */
const within = (room: Room) => new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
  transform(piece, controller) {
    if (piece.length > room.left) throw new RangeError('There is more in it than is unpacked of one file');
    room.left -= piece.length;
    controller.enqueue(piece);
  },
});
