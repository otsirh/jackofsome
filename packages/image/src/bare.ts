import { breathe, freeCanvas, readBytes } from '@jackofsome/kit';
import { bareJpeg, DATA, END, isFrame, readPicture, TABLES, wholeJpeg, type Frame } from './jpeg.ts';
import { barePng, isSeenInPng } from './png.ts';
import { HAIR } from './readback.ts';
import { drawCanvas, readPixels, type OutputType, type Size } from './scale.ts';
import { bareWebp, cutWebp, wholeWebp } from './webp.ts';

type Bytes = Uint8Array<ArrayBuffer>;

/** For each format how to get the picture alone, and how to find out whether all that is left can be seen. */
const FORMATS: Record<OutputType, { bare: (file: Bytes) => Uint8Array | null; isSeen: (bare: Bytes, size: Size, signal: AbortSignal) => Promise<boolean> }> = {
  'image/jpeg': { bare: (file) => bareJpeg(wholeJpeg(file) ?? file), isSeen: isSeenInJpeg },
  'image/png': { bare: barePng, isSeen: isSeenInPng },
  'image/webp': { bare: bareWebp, isSeen: isSeenInWebp },
};

/**
 * The picture of a file as it is stored there, to the last bit, and nothing else of the file. Drawn and saved anew it may
 * come out heavier, and a photo loses a little more each time.
 *
 * It looks like `shown`, which is what was opened from the file. And nothing comes along that nobody sees: no notes, no small
 * copy, nothing from behind the end, and nothing that was cut off or rubbed out and is still stored. Null where that is not
 * certain, and if it takes more than `most` bytes.
 */
export async function barePicture(file: Blob, type: OutputType, shown: ImageBitmap, most: number, signal: AbortSignal): Promise<Blob | null> {
  const { bare, isSeen } = FORMATS[type];
  try {
    const bytes = bare(await readBytes(file)) as Bytes | null;
    if (!bytes || bytes.length > most) return null;
    const picture = new Blob([bytes], { type });
    // A note that is left out may have said that the picture is turned, or what its colors mean.
    return (await looksLike(picture, shown, signal)) && (await isSeen(bytes, shown, signal)) ? picture : null;
  } catch {
    signal.throwIfAborted();
    // There may be no room for it, or the file has gone away.
    return null;
  }
}

/** Whether a file looks like this picture in every pixel. A hair does not count: some browsers change what a page reads by so much. */
async function looksLike(file: Blob, shown: ImageBitmap, signal: AbortSignal): Promise<boolean> {
  const { width, height } = shown;
  const picture = await createImageBitmap(file);
  try {
    if (picture.width !== width || picture.height !== height) return false;
    // Four megabytes at a time. All at once would take as much memory again as both pictures.
    const step = Math.ceil(2 ** 20 / width);
    for (let top = 0; top < height; top += step) {
      const rows = Math.min(step, height - top);
      const [one, other] = [picture, shown].map((image) => pixelsOf({ width, height: rows }, (context) => {
        // Where it can be seen through there is nothing else to compare.
        context.fillStyle = '#fff';
        context.fillRect(0, 0, width, rows);
        context.drawImage(image, 0, -top);
      }));
      if (one!.some((value, at) => Math.abs(value - other![at]!) > HAIR)) return false;
      await breathe();
      signal.throwIfAborted();
    }
    return true;
  } finally {
    picture.close();
  }
}

/** What `paint` draws on a canvas of this size, as four numbers for each pixel. */
function pixelsOf(size: Size, paint: (context: CanvasRenderingContext2D) => void): Uint8ClampedArray {
  const canvas = drawCanvas(size, paint);
  try {
    return readPixels(canvas.getContext('2d')!).data;
  } finally {
    freeCanvas(canvas);
  }
}

// --------------------------------------------------------- what nobody sees

/** A picture up to where its squares end, which may be beyond its edges, and how far its brightness may be off there, of 255. */
interface Squares {
  whole: Bytes;
  within: number;
}

async function isSeenInJpeg(bare: Bytes, size: Size, signal: AbortSignal): Promise<boolean> {
  const squares = await squaresOfJpeg(bare, signal);
  return squares !== null && endsAtItsEdges(bare, squares, size);
}

/** In which steps the values of a block are stored. The coarser they are, the less it takes, and the less it looks like what it was. */
const STEPS = 0xdb;
/** What a picture needs: its frame, in the three ways that browsers read, its tables, its data, and how its colors are stored. */
const NEEDED = [0xc0, 0xc1, 0xc2, TABLES, DATA, STEPS, 0xdd, 0xe0, 0xee];

/**
 * Follows a bare JPEG to its end. Null if there is more in it than its picture: rows beyond its height, or a second picture
 * that the first one hides. Null as well if it is in inks, because every program has its own idea of those.
 */
