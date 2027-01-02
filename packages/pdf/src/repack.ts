import { PDFDict, PDFName, PDFNumber, type PDFObject, type PDFRawStream } from '@cantoo/pdf-lib';
import type { Packed, UnpackBrotli, Unpacked } from './brotli.ts';
import { AT_ONCE } from './content.ts';
import { follow, refill, waysOf, type Around, type Way } from './objects.ts';
import { tried } from './places.ts';
import { BROTLI } from './unpack.ts';
import { workerOfPdfjs } from './worker.ts';

const FLATE = PDFName.of('FlateDecode');
const [SUBTYPE, IMAGE] = [PDFName.of('Subtype'), PDFName.of('Image')];
/** So many bytes go to the worker at a time. No more than that is there twice, and thousands of little streams go together. */
const AT_A_TIME = 2 ** 24;

/**
 * Packs streams with Flate that are packed with Brotli. One that is damaged stays as it is, and so does one with more in it than
 * there is room for. But if all of them `areNeeded` to go on, this fails for want of room.
 */
export type Repack = (streams: PDFRawStream[], around: Around, areNeeded?: boolean) => Promise<void>;

/**
 * Brotli has been in PDF only since 2026, and hardly any program reads it yet. So no new file has it: whoever gets one from here
 * is to be able to open it. pdf-lib does not know it either, nor does any browser that is a few years old, and to unpack it takes
 * a dictionary of 120 KB. pdf.js has all of that in its worker. So one is started as soon as a file turns out to need it, and
 * never for any other file. It goes on until `end`. Once the signal is aborted, nothing is waited for any more.
 *
 * To pack a page that was scanned in colour takes about a second. So where nobody is going to save the file, pictures can stay.
 */
export function repacker({ givenUp, leavesPictures }: { givenUp?: AbortSignal; leavesPictures?: boolean } = {}): { repack: Repack; end: () => void } {
  let worker: Worker | undefined;

  const ask: UnpackBrotli = async (brotli, most) => {
    if (typeof Worker !== 'undefined') worker ??= await workerOfPdfjs(givenUp);
    givenUp?.throwIfAborted();
    const port = worker;
    // Where there are no workers, as in the unit tests, pdf.js does this right here.
    if (!port) return (globalThis as unknown as { pdfjsWorker: { unpackBrotli: UnpackBrotli } }).pdfjsWorker.unpackBrotli(brotli, most);
    const answered = new AbortController();
    const { signal } = answered;
    return new Promise<Unpacked[]>((resolve, reject) => {
      port.addEventListener('message', ({ data }: MessageEvent<object>) => {
        if ('unpacked' in data) resolve(data.unpacked as Unpacked[]);
        if ('failure' in data) reject(data.failure as Error);
      }, { signal });
      port.addEventListener('error', ({ message }) => reject(new Error(message || 'The worker of pdf.js does not run')), { signal });
      givenUp?.addEventListener('abort', () => reject(givenUp.reason as Error), { signal });
      port.postMessage({ brotli, most });
    }).finally(() => answered.abort());
  };

  const repack: Repack = async (streams, around, areNeeded) => {
    const left = leavesPictures && !areNeeded ? streams.filter(({ dict }) => dict.get(SUBTYPE) !== IMAGE) : streams.slice();
    while (left.length > 0) {
      const some: Plan[] = [];
      for (let size = 0; left.length > 0 && size < AT_A_TIME;) {
        const stream = left.pop()!;
        // If the settings of a stream cannot be read, it counts as damaged.
        const plan = tried(() => planFor(stream, around));
        if (!plan) continue;
        some.push(plan);
        size += stream.contents.length;
      }
      const unpacked = some.length > 0 ? await ask(some.map(({ packed }) => packed), AT_ONCE) : [];
      for (const [index, { stream, ways }] of some.entries()) {
        const one = unpacked[index]!;
        if (typeof one !== 'string') refill(stream, one, ways);
        else if (areNeeded && one === 'too large') throw new Error('There is more in this stream than there is room for');
      }
    }
  };
  return { repack, end: () => worker?.terminate() };
}

interface Plan {
  stream: PDFRawStream;
  /** What the worker is to do with it. */
  packed: Packed;
  /** In which ways it is packed after that. */
  ways: Way[];
}

function planFor(stream: PDFRawStream, around: Around): Plan {
  const ways = waysOf(stream.dict, around);
  const last = ways.findLastIndex(([way]) => way === BROTLI);
  const [, parms] = ways[last]!;
  const inside = ways.slice(last + 1);
  // What is under it is a photo, or something else that is packed already. Flate would gain nothing there, unless its rows were
  // changed: only together with Flate can a file say how. So they stay changed, and the settings stay as they are too.
  const isForFlate = inside.length === 0 || parms instanceof PDFDict;
  const settings = ways.slice(0, last + 1).map(([way, parms], index): Packed['ways'][number] => [way.decodeText(), index < last ? numbersIn(parms, around) : {}]);
  return { stream, packed: { bytes: stream.contents, ways: settings, isForFlate }, ways: isForFlate ? [[FLATE, parms], ...inside] : inside };
}

/** All that is said in numbers, as far as the worker has to know of it. */
function numbersIn(parms: PDFObject | undefined, around: Around): Record<string, number> {
  const entries = parms instanceof PDFDict ? parms.entries() : [];
  return Object.fromEntries(entries.flatMap(([key, value]) => {
    const number = follow(value, around);
    return number instanceof PDFNumber ? [[key.decodeText(), number.asNumber()]] : [];
  }));
}
