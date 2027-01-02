import { crc32, deflateSync } from 'node:zlib';
import type { TestFile } from '../files.ts';
import { cameraNotes, type CameraNotes } from './camera.ts';
import { joinBytes, latin1, u16, u32 } from './bytes.ts';
import { displayP3 } from './displayP3.ts';
import { aboutGainMap } from './gainMap.ts';
import type { Hdr } from './hdr.ts';
import { encodeHeic, type Saying } from './heic.ts';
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
  /** A second picture tells how much brighter each place may get on a screen for HDR, as in photos from a phone: the brighter it is, the more. */
  gainMap?: boolean;
}

/** How the camera was held stands elsewhere in such a file. */
export interface HeicOptions extends PictureOptions, Omit<CameraNotes, 'orientation'> {
  /** The file says how solid each pixel is although all of them are, as many a screenshot does. Where one is not, it always says so. */
  layer?: boolean;
  /** Nonsense in place of the picture. The file itself is whole, and nothing can open it. */
  spoiled?: boolean;
  /** The same second picture as in a JPEG, in the way that iPhones have kept it since 2020, or in that of the standard, which they added later. */
  gainMap?: 'apple' | 'standard';
  /** A single picture for HDR, as cameras take them: ten bits, and light that goes far beyond white, in the way of Canon (PQ) or of Sony and Nikon (HLG). */
  hdr?: Hdr;
  /** How many times as bright as its colour each place of it is. White may be up to 4.9 times as bright: HLG has no more. */
  times?: (x: number, y: number, width: number, height: number) => number;
  /** What the file says of its colours, where that is not simply what they are: nothing, something else, or the same thing in two ways. */
  says?: Saying[];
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
  const { quality = 0.9, gray = false, displayP3: isP3 = false, orientation = 1, gainMap = false } = options;
  const [storedWidth, storedHeight] = orientation > 4 ? [height, width] : [width, height];
  const stored = turn(paintPixels(width, height, paint), width, height, orientation);
  const segments: [marker: number, content: Uint8Array][] = [];
  const notes = cameraNotes(options);
  if (notes) segments.push([0xe1, joinBytes(latin1('Exif\0\0'), notes)]);
  // The profile fits in one piece of one.
  if (isP3) segments.push([0xe2, joinBytes(latin1('ICC_PROFILE\0'), [1, 1], displayP3())]);
  const write = (more: typeof segments) => encodeJpeg(stored, storedWidth, storedHeight, { quality, gray, segments: [...segments, ...more] });
  return { name, bytes: gainMap ? withGainMap(write, stored, storedWidth, storedHeight) : write([]) };
}

/** What stands in front of anything that is said of a gain map. */
const ABOUT_MAP = latin1('urn:iso:std:iso:ts:21496:-1\0');

/**
 * Two photos, one behind the other in one file. The first one has a list of both, which says where the second one starts
 * (MPF). Every program that does not know the list shows the first one and is none the wiser.
 */
function withGainMap(write: (segments: [number, Uint8Array][]) => Uint8Array, pixels: Uint8Array, width: number, height: number): Uint8Array {
  const map = encodeJpeg(pixels.map((_, at) => {
    const [red, green, blue] = pixels.subarray(at - (at % 4));
    return Math.max(0, 2 * (0.299 * red! + 0.587 * green! + 0.114 * blue!) - 255);
  }), width, height, { quality: 0.9, gray: true, segments: [[0xe2, joinBytes(ABOUT_MAP, aboutGainMap())]] });
  const list = (length: number, start: number) => joinBytes(
    latin1('MPF\0MM\0*'), u32(8), u16(3),
    // The version of the list, how many pictures there are, and sixteen bytes about each of them, which follow.
    u16(0xb000), u16(7), u32(4), latin1('0100'), u16(0xb001), u16(4), u32(1), u32(2), u16(0xb002), u16(7), u32(32), u32(50), u32(0),
    // What kind it is, how long and where. The first one is the main picture, and where that is needs no telling.
    u32(0x00030000), u32(length), u32(0), u32(0), u32(0), u32(map.length), u32(start), u32(0),
  );
  const both = (length: number, start: number) => write([[0xe2, list(length, start)], [0xe2, joinBytes(ABOUT_MAP, u16(0), u16(0))]]);
  const { length } = both(0, 0);
  // Places are counted from behind the name of the list.
  const from = Buffer.from(both(0, 0)).indexOf('MPF\0') + 4;
  return joinBytes(both(length, length - from), map);
}

/** A photo as an iPhone stores it. Its sides are even. */
export function heic(name: string, width: number, height: number, paint: Paint = '#ffffff', options: HeicOptions = {}): TestFile {
  const { layer = false, spoiled = false, displayP3: isP3 = false, gainMap, hdr, times = () => 1, says, ...notes } = options;
  const pixels = paintPixels(width, height, paint);
  const isSolid = pixels.every((value, at) => at % 4 < 3 || value === 255);
  const bytes = encodeHeic(pixels, width, height, {
    second: layer || !isSolid ? 'layer' : gainMap, displayP3: isP3, hdr, says, notes, times: (pixel) => times(pixel % width, Math.floor(pixel / width), width, height),
  });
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
