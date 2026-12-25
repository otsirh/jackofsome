import { describe, expect, test } from 'vitest';
import { wholeJpeg } from '../src/jpeg.ts';
import { dice, END, jpeg, join, noise, segment, u16, zeros, type JpegOptions } from './files.ts';

/** Every way of storing a picture that is common: how the colours are sampled, how many scans there are, and whether they are parted. */
const SHAPES: [string, JpegOptions][] = [
  ['as cameras store it', {}],
  ['colours at half the width', { sampling: [[2, 1], [1, 1], [1, 1]] }],
  ['colours in full', { sampling: [[1, 1], [1, 1], [1, 1]] }],
  ['grey', { sampling: [[1, 1]] }],
  ['grey that says it is sampled like a colour', { sampling: [[2, 2]] }],
  ['with inks for a press', { sampling: [[1, 1], [1, 1], [1, 1], [1, 1]] }],
  ['restarts', { restart: 3 }],
  ['a restart after every unit', { restart: 1 }],
  ['a scan for each colour', { scans: 'apart' }],
  ['a scan for each colour, with restarts', { scans: 'apart', restart: 5 }],
  ['progressive', { scans: 'progressive' }],
  ['progressive with restarts', { scans: 'progressive', restart: 4 }],
  ['progressive and grey', { scans: 'progressive', sampling: [[1, 1]] }],
  ['full of detail', { detail: 60 }],
  ['progressive and full of detail', { scans: 'progressive', detail: 60 }],
  ['a single pixel', { width: 1, height: 1 }],
  ['a blank page', { blank: true, width: 200, height: 160 }],
  ['a blank page, progressive', { blank: true, width: 200, height: 160, scans: 'progressive' }],
];

/** Any number of these bytes may stand before a marker. Few files have them. */
function withFill(bytes: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  for (let at = 2; at < bytes.length;) {
    const marker = bytes[at] === 0xff && bytes[at + 1] !== 0 ? bytes[at + 1]! : null;
    const alone = marker === null || (marker >= 0xd0 && marker <= 0xd9);
    const length = marker === null ? 1 : alone ? 2 : 2 + (bytes[at + 2]! << 8) + bytes[at + 3]!;
    parts.push(marker === null ? zeros(0) : zeros(3).fill(0xff), bytes.subarray(at, at + length));
    at += length;
  }
  return join(...parts);
}

describe.each(SHAPES)('%s', (_, shape) => {
  const bytes = jpeg({ width: 40, height: 30, ...shape });

  test('whole, it comes back as it is', () => {
    expect(wholeJpeg(bytes)).toBe(bytes);
    const filled = withFill(bytes);
    expect(filled.length).toBeGreaterThan(bytes.length);
    expect(wholeJpeg(filled)).toBe(filled);
  });

  test('without the marker of its end it is whole too, and gets it', () => {
    expect(wholeJpeg(bytes.subarray(0, -1))).toEqual(bytes);
    expect(wholeJpeg(bytes.subarray(0, -2))).toEqual(bytes);
    expect(wholeJpeg(withFill(bytes).subarray(0, -5))).toEqual(join(withFill(bytes).subarray(0, -5), END));
  });

  test('cut off anywhere else, it is not', () => {
    // At every place, or at every third where there are many scans to go through each time.
    for (let at = bytes.length - 3; at >= 2; at -= shape.scans === 'progressive' ? 3 : 1) expect(wholeJpeg(bytes.subarray(0, at)), `cut at ${at} of ${bytes.length}`).toBeNull();
    const filled = withFill(bytes);
    const next = dice(5);
    for (let count = 0; count < 60; count++) {
      const at = 2 + next(filled.length - 7);
      expect(wholeJpeg(filled.subarray(0, at)), `with fill, cut at ${at} of ${filled.length}`).toBeNull();
    }
  });
});

test('a larger picture is told from its halves as well, at places picked at random', () => {
  const next = dice(7);
  for (const [name, shape] of SHAPES.filter(([, { width }]) => !width)) {
    const bytes = jpeg({ ...shape, width: 200 + next(200), height: 150 + next(150), seed: next(1000) });
    expect(wholeJpeg(bytes.subarray(0, -2)), name).toEqual(bytes);
    for (let count = 0; count < 25; count++) {
      const at = 22 + next(bytes.length - 24);
      expect(wholeJpeg(bytes.subarray(0, at)), `${name}, cut at ${at} of ${bytes.length}`).toBeNull();
      // What a copy that stopped leaves on some systems.
      expect(wholeJpeg(join(bytes.subarray(0, at - 20), zeros(bytes.length - at + 20))), `${name}, zeros from ${at - 20} of ${bytes.length}`).toBeNull();
    }
  }
});

