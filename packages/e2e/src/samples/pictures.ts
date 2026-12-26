import { crc32, deflateSync } from 'node:zlib';
import type { TestFile } from '../files.ts';
import { cameraNotes, type CameraNotes } from './camera.ts';
import { joinBytes, latin1, u32 } from './bytes.ts';
import { displayP3 } from './displayP3.ts';
import { encodeHeic } from './heic.ts';
import { encodeJpeg } from './jpeg.ts';

/**
 * What a picture shows: one colour, or a function that says the colour of every pixel, counted from the top
 * left corner. Colours are `#rrggbb`, or `#rrggbbaa` where they let through what is behind.
 */
export type Paint = string | ((x: number, y: number, width: number, height: number) => string);

export interface PictureOptions {
  /** The colours are Display P3, as in photos from a phone, and the file carries the profile that says so. */
  displayP3?: boolean;
}

export interface JpegOptions extends PictureOptions, CameraNotes {
  /** From 0 to 1, as in the browsers. */
  quality?: number;
  /** One channel of grey instead of three of colour. The colours painted have to be grey. */
  gray?: boolean;
}

export interface HeicOptions {
  /** The file says how solid each pixel is although all of them are, as many a screenshot does. Where one is not, it always says so. */
  layer?: boolean;
  /** Nonsense in place of the picture. The file itself is whole, and nothing can open it. */
  spoiled?: boolean;
}

export function png(name: string, width: number, height: number, paint: Paint = '#ffffff', { displayP3: isP3 = false }: PictureOptions = {}): TestFile {
  const pixels = paintPixels(width, height, paint);
  // A row starts with the filter it went through, and 0 is none.
  const rows = new Uint8Array(height * (1 + width * 4));
  for (let y = 0; y < height; y++) rows.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * (1 + width * 4) + 1);
  const chunk = (type: string, body: Uint8Array) => {
    const content = joinBytes(latin1(type), body);
    return joinBytes(u32(body.length), content, u32(crc32(content)));
  };
  const profile = isP3 ? [chunk('iCCP', joinBytes(latin1('Display P3\0\0'), deflateSync(displayP3())))] : [];
  const bytes = joinBytes(
    latin1('\x89PNG\r\n\x1a\n'),
    // Eight bits in each of four channels.
    chunk('IHDR', joinBytes(u32(width), u32(height), [8, 6, 0, 0, 0])),
    ...profile,
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', new Uint8Array()),
  );
  return { name, bytes };
}

/**
 * A photo. `orientation` says how the camera was held: the picture is stored turned that way, with a note of it.
 * The size and the paint are always as a person sees the photo, so the same description looks the same
 * whatever the orientation.
 */
export function jpeg(name: string, width: number, height: number, paint: Paint = '#ffffff', options: JpegOptions = {}): TestFile {
  const { quality = 0.9, gray = false, displayP3: isP3 = false, orientation = 1 } = options;
  const [storedWidth, storedHeight] = orientation > 4 ? [height, width] : [width, height];
  const stored = turn(paintPixels(width, height, paint), width, height, orientation);
  const segments: [marker: number, content: Uint8Array][] = [];
  const notes = cameraNotes(options);
  if (notes) segments.push([0xe1, joinBytes(latin1('Exif\0\0'), notes)]);
  // The profile fits in one piece of one.
  if (isP3) segments.push([0xe2, joinBytes(latin1('ICC_PROFILE\0'), [1, 1], displayP3())]);
  return { name, bytes: encodeJpeg(stored, storedWidth, storedHeight, { quality, gray, segments }) };
}

/** A photo as an iPhone stores it. Its sides are even. */
export function heic(name: string, width: number, height: number, paint: Paint = '#ffffff', { layer = false, spoiled = false }: HeicOptions = {}): TestFile {
  const pixels = paintPixels(width, height, paint);
  const isSolid = pixels.every((value, at) => at % 4 < 3 || value === 255);
  const bytes = encodeHeic(pixels, width, height, layer || !isSolid);
  // The picture is the last thing in the file.
  if (spoiled) bytes.fill(0x55, Buffer.from(bytes).indexOf('mdat') + 4);
  return { name, bytes };
}

/** From a picture as it is seen to the one that a camera held this way would have stored. */
function turn(seen: Uint8Array, width: number, height: number, orientation: number): Uint8Array {
  if (orientation === 1) return seen;
  const isOnItsSide = orientation > 4;
  const fromRight = [2, 3, 6, 7].includes(orientation);
  const fromBottom = [3, 4, 7, 8].includes(orientation);
  const stored = new Uint8Array(seen.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const across = fromRight ? width - 1 - x : x;
      const down = fromBottom ? height - 1 - y : y;
      const at = isOnItsSide ? across * height + down : down * width + across;
      const from = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel++) stored[at * 4 + channel] = seen[from + channel]!;
    }
  }
  return stored;
}

/** Four quarters, by which it shows how a picture was turned: top left, top right, bottom left, bottom right. */
export function quarters(topLeft: string, topRight: string, bottomLeft: string, bottomRight: string): Paint {
  return (x, y, width, height) => (y < height / 2 ? (x < width / 2 ? topLeft : topRight) : x < width / 2 ? bottomLeft : bottomRight);
}

/** Every pixel different, as in a photo of something busy, so that the file is heavy. The same ones every time. */
export function grain(x: number, y: number): string {
  let mixed = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d);
  mixed ^= mixed >>> 13;
  return `#${(mixed & 0xffffff).toString(16).padStart(6, '0')}`;
}

/** Four bytes for each pixel: red, green, blue and how solid it is. */
function paintPixels(width: number, height: number, paint: Paint): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  let last = '';
  let channels = 0;
  for (let y = 0, at = 0; y < height; y++) {
    for (let x = 0; x < width; x++, at += 4) {
      const color = typeof paint === 'string' ? paint : paint(x, y, width, height);
      // Neighbours are often alike.
      if (color !== last) {
        last = color;
        channels = toNumber(color);
      }
      pixels[at] = channels >>> 24;
      pixels[at + 1] = channels >>> 16;
      pixels[at + 2] = channels >>> 8;
      pixels[at + 3] = channels;
    }
  }
  return pixels;
}

export const parseColor = (color: string): Uint8Array => Uint8Array.from(u32(toNumber(color)));

function toNumber(color: string): number {
  if (!/^#(?:[\da-f]{6}|[\da-f]{8})$/i.test(color)) throw new Error(`"${color}" is not a colour such as #1a2b3c`);
  const value = parseInt(color.slice(1), 16);
  return color.length === 7 ? value * 256 + 255 : value;
}
