import { breathe, freeCanvas, readBytes, wholeBlob } from '@jackofsome/kit';
import { areFilledUp, isOverEdge } from './filledUp.ts';
import { bareJpeg, DATA, END, readPicture, TABLES, wholeJpeg, type Component, type Frame } from './jpeg.ts';
import { barePng, isSeenInPng } from './png.ts';
import { HAIR } from './readback.ts';
import { drawCanvas, readPixels, type OutputType, type Size } from './scale.ts';
import { bareWebp, cutWebp, wholeWebp } from './webp.ts';

type Bytes = Uint8Array<ArrayBuffer>;

/** For each format how to get the picture alone, and how to find out whether all that is left can be seen. */
const FORMATS: Record<OutputType, { bare: (file: Bytes) => Uint8Array | null; isSeen: (bare: Bytes, signal: AbortSignal, size: Size) => Promise<boolean> }> = {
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
    const picture = await wholeBlob([bytes], type);
    // A note that is left out may have said that the picture is turned, or what its colors mean.
    return (await looksLike(picture, shown, signal)) && (await isSeen(bytes, signal, shown)) ? picture : null;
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

/** In which steps the values of a block are counted. The coarser they are, the less it takes, and the less it looks like what it was. */
const STEPS = 0xdb;
/** What a picture needs: its frame, in the three ways that browsers read, its tables, its data, and how its colors are stored. */
const NEEDED = [0xc0, 0xc1, 0xc2, TABLES, DATA, STEPS, 0xdd, 0xe0, 0xee];

/**
 * Follows a bare JPEG to its end, and says whether there is nothing in it but its picture: no rows beyond its height, no second
 * picture that the first one hides, and nothing beyond its edges in the last blocks. What is in inks is not certain
 * either, because every program has its own idea of those.
 */
export async function isSeenInJpeg(bare: Bytes, signal: AbortSignal): Promise<boolean> {
  let [isAllSeen, behind] = [true, 0];
  const steps = new Map<number, Uint8Array>();
  /** What is stored in the last blocks of each component, by their places. */
  const last = new Map<Component, Map<number, Int32Array>>();
  const nothing = () => {};
  const reading = readPicture(bare, {
    segment({ marker, from, to }) {
      isAllSeen &&= NEEDED.includes(marker);
      if (marker !== STEPS) return;
      // A list has a number, and then 64 steps in a byte each. In two bytes each they are for more shades than a screen has.
      for (let at = from + 4; at < to; at += bare[at]! > 15 ? 129 : 65) {
        isAllSeen &&= !steps.has(bare[at]!);
        steps.set(bare[at]!, bare.subarray(at + 1, at + 65));
      }
    },
    scan({ start, end, low, again, components }) {
      // What is told a second time hides what was told first.
      isAllSeen &&= components.every(({ untold }) => untold.subarray(start, end + 1).every((bits) => bits === (again ? low + 1 : 255)));
    },
    block(component, at) {
      if (!isOverEdge(component, at)) return;
      const blocks = last.get(component) ?? new Map<number, Int32Array>();
      last.set(component, blocks);
      const values = blocks.get(at) ?? new Int32Array(64);
      blocks.set(at, values);
      return values;
    },
    value: nothing, bit: nothing, end: nothing,
    restart: (marker, next) => void (isAllSeen &&= next === marker),
    finish(next) {
      isAllSeen &&= next > 0;
      behind = next;
    },
  });
  let read: Frame | null | undefined;
  while (read === undefined && isAllSeen) {
    read = reading.next().value as Frame | null | undefined;
    await breathe();
    signal.throwIfAborted();
  }
  if (!read || !isAllSeen || behind !== END || read.components.length > 3) return false;

  for (const [component, blocks] of last) {
    const list = steps.get(component.steps);
    if (!list) return false;
    for (const isFilledUp of areFilledUp(component, blocks, list)) {
      if (!isFilledUp) return false;
      await breathe();
      signal.throwIfAborted();
    }
  }
  return true;
}

/** Of a WebP only the browser can tell where its picture ends: it does not open one whose data ends sooner. */
async function isSeenInWebp(bare: Bytes, _signal: AbortSignal, size: Size): Promise<boolean> {
  // So it opens neither of these, unless there is more in the file than its picture.
  for (const short of [cutWebp(bare), wholeWebp(bare, 1)]) if (short && (await opens(short))) return false;
  const whole = wholeWebp(bare);
  // The sides of many a picture end where its squares do.
  return !whole || whole.every((byte, at) => byte === bare[at]) || goesOn(whole, size);
}

async function opens(bytes: Bytes): Promise<boolean> {
  // Not below: without room for a file this is not certain, and says nothing about the picture.
  const file = await wholeBlob([bytes], 'image/webp');
  try {
    (await createImageBitmap(file)).close();
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether nothing but the last pixels in front of these edges goes on behind them. A program that saves a WebP fills its
 * squares up with those, and if it was cut without being saved anew, up to 15 rows of what was cut off are there instead.
 *
 * What is stored there only a decoder of our own could tell, so it goes by what it looks like, and to a hair. Letters that
 * differ from their paper by 4 of 255 can be made out already. An even margin passes, and hardly any photo does.
 */
async function goesOn(whole: Bytes, { width, height }: Size): Promise<boolean> {
  const picture = await createImageBitmap(await wholeBlob([whole], 'image/webp'));
  try {
    const [across, down] = [picture.width - width + 1, picture.height - height + 1];
    // From the last row that is seen down to the end, and from the last column to the right.
    const below = pixelsOf({ width: picture.width, height: down }, (context) => context.drawImage(picture, 0, 1 - height));
    const beside = pixelsOf({ width: across, height: picture.height }, (context) => context.drawImage(picture, 1 - width, 0));
    return below.every((value, at) => Math.abs(value - below[at % (picture.width * 4)]!) <= HAIR)
      && beside.every((value, at) => Math.abs(value - beside[at - (at % (across * 4)) + (at & 3)]!) <= HAIR);
  } finally {
    picture.close();
  }
}
