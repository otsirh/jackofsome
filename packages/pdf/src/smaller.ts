/** What pdf.js has read of a picture. */
export interface Samples {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
  /** As pdf.js counts them: 1 for a bit a dot, 2 for red, green and blue, 3 for those and how much is there. 0 is a stencil, with a bit a dot too. */
  kind: number;
}

interface Picture extends Omit<Samples, 'data'> {
  data: Samples['data'] | null;
  bitmap?: ImageBitmap;
  interpolate?: unknown;
}

/** What pdf.js makes a picture smaller with, if it is too large for a canvas of this browser. */
interface Resizer {
  MAX_DIM: number;
  needsToBeResized(width: number, height: number): boolean;
  createImage(picture: Picture, isReversed?: boolean): Promise<Picture>;
}

interface Dictionary {
  get(short: string, long: string): unknown;
  getArray(short: string, long: string): unknown;
}

interface Stencil {
  image: { dict: Dictionary; getImageData(length: number): Promise<Uint8Array> };
  isOffscreenCanvasSupported?: boolean;
}

/**
 * Some rows of a picture that is made smaller, in red, green, blue and how much is there. Each of its dots is as much as all the
 * dots that it stands for, `across` by `down` of them. `isReversed`: a bit that is set stands for black, or for what is painted.
 */
export function average({ data, width, height, kind }: Samples, across: number, down: number, isReversed: boolean, from: number, to: number): Uint8ClampedArray<ArrayBuffer> {
  const isInBits = kind < 2;
  const each = kind === 2 ? 3 : 4;
  const line = isInBits ? Math.ceil(width / 8) : width * each;
  // What is missing at the end of a damaged file counts as zeros, as with any other picture. Such a file can say any size, so nobody
  // goes through all of that dot by dot.
  const lines = Math.ceil(data.length / line);
  const columns = Math.ceil(width / across);
  const made = new Uint8ClampedArray(columns * (to - from) * 4);
  const places = Uint32Array.from({ length: width }, (_, x) => Math.floor(x / across) * 4);
  const sums = new Float64Array(columns * 4);
  // Only ink is counted, for most of a scan is paper.
  const paper = isReversed ? 0 : 0xff;
  for (let row = from, at = 0; row < to; row++) {
    sums.fill(0);
    const [start, end] = [row * down, Math.min(height, (row + 1) * down)];
    const last = Math.min(end, Math.max(start, lines));
    for (let y = start; y < last; y++) {
      if (isInBits) {
        for (let byte = 0; byte < line; byte++) {
          let ink = (data[y * line + byte] ?? 0) ^ paper;
          while (ink !== 0) {
            const bit = Math.clz32(ink) - 24;
            ink ^= 0x80 >> bit;
            // A line ends with a whole byte, and the bits that are too many mean nothing.
            const x = byte * 8 + bit;
            if (x < width) sums[places[x]!]! += 1;
          }
        }
        continue;
      }
      for (let x = 0, sample = y * line; x < width; x++, sample += each) {
        const place = places[x]!;
        // What is hardly there has as little to say about the colour.
        const there = kind === 2 ? 255 : data[sample + 3] ?? 0;
        sums[place]! += (data[sample] ?? 0) * there;
        sums[place + 1]! += (data[sample + 1] ?? 0) * there;
        sums[place + 2]! += (data[sample + 2] ?? 0) * there;
        sums[place + 3]! += there;
      }
    }
    for (let column = 0; column < columns; column++, at += 4) {
      const wide = Math.min(width, (column + 1) * across) - column * across;
      const dots = (end - start) * wide;
      const place = column * 4;
      if (isInBits) {
        const ink = (sums[place]! + (isReversed ? 0 : (end - last) * wide)) / dots;
        if (kind === 1) made.fill(255 * (1 - ink), at, at + 3);
        made[at + 3] = kind === 1 ? 255 : 255 * ink;
        continue;
      }
      const there = kind === 2 ? 255 * dots : sums[place + 3]!;
      for (let part = 0; part < 3 && there > 0; part++) made[at + part] = sums[place + part]! / there;
      made[at + 3] = there / dots;
    }
  }
  return made;
}

/**
 * Runs in the worker, behind pdf.js. It goes there as text, so it can use nothing from outside.
 *
 * A picture that is too large for a canvas pdf.js writes as a BMP, and leaves it to the browser to make that smaller. But no
 * browser reads one that is wider than 65,535 dots, and Firefox none that is higher. Chrome does not read one with a side of more
 * than 32,767 where pdf.js tries first, and when it tries elsewhere, it has taken red for blue and blue for red. And for a
 * stencil it asks for four bytes for each bit: a plan as large as A0, scanned with 600 dots an inch, would be over two
 * gigabytes, and a smaller one is white in Safari, without a word. So this is done here, and the browser gets a small one.
 */
export function makeSmaller(resizer: Resizer, pictures: { createMask(stencil: Stencil): Promise<unknown> }, mean: typeof average): void {
  /** So many dots are left at most. The sheet above would have 62 million with 200 dots an inch. */
  const MOST = 80_000_000;
  /** So many rows are made at a time. */
  const ROWS = 256;

  resizer.createImage = async (picture, isReversed = false) => {
    const { width, height } = picture;
    let [across, down, columns, rows] = [1, 1, width, height];
    for (let least = Math.ceil(Math.sqrt((width * height) / MOST)); across * down === 1 || resizer.needsToBeResized(columns, rows); least++) {
      // A picture that is only too long stays as wide as it is.
      [across, down] = [width, height].map((side) => Math.max(least, Math.ceil(side / resizer.MAX_DIM))) as [number, number];
      [columns, rows] = [Math.ceil(width / across), Math.ceil(height / down)];
    }
    const canvas = new OffscreenCanvas(columns, rows);
    const context = canvas.getContext('2d')!;
    for (let row = 0; row < rows; row += ROWS) {
      const dots = mean(picture as Samples, across, down, isReversed, row, Math.min(rows, row + ROWS));
      context.putImageData(new ImageData(dots, columns), 0, row);
    }
    return Object.assign(picture, { data: null, bitmap: canvas.transferToImageBitmap(), width: columns, height: rows });
  };

  const { createMask } = pictures;
  pictures.createMask = async function (stencil) {
    const { image, isOffscreenCanvasSupported } = stencil;
    const [width, height] = [image.dict.get('W', 'Width'), image.dict.get('H', 'Height')] as [number, number];
    if (!isOffscreenCanvasSupported || !resizer.needsToBeResized(width, height)) return createMask.call(this, stencil);
    const data = await image.getImageData(Math.ceil(width / 8) * height);
    const decode = image.dict.getArray('D', 'Decode') as number[] | undefined;
    return resizer.createImage({ data, width, height, kind: 0, interpolate: image.dict.get('I', 'Interpolate') }, decode !== undefined && decode[0]! > 0);
  };
}
