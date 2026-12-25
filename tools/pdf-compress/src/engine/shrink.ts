import type { Pixels } from './pictures.ts';

interface Size {
  width: number;
  height: number;
}

/**
 * How solid a pixel has to be, out of 255, to keep its own colour. Of one that is less so, hardly anything is seen but what it does to its
 * neighbours, so it takes theirs. A mask with some noise in it, such as one that is a JPEG itself, shows a hair of everything.
 */
const ENOUGH = 16;
/** What may be left of a whole when its parts do not add up to it exactly. */
const HAIR = 1e-6;

/**
 * The samples of a picture at another size. Every new pixel is the average of the old ones in whose place it is, each counted by how much
 * of it is there. Under a mask it is also counted by how solid it is: what nobody sees is black more often than not, and would come out as
 * a dark rim around what is seen. Where nothing is seen, or next to nothing, the colours around it are carried on.
 */
export function shrink({ width, height, components, bytes, mask }: Pixels, size: Size): Uint8Array {
  if (!mask && width === size.width && height === size.height) return bytes;
  // The mask may have a size of its own.
  const solid = mask && shrink({ width: mask.width, height: mask.height, components: 1, form: 'samples', bytes: mask.bytes }, { width, height });
  // How solid a pixel is goes along as one more sample.
  const parts = solid ? components + 1 : components;
  const row = new Float64Array(width * parts);
  const narrow = new Float64Array(size.width * parts);
  const sums = new Float64Array(size.width * parts);
  const samples = new Uint8Array(size.width * size.height * components);
  /** How much of its own colour each new pixel keeps, 255 being all of it. */
  const own = solid && new Uint8Array(size.width * size.height);

  const [across, down] = [width / size.width, height / size.height];
  let line = 0;
  /** How much of the old rows the new one still takes. */
  let open = down;
  const finish = () => {
    for (let x = 0; x < size.width; x++) {
      const all = solid ? sums[x * parts + components]! : across * down;
      if (all <= 0) continue;
      const pixel = line * size.width + x;
      for (let part = 0; part < components; part++) samples[pixel * components + part] = sums[x * parts + part]! / all + 0.5;
      if (own) own[pixel] = Math.min(1, (all / (across * down) / ENOUGH) ** 2) * 255;
    }
    sums.fill(0);
    line++;
    open = down;
  };
  for (let y = 0; y < height; y++) {
    if (solid) weigh(bytes, solid, y * width, components, row);
    else row.set(bytes.subarray(y * width * components, (y + 1) * width * components));
    fold(row, narrow, parts, across);
    for (let rest = 1; rest > HAIR && line < size.height;) {
      const share = Math.min(rest, open);
      for (let at = 0; at < sums.length; at++) sums[at]! += narrow[at]! * share;
      rest -= share;
      open -= share;
      if (open <= HAIR) finish();
    }
  }
  if (line < size.height) finish();
  if (own) carryOn(samples, own, components, size.width, size.height);
  return samples;
}

/** A row with another number of pixels: what each of them takes of the old ones, added up. */
function fold(row: Float64Array, narrow: Float64Array, parts: number, across: number): void {
  narrow.fill(0);
  let to = 0;
  let open = across;
  for (let from = 0; from < row.length; from += parts) {
    for (let rest = 1; rest > HAIR && to < narrow.length;) {
      const share = Math.min(rest, open);
      for (let part = 0; part < parts; part++) narrow[to + part]! += row[from + part]! * share;
      rest -= share;
      open -= share;
      if (open <= HAIR) {
        to += parts;
        open = across;
      }
    }
  }
}

/** A row of samples, each times how solid its pixel is, and that after them. */
function weigh(bytes: Uint8Array, solid: Uint8Array, start: number, components: number, row: Float64Array): void {
  const parts = components + 1;
  for (let to = 0, pixel = start; to < row.length; to += parts, pixel++) {
    const share = solid[pixel]!;
    for (let part = 0; part < components; part++) row[to + part] = bytes[pixel * components + part]! * share;
    row[to + components] = share;
  }
}

/**
 * Gives the pixels that are not seen the colours of the seen ones around them, the farther away the more roughly. A JPEG stores blocks of
 * pixels, and a reader mixes neighbours when it draws a picture larger, so that a foreign colour next to a seen one would show.
 */
function carryOn(samples: Uint8Array, own: Uint8Array, components: number, width: number, height: number): void {
  if (own.length === 1 || !own.some((share) => share < 255)) return;
  // Of every four pixels one is made, and what is not seen even there gets its colour in the same way.
  const [wide, high] = [(width + 1) >> 1, (height + 1) >> 1];
  const rough = new Uint8Array(wide * high * components);
  const known = new Uint8Array(wide * high);
  const sums = new Float64Array(components);
  for (let y = 0, to = 0; y < high; y++) {
    for (let x = 0; x < wide; x++, to++) {
      let all = 0;
      sums.fill(0);
      for (let down = y * 2; down < Math.min(y * 2 + 2, height); down++) {
        for (let across = x * 2; across < Math.min(x * 2 + 2, width); across++) {
          const pixel = down * width + across;
          const share = own[pixel]!;
          all += share;
          // Not all four together: a lot of noise is still nothing that is seen.
          known[to] = Math.max(known[to]!, share);
          for (let part = 0; part < components; part++) sums[part]! += samples[pixel * components + part]! * share;
        }
      }
      if (all > 0) for (let part = 0; part < components; part++) rough[to * components + part] = sums[part]! / all + 0.5;
    }
  }
  carryOn(rough, known, components, wide, high);
  for (let y = 0, pixel = 0; y < height; y++) {
    for (let x = 0; x < width; x++, pixel++) {
      const share = own[pixel]! / 255;
      if (share === 1) continue;
      const from = ((y >> 1) * wide + (x >> 1)) * components;
      for (let part = 0; part < components; part++) {
        const at = pixel * components + part;
        samples[at] = samples[at]! * share + rough[from + part]! * (1 - share) + 0.5;
      }
    }
  }
}
