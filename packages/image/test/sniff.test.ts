import { expect, test } from 'vitest';
import { heicColorSpace, isHeic } from '../src/sniff.ts';

type Part = string | number[] | Uint8Array;

function join(...parts: Part[]): Uint8Array {
  const chunks = parts.map((part) => (typeof part === 'string' ? new TextEncoder().encode(part) : Uint8Array.from(part)));
  const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

const u16 = (value: number) => [value >> 8, value & 255];
const u32 = (value: number) => [value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255];
const fixed = (value: number) => u32(Math.round(value * 65536) >>> 0);

function box(type: string, ...content: Part[]): Uint8Array {
  const body = join(...content);
  return join(u32(body.length + 8), type, body);
}

const ftyp = (...brands: string[]) => box('ftyp', brands[0]!, u32(0), ...brands.slice(1));
const VERSION = u32(0);
/** A file whose image has these properties, laid out as a phone lays it out. */
const heic = (...properties: Uint8Array[]) =>
  join(ftyp('heic', 'mif1', 'heic'), box('meta', VERSION, box('hdlr', VERSION, 'pict'), box('iprp', box('ipco', ...properties), box('ipma', VERSION))), box('mdat', [1, 2, 3]));

/** As much of an ICC profile as is read: a heading, a list of tags, and where red and green fall. */
function profile(red: number[], green: number[]): Uint8Array {
  const xyz = (values: number[]) => join('XYZ ', u32(0), ...values.map(fixed));
  return join(new Uint8Array(128), u32(2), 'rXYZ', u32(156), u32(20), 'gXYZ', u32(176), u32(20), xyz(red), xyz(green));
}

const P3 = profile([0.5151, 0.2412, -0.0011], [0.292, 0.6922, 0.0419]);
const SRGB = profile([0.4361, 0.2225, 0.0139], [0.3851, 0.7169, 0.0971]);
const nclx = (primaries: number) => box('colr', 'nclx', u16(primaries), u16(13), u16(6), [128]);

test('photos from an iPhone are recognised by their first bytes', () => {
  expect(isHeic(ftyp('heic', 'mif1', 'MiHE', 'MiPr', 'miaf', 'MiHB', 'heic'))).toBe(true);
  expect(isHeic(ftyp('mif1', 'mif1', 'heic'))).toBe(true);
  expect(isHeic(ftyp('heix', 'mif1'))).toBe(true);
  expect(isHeic(ftyp('msf1', 'hevc'))).toBe(true);
  // Says only that it holds pictures, not how they are stored.
  expect(isHeic(ftyp('mif1', 'miaf'))).toBe(true);
});

test('files that browsers open themselves are left to them', () => {
  expect(isHeic(ftyp('avif', 'mif1', 'miaf'))).toBe(false);
  expect(isHeic(ftyp('mif1', 'avif'))).toBe(false);
  expect(isHeic(ftyp('isom', 'mp42'))).toBe(false);
  expect(isHeic(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0]))).toBe(false);
  expect(isHeic(join('\x89PNG\r\n\x1a\n', u32(13), 'IHDR'))).toBe(false);
  expect(isHeic(new Uint8Array())).toBe(false);
  expect(isHeic(join(u32(20), 'ftyp'))).toBe(false);
});

test('brands past the end of the first box are not its brands', () => {
  expect(isHeic(join(ftyp('isom', 'mp42'), 'heic'))).toBe(false);
});

test('Display P3 is recognised from the profile a phone embeds', () => {
  expect(heicColorSpace(heic(box('colr', 'prof', P3)))).toBe('display-p3');
  expect(heicColorSpace(heic(box('colr', 'rICC', P3)))).toBe('display-p3');
  expect(heicColorSpace(heic(box('colr', 'prof', SRGB)))).toBe('srgb');
});

test('Display P3 is recognised from the number video standards give it', () => {
  expect(heicColorSpace(heic(nclx(12)))).toBe('display-p3');
  expect(heicColorSpace(heic(nclx(1)))).toBe('srgb');
});

test('the colours are found among other properties', () => {
  const size = box('ispe', VERSION, u32(4032), u32(3024));
  expect(heicColorSpace(heic(box('hvcC', [1, 2, 3, 4, 5]), size, nclx(1), box('colr', 'prof', P3), box('irot', [1])))).toBe('display-p3');
});

test('a file that says nothing about its colours is taken as sRGB', () => {
  expect(heicColorSpace(heic())).toBe('srgb');
  expect(heicColorSpace(ftyp('heic'))).toBe('srgb');
  expect(heicColorSpace(new Uint8Array())).toBe('srgb');
});

test('a damaged file does not stop the picture from opening', () => {
  const whole = heic(box('colr', 'prof', P3));
  for (let length = 0; length < whole.length; length += 7) expect(() => heicColorSpace(whole.subarray(0, length))).not.toThrow();
  // A profile that points outside itself.
  const broken = join(new Uint8Array(128), u32(2), 'rXYZ', u32(9000), u32(20), 'gXYZ', u32(9000), u32(20));
  expect(heicColorSpace(heic(box('colr', 'prof', broken)))).toBe('srgb');
  expect(heicColorSpace(heic(box('colr', 'prof')))).toBe('srgb');
  // A box that claims to be longer than the file.
  expect(heicColorSpace(join(ftyp('heic'), u32(5000), 'meta', VERSION))).toBe('srgb');
});

test('a view into a larger buffer is read from where it starts', () => {
  const whole = heic(nclx(12));
  const padded = join([9, 9, 9, 9, 9], whole, [9, 9]);
  expect(heicColorSpace(padded.subarray(5, 5 + whole.length))).toBe('display-p3');
  expect(isHeic(padded.subarray(5, 5 + 32))).toBe(true);
});