test('whatever comes after the end does not matter', () => {
  const second = jpeg({ seed: 2 });
  for (const scans of ['together', 'progressive'] as const) {
    const bytes = jpeg({ scans });
    for (const after of [[0], [0xff], noise(1000), zeros(1000), second, second.subarray(0, 700)]) {
      const longer = join(bytes, after);
      expect(wholeJpeg(longer)).toBe(longer);
    }
    // The same without the marker in between: the picture is all there, and nothing after it belongs to it.
    for (const after of [[0], noise(1000), zeros(1000)]) expect(wholeJpeg(join(bytes.subarray(0, -2), after))).toEqual(bytes);
  }
});

test('the small picture that a camera puts into its notes has an end of its own, and that one does not count', () => {
  const small = jpeg({ width: 16, height: 16 });
  const bytes = jpeg({ notes: [segment(0xe1, 'Exif\0\0', noise(50), small), segment(0xe2, 'ICC_PROFILE\0', END, END)] });
  expect(wholeJpeg(bytes)).toBe(bytes);
  expect(wholeJpeg(bytes.subarray(0, -2))).toEqual(bytes);
  for (let at = 2; at < bytes.length - 2; at++) expect(wholeJpeg(bytes.subarray(0, at)), `cut at ${at} of ${bytes.length}`).toBeNull();
});

test('what cannot be followed as a JPEG is left for a browser to judge', () => {
  const bytes = jpeg();
  for (const other of [new Uint8Array(), noise(500), join('not a picture'), join([0xff, 0xd8], noise(500)), join(bytes.subarray(0, 100), noise(300))]) {
    expect(wholeJpeg(other)).toBe(other);
  }
});

test('a file that is damaged and not cut off is left for a browser too, also without the marker of its end', () => {
  const bytes = jpeg({ restart: 3 });
  const data = bytes.length - 700;
  const whole = (from: number, ...other: number[]) => {
    const damaged = bytes.slice(0, -2);
    damaged.set(other, from);
    expect(wholeJpeg(damaged)).toEqual(join(damaged, END));
  };
  whole(data, 0xff, 0x4f);
  whole(data, 0xff, 0xff, 0xff);
  const restart = bytes.findIndex((byte, at) => at > data && byte === 0xff && bytes[at + 1]! >> 3 === 0xd0 >> 3);
  whole(restart, 0, 0);
  whole(restart, 0xff, 0xc4);
  const at = (marker: number) => bytes.findIndex((byte, index) => byte === 0xff && bytes[index + 1] === marker);
  // With codes that were left out, or with a colour that it said nothing of.
  whole(at(0xc4), 0xff, 0xfe);
  whole(at(0xda) + 5, 9);
  // Of a kind that no browser reads: then it cannot be told whether something is missing.
  const rare = bytes.slice(0, data);
  rare[at(0xc0) + 1] = 0xc9;
  expect(wholeJpeg(rare)).toEqual(join(rare, END));
});

test('damage of any kind neither stops it nor makes it fail', () => {
  const next = dice(3);
  for (let count = 0; count < 300; count++) {
    const bytes = jpeg({ width: 40, height: 30, ...SHAPES[next(SHAPES.length)]![1] }).subarray(0, -2);
    for (let left = 1 + next(8); left > 0; left--) bytes[next(4) === 0 ? next(bytes.length) : next(500) % bytes.length] = next(256);
    expect(() => wholeJpeg(bytes)).not.toThrow();
  }
});

test('a size that the file has no room for is not believed', () => {
  for (const scans of ['together', 'progressive'] as const) {
    const bytes = jpeg({ scans });
    const frame = bytes.findIndex((byte, at) => byte === 0xff && bytes[at + 1]! >> 2 === 0xc0 >> 2);
    expect(wholeJpeg(join(bytes.subarray(0, frame + 5), u16(65500), u16(65500), bytes.subarray(frame + 9, -2)))).toBeNull();
    expect(wholeJpeg(join(bytes.subarray(0, frame + 5), u16(0), u16(70), bytes.subarray(frame + 9, -2)))).toBeNull();
  }
});
