import { describe, expect, test } from 'vitest';
import { heic, jpeg, png, quarters } from '../../e2e/src/samples/pictures.ts';
import { hideGainMap } from '../src/gainMap.ts';
import { inspect } from '../src/whole.ts';

const paint = quarters('#e61e1e', '#1ec828', '#f0961e', '#fafafa');
const photo = (options?: Parameters<typeof jpeg>[4]) => jpeg('a.jpg', 64, 48, paint, { displayP3: true, orientation: 6, location: [42.7, 23.3], ...options }).bytes;
const shot = (options?: Parameters<typeof heic>[4]) => heic('a.heic', 64, 48, paint, { displayP3: true, ...options }).bytes;

/** Where in the file the map is named, and how long that is. */
const WITH_MAP: [kind: string, bytes: Uint8Array, name: string][] = [
  ['JPEG', photo({ gainMap: true }), 'MPF\0'],
  ['HEIC from an iPhone since 2020', shot({ gainMap: 'apple' }), 'urn:com:apple:photo:2020:aux:hdrgainmap'],
  ['HEIC by the standard', shot({ gainMap: 'standard' }), 'tmap\0'],
];
const WITHOUT: [kind: string, bytes: Uint8Array][] = [
  ['JPEG', photo()], ['HEIC', shot()], ['HEIC that says how solid it is', shot({ layer: true })], ['PNG', png('a.png', 64, 48, paint, { displayP3: true }).bytes],
];
const indexOf = (bytes: Uint8Array, text: string) => Buffer.from(bytes).indexOf(text, 0, 'latin1');

describe('a photo with a gain map', () => {
  test.each(WITH_MAP)('%s: the map is named no more, and all else is as it was', (_, bytes, name) => {
    const at = indexOf(bytes, name);
    expect(at).toBeGreaterThan(0);
    const hidden = bytes.slice();
    expect(hideGainMap(hidden)).toBe(true);
    expect(hidden).toHaveLength(bytes.length);
    expect(indexOf(hidden, name)).toBe(-1);
    const changed = [...bytes.keys()].filter((index) => hidden[index] !== bytes[index]);
    // The list of pictures in a JPEG is as long as its segment says. In a HEIC one letter is enough.
    const length = name === 'MPF\0' ? bytes[at - 2]! * 256 + bytes[at - 1]! - 2 : name.length;
    expect(changed[0]).toBeGreaterThanOrEqual(at);
    expect(changed.at(-1)).toBeLessThan(at + length);
    // Nothing is left to hide.
    expect(hideGainMap(hidden)).toBe(false);
  });

  test.each(WITH_MAP)('%s: a browser gets a copy that says nothing of the map', async (_, bytes, name) => {
    const file = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/x' });
    const given = await inspect(file);
    expect(given.lacks).toBeNull();
    expect(given.file).not.toBe(file);
    expect([given.file.type, given.file.size]).toEqual(['image/x', bytes.length]);
    expect(indexOf(new Uint8Array(await given.file.arrayBuffer()), name)).toBe(-1);
  });
});

test.each(WITHOUT)('%s without a gain map: not a byte is changed, and a browser gets the file itself', async (_, bytes) => {
  const same = bytes.slice();
  expect(hideGainMap(same)).toBe(false);
  expect(Buffer.from(same).equals(bytes)).toBe(true);
  const file = new Blob([bytes as Uint8Array<ArrayBuffer>]);
  expect((await inspect(file)).file).toBe(file);
});

test('a file that ends anywhere, or says nonsense, does no harm', () => {
  for (const [, bytes] of [...WITH_MAP, ...WITHOUT]) {
    // All that is said of the picture stands in front of it, and the picture itself is large.
    for (let length = 0; length < Math.min(bytes.length, 2500); length++) expect(() => hideGainMap(bytes.slice(0, length))).not.toThrow();
    for (let at = 0; at < Math.min(bytes.length, 2500); at++) {
      const broken = bytes.slice();
      broken[at] = 0xff;
      expect(() => hideGainMap(broken)).not.toThrow();
    }
  }
});

test('what follows a JPEG is not read: it may say anything', () => {
  const two = Buffer.concat([photo(), photo({ gainMap: true })]);
  expect(hideGainMap(two)).toBe(false);
});
