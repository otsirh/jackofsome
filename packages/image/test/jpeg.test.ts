import { describe, expect, test } from 'vitest';
import { bareJpeg, readPicture, wholeJpeg } from '../src/jpeg.ts';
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

/** The same file with something more in front of every marker. */
function withMore(bytes: Uint8Array, more: (marker: number) => Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  for (let at = 2; at < bytes.length;) {
    const marker = bytes[at] === 0xff && bytes[at + 1] !== 0 ? bytes[at + 1]! : null;
    const alone = marker === null || (marker >= 0xd0 && marker <= 0xd9);
    const length = marker === null ? 1 : alone ? 2 : 2 + (bytes[at + 2]! << 8) + bytes[at + 3]!;
    parts.push(marker === null ? zeros(0) : more(marker), bytes.subarray(at, at + length));
    at += length;
  }
  return join(...parts);
}
/** Any number of these bytes may stand before a marker. Few files have them. */
const withFill = (bytes: Uint8Array) => withMore(bytes, () => zeros(3).fill(0xff));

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

test('a large picture is whole too if nothing is missing but a part of its last corner', () => {
  // 1,200 units, and 900. Nobody would see it in the one, and the other is small enough to be looked at closely.
  for (const [name, shape] of SHAPES.filter(([, { width, sampling = [[2, 2]] }]) => !width && sampling[0]![0] === 2 && sampling[0]![1] === 2)) {
    for (const [height, isLarge] of [[480, true], [360, false]] as const) {
      const options = { ...shape, width: 640, height, detail: shape.scans === 'progressive' ? 60 : 4 };
      const bytes = jpeg(options);
      // With as many bytes all is there that is in front of the last unit, and with one less it is not. Filled up with ones, the
      // last of these bytes may have got a zero behind it.
      const shorter = jpeg({ ...options, lacksLast: true }).subarray(0, -2);
      const begins = shorter.length - (shorter.at(-1) === 0 ? 1 : 0);
      expect(begins).toBeLessThan(bytes.length - 2);
      for (let at = begins - 3; at < bytes.length - 2; at++) {
        const file = bytes.subarray(0, at);
        const where = `${name}, ${height} high, cut at ${at} of ${bytes.length}, and the last unit begins at ${begins}`;
        // Behind a restart it would be grey.
        if (isLarge && at >= begins && shape.restart !== 1) expect(wholeJpeg(file), where).toEqual(join(file, END));
        else expect(wholeJpeg(file), where).toBeNull();
      }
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

describe('a JPEG with nothing but its picture', () => {
  /** What a camera puts in: a small picture, with an end of its own, which may show what was cut off since. */
  const exif = segment(0xe1, 'Exif\0\0', noise(50), jpeg({ width: 16, height: 16, seed: 3 }));
  const NOTES = [
    exif, segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>'), segment(0xe2, 'MPF\0', noise(80)), segment(0xeb, 'JP', noise(80)),
    segment(0xec, 'Ducky'), segment(0xed, 'Photoshop 3.0\0', noise(80)), segment(0xfe, 'Drawn by somebody'),
    // The small picture of the plain old kind, and what one maker of cameras has in the same place.
    segment(0xe0, 'JFXX\0', [0x10], jpeg({ width: 16, height: 16, seed: 4 })), segment(0xe0, 'II', [26, 0, 0, 0], 'HEAPJPGM', noise(40)),
  ];

  test.each(SHAPES)('is the same picture, whatever travelled with it: %s', (_, shape) => {
    const bytes = jpeg({ width: 40, height: 30, ...shape });
    expect(bareJpeg(bytes)).toBe(bytes);
    expect(bareJpeg(jpeg({ width: 40, height: 30, ...shape, notes: NOTES }))).toEqual(bytes);
    // Notes may also stand between two scans, and in front of the end.
    const next = dice(8);
    const isRestart = (marker: number) => marker >= 0xd0 && marker <= 0xd7;
    expect(bareJpeg(withMore(bytes, (marker) => (isRestart(marker) ? zeros(0) : NOTES[next(NOTES.length)]!)))).toEqual(bytes);
    // Once is enough: by this the check of a redacted file tells that nothing is left in a photo.
    const bare = bareJpeg(withFill(bytes))!;
    expect(bareJpeg(bare)).toBe(bare);
  });

  test('ends where the picture does', () => {
    for (const scans of ['together', 'progressive'] as const) {
      const bytes = jpeg({ scans });
      for (const after of [[0], [10], noise(1000), zeros(1000), jpeg({ seed: 2, notes: [exif] }), join('ftypmp42', noise(500))]) expect(bareJpeg(join(bytes, after))).toEqual(bytes);
      // There are many files without the marker of the end. What they have is all picture.
      const endless = bytes.subarray(0, -2);
      expect(bareJpeg(endless)).toBe(endless);
      expect(bareJpeg(join(bytes.subarray(0, 2), exif, bytes.subarray(2, -2)))).toEqual(endless);
    }
  });

  test('still says how its colours are stored, and has its profile if that is asked for', () => {
    const jfif = (width = 0, height = 0) => segment(0xe0, 'JFIF\0', [1, 2, 1], u16(300), u16(300), [width, height], noise(3 * width * height));
    const adobe = segment(0xee, 'Adobe', u16(100), u16(0), u16(0), [1]);
    const profile = [1, 2].map((part) => segment(0xe2, 'ICC_PROFILE\0', [part, 2], noise(200, part)));
    const noted = jpeg({ notes: [jfif(), exif, ...profile, adobe] });
    expect(bareJpeg(noted)).toEqual(jpeg({ notes: [jfif(), adobe] }));
    expect(bareJpeg(noted, { profile: true })).toEqual(jpeg({ notes: [jfif(), ...profile, adobe] }));
    // The first of them has room for a small picture too.
    expect(bareJpeg(jpeg({ notes: [jfif(4, 3), adobe] }))).toEqual(jpeg({ notes: [jfif(), adobe] }));
  });

  test('is not made of what cannot be followed to its picture', () => {
    const bytes = jpeg({ notes: [exif] });
    for (const other of [new Uint8Array(), noise(500), join('not a picture'), join([0xff, 0xd8], noise(500)), join([10], bytes), bytes.subarray(0, 100), join(bytes.subarray(0, 100), noise(300))]) {
      expect(bareJpeg(other)).toBeNull();
    }
  });

  test('has the notes in front of it taken out also if it is damaged, and all of the damaged picture left in', () => {
    const next = dice(4);
    for (let count = 0; count < 300; count++) {
      const shape = SHAPES[next(SHAPES.length)]![1];
      const bytes = jpeg({ width: 40, height: 30, ...shape });
      const start = bytes.findIndex((byte, at) => byte === 0xff && bytes[at + 1] === 0xda) + 14;
      // As when the file was copied from a disk that is wearing out. No byte of it becomes a marker here.
      for (let left = 1 + next(8); left > 0 && bytes.length - 2 > start; left--) {
        const at = start + next(bytes.length - 2 - start);
        if (bytes[at] !== 0xff && bytes[at - 1] !== 0xff) bytes[at] = next(255);
      }
      expect(bareJpeg(bytes)).toBe(bytes);
      expect(bareJpeg(join(bytes.subarray(0, 2), exif, bytes.subarray(2)))).toEqual(bytes);
    }
    // One that did become a marker says that a segment follows, and nothing stands where that would end.
    const bytes = jpeg({ blank: true, width: 200, height: 160 });
    for (const marker of [0xe1, 0xfe, 0xc4, 0xda, 0x01]) {
      const damaged = bytes.slice();
      damaged.set([0xff, marker, 0, 9], bytes.length - 60);
      expect(bareJpeg(damaged)).toBe(damaged);
      expect(bareJpeg(join(damaged, exif))).toEqual(damaged);
    }
  });
});

test('whoever asks for the values of its blocks gets the same ones, however they are stored', () => {
  const valuesOf = (options: JpegOptions) => {
    const blocks: Record<string, Int32Array> = {};
    const nothing = () => {};
    const reading = readPicture(jpeg({ sampling: [[1, 1], [1, 1], [1, 1]], detail: 60, ...options }), {
      block: ({ id }, at) => (blocks[`${id} ${at}`] ??= new Int32Array(64)),
      segment: nothing, scan: nothing, value: nothing, bit: nothing, end: nothing, restart: nothing, finish: nothing,
    });
    while (!reading.next().done);
    return blocks;
  };
  const blocks = valuesOf({});
  expect(Object.keys(blocks)).toHaveLength(3 * 9 * 7);
  // They go from -15 to 15.
  expect([...new Set(Object.values(blocks).flatMap((values) => [...values]))]).toHaveLength(31);
  for (const options of [{ restart: 3 }, { scans: 'apart' }, { scans: 'progressive' }, { scans: 'progressive', restart: 4 }] as const) {
    expect(valuesOf(options)).toEqual(blocks);
  }
});
