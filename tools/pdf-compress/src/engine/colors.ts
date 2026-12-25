import { PDFArray, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFStream, PDFString, type PDFObject } from '@cantoo/pdf-lib';
import { unpacked } from '@jackofsome/pdf/content';
import { rowLength } from './samples.ts';

const name = PDFName.of;

/** One sample for grey, three for red, green and blue, four for the inks of a press. */
export type Components = 1 | 3 | 4;

/** What stored samples stand for. */
export interface Colors {
  /** Samples a pixel once they are read. */
  components: Components;
  /** Samples a pixel in the file: one where it holds places in a palette. */
  stored: number;
  /** Bits a stored sample. */
  bits: number;
  /** Whether the smallest sample stands for the most of a colour. */
  reversed: boolean;
  /** The colour space that the colours of a palette are written in, if there is a palette. */
  palette?: PDFObject;
  /**
   * The bytes that each value of a stored sample becomes: one, or a whole colour of the palette, which may not have one for every value. A sample of
   * two bytes is rounded to one first.
   */
  table: Uint8Array;
}

/**
 * How many samples a colour space of greys, of red, green and blue, or of the four inks has. Null for any other.
 * The space itself is never changed: the new JPEG holds the same kind of samples as the old picture.
 */
export function samplesPerPixel(space: PDFObject | undefined): Components | null {
  if (space === name('DeviceGray')) return 1;
  if (space === name('DeviceRGB')) return 3;
  if (space === name('DeviceCMYK')) return 4;
  if (!(space instanceof PDFArray)) return null;
  const kind = space.lookup(0);
  if (kind === name('CalGray')) return 1;
  if (kind === name('CalRGB')) return 3;
  if (kind !== name('ICCBased')) return null;
  const profile = space.lookup(1);
  if (!(profile instanceof PDFStream)) return null;
  const count = profile.dict.lookup(name('N'));
  const samples = count instanceof PDFNumber ? count.asNumber() : 0;
  if (samples !== 1 && samples !== 3 && samples !== 4) return null;
  // A profile may also be one of Lab, whose three samples run farther than from zero to one.
  return isReversed(profile.dict.lookup(name('Range')), samples) === false ? samples : null;
}

/**
 * Whether the space says which red, green and blue it means. Chrome heeds that in a palette, in reversed samples and in those of 2 bits. In plain bytes,
 * which are what a new picture holds, it does not.
 */
const isCalibrated = (space: PDFObject | undefined) => space instanceof PDFArray && space.lookup(0) === name('CalRGB');

/** What samples of so many bits stand for in this colour space, by this `Decode`. Null if that is no plain colour, or not said in a way that all readers take alike. */
export function colorsOf(space: PDFObject | undefined, decode: PDFObject | undefined, bits: number): Colors | null {
  if (![1, 2, 4, 8, 16].includes(bits)) return null;
  const values = 2 ** Math.min(bits, 8);
  const top = values - 1;

  const components = samplesPerPixel(space);
  if (components) {
    const reversed = isReversed(decode, components);
    if (reversed === null || (isCalibrated(space) && (reversed || bits === 2))) return null;
    return { components, stored: components, bits, reversed, table: new Uint8Array(values).map((_, value) => ((reversed ? top - value : value) * 255) / top) };
  }

  const palette = paletteOf(space);
  // Asked in any other way than the usual, a palette gives different colours in different readers.
  if (!palette || bits === 16 || isReversed(decode, 1, top) !== false) return null;
  return { components: palette.components, stored: 1, bits, reversed: false, palette: palette.space, table: palette.colors };
}

/**
 * Whether samples run from the most of a colour to none, by a `Decode` that says so, and not from none to the most as usual. Null if they run in any
 * other way: macOS stretches a part of the way to the whole of it, and pdf.js does not. And where too little is said, macOS shows no picture at all.
 */
export function isReversed(decode: PDFObject | undefined, samples: number, most = 1): boolean | null {
  if (decode === undefined) return false;
  if (!(decode instanceof PDFArray)) return null;
  const ends = decode.asArray().map((_, index) => {
    const end = decode.lookup(index);
    return end instanceof PDFNumber ? end.asNumber() / most : NaN;
  });
  if (ends.length < samples * 2) return null;
  // More than enough is no harm: a grey picture may well have what is meant for a coloured one.
  if (ends.every((end, index) => end === index % 2)) return false;
  return ends.every((end, index) => end === 1 - (index % 2)) ? true : null;
}

/**
 * The colours of a palette, one after the other, and the colour space they are written in. Null if it is none, has fewer colours than it says, or
 * colours that not all readers take alike.
 */
function paletteOf(space: PDFObject | undefined): { space: PDFObject; components: Components; colors: Uint8Array } | null {
  if (!(space instanceof PDFArray) || space.lookup(0) !== name('Indexed')) return null;
  const components = isCalibrated(space.lookup(1)) ? null : samplesPerPixel(space.lookup(1));
  const last = space.lookup(2);
  const count = last instanceof PDFNumber ? last.asNumber() + 1 : NaN;
  if (!components || !(Number.isInteger(count) && count > 0)) return null;
  const length = count * components;
  const written = space.lookup(3);
  let colors: Uint8Array = new Uint8Array();
  if (written instanceof PDFHexString) {
    colors = written.asBytes();
  } else if (written instanceof PDFString) {
    colors = written.asBytes();
    // A text out of a locked file comes from pdf-lib without the backslashes that should stand in front of others,
    // and then too short. One that is not as long as it says is not to be trusted with colours.
    if (colors.length !== length) return null;
  } else if (written instanceof PDFRawStream) {
    try {
      colors = unpacked(written);
    } catch {
      return null;
    }
  }
  return colors.length >= length ? { space: space.get(1), components, colors: colors.subarray(0, length) } : null;
}

/**
 * The samples as bytes, so many to a pixel as its colours take. What are such bytes already comes back as it is. Null if one of them stands for a
 * colour that is not in the palette: Chrome makes black of it, and other readers take the last one there is.
 */
export function inBytes(samples: Uint8Array, width: number, height: number, { stored, components, bits, reversed, palette, table }: Colors): Uint8Array | null {
  if (bits === 8 && !reversed && !palette) return samples;
  const wide = width * stored;
  const row = rowLength(width, stored, bits);
  const largest = 2 ** Math.min(bits, 8) - 1;
  const each = components / stored;
  const bytes = new Uint8Array(width * height * components);
  let to = 0;
  for (let y = 0; y < height; y++) {
    const from = y * row;
    for (let x = 0; x < wide; x++) {
      let value: number;
      if (bits === 8) {
        value = samples[from + x]!;
      } else if (bits === 16) {
        // To the nearest byte. 65535 has to become 255, so one step is 257 and not 256, and the second byte counts by how far it is from the first.
        value = samples[from + x * 2]!;
        const beyond = samples[from + x * 2 + 1]! - value;
        if (beyond > 128) value++;
        else if (beyond < -128) value--;
      } else {
        const bit = x * bits;
        value = (samples[from + (bit >> 3)]! >> (8 - bits - (bit & 7))) & largest;
      }
      if (value * each >= table.length) return null;
      for (let part = 0; part < each; part++) bytes[to++] = table[value * each + part]!;
    }
  }
  return bytes;
}