export async function squaresOfJpeg(bare: Bytes, signal: AbortSignal): Promise<Squares | null> {
  let [isAllSeen, scans, frameAt, last] = [true, 0, 0, 0];
  const steps = new Map<number, Uint8Array>();
  const nothing = () => {};
  const reading = readPicture(bare, {
    segment({ marker, from, to }) {
      isAllSeen &&= NEEDED.includes(marker);
      if (isFrame(marker)) frameAt = from;
      // A list has a number, and then 64 steps in a byte each. In two bytes each they are for more shades than a screen has.
      if (marker === STEPS) for (let at = from + 4; at < to; at += bare[at]! > 15 ? 129 : 65) steps.set(bare[at]!, bare.subarray(at + 1, at + 65));
    },
    scan({ start, end, low, again, components }) {
      scans++;
      // What is told a second time hides what was told first.
      isAllSeen &&= components.every(({ untold }) => untold.subarray(start, end + 1).every((bits) => bits === (again ? low + 1 : 255)));
    },
    block: nothing, value: nothing, bit: nothing, end: nothing,
    restart: (marker, next) => void (isAllSeen &&= next === marker),
    finish(next) {
      isAllSeen &&= next > 0;
      last = next;
    },
  });
  let frame: Frame | null | undefined;
  while (frame === undefined && isAllSeen) {
    frame = reading.next().value as Frame | null | undefined;
    await breathe();
    signal.throwIfAborted();
  }
  if (!frame || !isAllSeen || last !== END || frame.components.length > 3) return null;

  const { units, components } = frame;
  const [widest, tallest] = [Math.max(...components.map(({ inUnit }) => inUnit.across)), Math.max(...components.map(({ inUnit }) => inUnit.down))];
  // Where a component has a scan of its own, it has no blocks there that only fill up the last units.
  const hasFullUnits = scans === 1 && components.length > 1;
  const whole = bare.slice();
  const view = new DataView(whole.buffer);
  view.setUint16(frameAt + 5, hasFullUnits ? units.down * 8 * tallest : Math.ceil(frame.height / 8) * 8);
  view.setUint16(frameAt + 7, hasFullUnits ? units.across * 8 * widest : Math.ceil(frame.width / 8) * 8);
  // The first component is the brightness, and here is the number of its list. The coarser its steps are, the further off is
  // what an encoder fills up with. Measured at qualities from 5 to 95, hardly any picture goes beyond this, and letters that
  // were cut off do, unless they are pale and the picture is very rough.
  const list = steps.get(bare[frameAt + 12]!);
  return list ? { whole, within: 12 + 0.4 * Math.sqrt(list.reduce((sum, step) => sum + step ** 2, 0) / 64) } : null;
}

/** Of a WebP only the browser can tell where its picture ends: it does not open one whose data ends sooner. */
async function isSeenInWebp(bare: Bytes, size: Size): Promise<boolean> {
  // So it opens neither of these, unless there is more in the file than its picture.
  for (const short of [cutWebp(bare), wholeWebp(bare, 1)]) if (short && (await opens(short))) return false;
  const whole = wholeWebp(bare);
  // Measured like the one for JPEG. At a quality of 5 an ordinary picture may be off by 48, and from 15 on by less than this.
  return !whole || endsAtItsEdges(bare, { whole, within: 30 }, size);
}

async function opens(file: Bytes): Promise<boolean> {
  try {
    (await createImageBitmap(new Blob([file]))).close();
    return true;
  } catch {
    return false;
  }
}

/**
 * JPEG and WebP store a picture in squares, and its edge may be within them. A program that saves a picture fills the last
 * ones up with the pixels at the edge. But if the picture was cut without being saved anew, what was cut off is still
 * there: up to 15 rows of it, which is enough for a line of small print.
 */
async function endsAtItsEdges(bare: Bytes, { whole, within }: Squares, { width, height }: Size): Promise<boolean> {
  // So it is with most photos, whose sides are made for that.
  if (whole.every((byte, at) => byte === bare[at])) return true;
  const picture = await createImageBitmap(new Blob([whole]));
  /** Looks at the rows from the last that is seen down to the end of the squares. Columns are turned into rows for this. */
  const isFilledUp = (edge: number, end: number, length: number, areColumns: boolean) => {
    if (edge === end) return true;
    const rows = pixelsOf({ width: length, height: end - edge + 1 }, (context) => {
      if (areColumns) context.transform(0, 1, 1, 0, 0, 0);
      context.drawImage(picture, areColumns ? 1 - edge : 0, areColumns ? 0 : 1 - edge);
    });
    return goesOn(rows, length, -edge & 7, within);
  };
  try {
    return isFilledUp(height, picture.height, picture.width, false) && isFilledUp(width, picture.width, picture.height, true);
  } finally {
    picture.close();
  }
}

/**
 * Whether rows of pixels go on like the first of them. They are looked at 8 by 8, as they are stored, and the first `left` of
 * the others are in the same squares with that one. In the squares after those nothing is seen at all, and some programs
 * make them even.
 *
 * Only the brightness counts. The colors are stored more coarsely, and spread by several pixels.
 */
export function goesOn(pixels: Uint8ClampedArray, width: number, left: number, within: number): boolean {
  const brightness = (x: number, y: number) => {
    const at = (y * width + x) * 4;
    return 0.299 * pixels[at]! + 0.587 * pixels[at + 1]! + 0.114 * pixels[at + 2]!;
  };
  const rows = pixels.length / 4 / width;
  for (let top = 1, bottom = 1 + left; top < rows; [top, bottom] = [bottom, bottom + 8]) {
    for (let from = 0; top < bottom && from < width; from += 8) {
      let [count, sum, squares, off] = [0, 0, 0, 0];
      for (let y = top; y < bottom; y++) {
        for (let x = from; x < Math.min(width, from + 8); x++) {
          const value = brightness(x, y);
          count++;
          sum += value;
          squares += value ** 2;
          off += (value - brightness(x, 0)) ** 2;
        }
      }
      const isEven = top > left && squares / count - (sum / count) ** 2 <= within ** 2;
      if (!isEven && off / count > within ** 2) return false;
    }
  }
  return true;
}
