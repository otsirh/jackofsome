import { expect, test } from 'vitest';
import { encodeJpeg } from '../src/engine/encode.ts';
import { readJpeg, withoutNotes } from '../src/engine/jpeg.ts';
import { fakeJpeg } from './helpers.ts';

const bytes = (text: string) => [...text].map((char) => char.charCodeAt(0));
/** The markers of a JPEG's segments, up to the one that opens the picture data. */
function markers(jpeg: Uint8Array): number[] {
  const found: number[] = [];
  for (let at = 2; jpeg[at] === 0xff;) {
    found.push(jpeg[at + 1]!);
    if (jpeg[at + 1] === 0xda) break;
    at += 2 + ((jpeg[at + 2]! << 8) | jpeg[at + 3]!);
  }
  return found;
}

test('a JPEG says its size and how many samples a pixel has', () => {
  expect(readJpeg(fakeJpeg(640, 480, 3, 500))).toEqual({ width: 640, height: 480, components: 3 });
  expect(readJpeg(fakeJpeg(4032, 3024, 4, 500))).toEqual({ width: 4032, height: 3024, components: 4 });
  expect(readJpeg(encodeJpeg(new Uint8Array(20 * 10), 20, 10, 1, 0.8))).toEqual({ width: 20, height: 10, components: 1 });
});

test('anything a browser could not read as a JPEG is turned away', () => {
  const jpeg = fakeJpeg(64, 64, 3, 300);
  const changed = (at: number, value: number) => Object.assign(jpeg.slice(), { [at]: value });
  expect(readJpeg(new Uint8Array())).toBeNull();
  expect(readJpeg(new Uint8Array(bytes('%PDF-1.7 and so on')))).toBeNull();
  expect(readJpeg(changed(6, 12)), 'twelve bits a sample').toBeNull();
  expect(readJpeg(changed(3, 0xc3)), 'stored without loss').toBeNull();
  expect(readJpeg(changed(3, 0xc9)), 'packed arithmetically').toBeNull();
  expect(readJpeg(jpeg.subarray(0, 12)), 'cut off before the picture').toBeNull();
  expect(readJpeg(changed(3, 0xc2)), 'progressive').toEqual({ width: 64, height: 64, components: 3 });
});

test('one that says two things of its colours is turned away: a browser goes by the one, and pdf.js by the other', () => {
  const jfif = [0xe0, ...bytes('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const adobe = (transform: number) => [0xee, ...bytes('Adobe'), 0, 100, 0, 0, 0, 0, transform];
  const made = (notes: number[][], names = [1, 2, 3]) => {
    const whole = fakeJpeg(40, 30, names.length, 500, notes);
    const frame = whole.indexOf(0xc0);
    names.forEach((name, part) => (whole[frame + 9 + part * 3] = name));
    return whole;
  };
  expect(readJpeg(made([jfif, adobe(0)]))).toBeNull();
  expect(readJpeg(made([jfif], bytes('RGB')))).toBeNull();
  // Each of them alone is clear, and so are two that agree. Greys and inks are not turned into anything by JFIF's.
  const clear = [made([jfif]), made([adobe(0)]), made([adobe(1)]), made([], bytes('RGB')), made([jfif, adobe(1)]), made([jfif, adobe(1)], bytes('RGB'))];
  for (const one of clear) expect(readJpeg(one)).toEqual({ width: 40, height: 30, components: 3 });
  for (const names of [[1], [1, 2, 3, 4]]) expect(readJpeg(made([jfif, adobe(0)], names))).toMatchObject({ components: names.length });
});

test('the notes that travel with a picture are dropped and the picture is not', () => {
  const jfif = [0xe0, ...bytes('JFIF\0')];
  const adobe = [0xee, ...bytes('Adobe')];
  const noted = fakeJpeg(100, 50, 3, 600, [
    jfif, [0xe1, ...bytes('Exif\0\0turned on its side')], [0xe2, ...bytes('ICC_PROFILE\0a wide one')], adobe, [0xed, ...bytes('Photoshop')], [0xfe, ...bytes('made by a phone')],
  ]);
  expect(markers(noted)).toEqual([0xe0, 0xe1, 0xe2, 0xee, 0xed, 0xfe, 0xc0, 0xda]);

  const clean = withoutNotes(noted);
  // JFIF and Adobe's note say how the colours are stored, so they belong to the picture.
  expect(markers(clean)).toEqual([0xe0, 0xee, 0xc0, 0xda]);
  expect(readJpeg(clean)).toEqual({ width: 100, height: 50, components: 3 });
  const data = (jpeg: Uint8Array) => [...jpeg.subarray(jpeg.findIndex((byte, at) => byte === 0xff && jpeg[at + 1] === 0xda))];
  expect(data(clean)).toEqual(data(noted));
  expect(noted.length - clean.length).toBe(4 * 4 + 'Exif\0\0turned on its side'.length + 'ICC_PROFILE\0a wide one'.length + 'Photoshop'.length + 'made by a phone'.length);
});

test('bytes that cannot be followed as a JPEG come back as they are', () => {
  const other = new Uint8Array(bytes('not a picture at all'));
  expect(withoutNotes(other)).toBe(other);
  const cut = fakeJpeg(10, 10, 3, 200).subarray(0, 8);
  expect(withoutNotes(cut)).toBe(cut);
});
