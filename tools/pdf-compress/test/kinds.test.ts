import { PDFArray, PDFHexString, PDFRawStream, PDFString, type PDFDocument, type PDFRef } from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { encodeJpeg } from '../src/engine/encode.ts';
import { BEST, FLOOR } from '../src/engine/levels.ts';
import type { Pixels } from '../src/engine/pictures.ts';
import { ascii85, codec, fakeJpeg, guessed, jpeg, lzw, make, n, noise, numberOf, page, picture, run, shownOn } from './helpers.ts';

/** Not a whole number of bytes to a row, at any number of bits. */
const [WIDTH, HEIGHT] = [251, 180];
const PIXELS = WIDTH * HEIGHT;
const A4: [number, number] = [595, 842];
const flat = (bytes: Uint8Array) => new Uint8Array(deflateSync(bytes));

/** Presses a file with one picture on its page, hard enough for any picture, and says what became of it and what the codec was given. */
async function press(build: (doc: PDFDocument) => PDFRef): Promise<{ given: Pixels; after: PDFRawStream; before: PDFRawStream }> {
  const source = await make((doc) => void page(doc, A4, 'q 595 0 0 355 0 0 cm /Im0 Do Q', { Im0: build(doc) }));
  const given: Pixels[] = [];
  const { recode } = codec(0.05);
  const result = await run(source, 1, (pixels, ...asked) => {
    given.push(pixels);
    return recode(pixels, ...asked);
  });
  expect(result).toMatchObject({ recoded: 1, failed: 0, broken: 0 });
  return { given: given[0]!, after: await shownOn(result.file, 'Im0'), before: await shownOn(source, 'Im0') };
}

const entry = (stream: PDFRawStream, key: string) => String(stream.dict.lookup(n(key)));

// ------------------------------------------------- places in a palette

describe('a picture that holds places in a palette', () => {
  /** Colours without any order, as in the palette of a GIF. */
  const palette = (colors: number, components: number) => noise(colors * components, 21);
  const places = (bits: number) => noise(PIXELS, 22).map((value) => value & (2 ** bits - 1));
  /** So many bits to a place, and every row from a new byte on. */
  const packed = (values: Uint8Array, bits: number) => {
    const row = Math.ceil((WIDTH * bits) / 8);
    const bytes = new Uint8Array(row * HEIGHT);
    values.forEach((value, at) => {
      const bit = (at % WIDTH) * bits;
      bytes[Math.floor(at / WIDTH) * row + (bit >> 3)]! |= value << (8 - bits - (bit & 7));
    });
    return bytes;
  };
  const looked = (values: Uint8Array, colors: Uint8Array, components: number) =>
    new Uint8Array(PIXELS * components).map((_, at) => colors[values[Math.floor(at / components)]! * components + (at % components)]!);

  test.each([8, 4, 2])('is handed over in the colours of the palette, at %i bits a place', async (bits) => {
    const colors = palette(2 ** bits, 3);
    const { given, after } = await press((doc) => picture(doc, flat(packed(places(bits), bits)), {
      Width: WIDTH, Height: HEIGHT, BitsPerComponent: bits, Filter: 'FlateDecode', Decode: [0, 2 ** bits - 1],
      ColorSpace: ['Indexed', 'DeviceRGB', 2 ** bits - 1, PDFHexString.of(Buffer.from(colors).toString('hex'))],
    }));
    expect(given).toMatchObject({ form: 'samples', components: 3, width: WIDTH, height: HEIGHT });
    expect(given.bytes).toEqual(looked(places(bits), colors, 3));
    // The new picture holds the colours themselves, so it no longer says that they are places in a palette.
    expect([entry(after, 'ColorSpace'), entry(after, 'BitsPerComponent'), entry(after, 'Filter')]).toEqual(['/DeviceRGB', '8', '/DCTDecode']);
    // This was about places, and for colours it would mean something else.
    expect(after.dict.has(n('Decode'))).toBe(false);
  });

  test('takes the colour space of its palette with it, here one of inks, and the palette may stand anywhere', async () => {
    const profile = noise(500, 23);
    const colors = palette(256, 4);
    const { given, after } = await press((doc) => {
      const space = doc.context.obj(['ICCBased', doc.context.register(doc.context.stream(profile, { N: 4 }))]);
      const stream = doc.context.register(doc.context.flateStream(colors));
      const all = doc.context.register(doc.context.obj(['Indexed', doc.context.register(space), 255, stream]));
      return picture(doc, flat(places(8)), { Width: WIDTH, Height: HEIGHT, Filter: 'FlateDecode', ColorSpace: all });
    });
    expect(given.bytes).toEqual(looked(places(8), colors, 4));
    const space = after.dict.lookup(n('ColorSpace'), PDFArray);
    expect(space.lookup(0)).toBe(n('ICCBased'));
    expect(space.lookup(1, PDFRawStream).contents).toEqual(profile);
  });

  test('may hold greys, or a palette written as a text with any bytes in it', async () => {
    // Brackets and backslashes stand for themselves in such a text only behind a backslash.
    const colors = new Uint8Array(256).map((_, at) => 255 - at);
    const text = [...colors].map((value) => ('()\\'.includes(String.fromCharCode(value)) ? `\\${String.fromCharCode(value)}` : value === 13 ? '\\r' : String.fromCharCode(value))).join('');
    const { given, after } = await press((doc) => picture(doc, flat(places(8)), {
      Width: WIDTH, Height: HEIGHT, Filter: 'FlateDecode', ColorSpace: ['Indexed', 'DeviceGray', 255, PDFString.of(text)],
    }));
    expect(given.components).toBe(1);
    expect(given.bytes).toEqual(looked(places(8), colors, 1));
    expect(entry(after, 'ColorSpace')).toBe('/DeviceGray');
  });

  test('may use only some of the places, but counts as damaged if one of them is not in the palette', async () => {
    const colors = palette(100, 3);
    const upTo = (last: number) => (doc: PDFDocument) => picture(doc, flat(places(8).map((value) => value % (last + 1))), {
      Width: WIDTH, Height: HEIGHT, Filter: 'FlateDecode', ColorSpace: ['Indexed', 'DeviceRGB', 99, PDFHexString.of(Buffer.from(colors).toString('hex'))],
    });
    const { given } = await press(upTo(99));
    expect(given.bytes).toEqual(looked(places(8).map((value) => value % 100), colors, 3));

    const source = await make((doc) => void page(doc, A4, 'q 595 0 0 355 0 0 cm /Im0 Do Q', { Im0: upTo(100)(doc) }));
    expect(await run(source, 1, codec().recode)).toMatchObject({ recoded: 0, failed: 0, broken: 1 });
  });

  test('is left with its palette by a pass that gains nothing, even if the one before did without it', async () => {
    const colors = palette(256, 3);
    const source = await make((doc) => {
      const stream = doc.context.register(doc.context.stream(colors));
      const small = picture(doc, flat(places(8)), { Width: WIDTH, Height: HEIGHT, Filter: 'FlateDecode', ColorSpace: ['Indexed', 'DeviceRGB', 255, stream] });
      page(doc, A4, 'q 595 0 0 842 0 0 cm /Large Do /Small Do Q', { Large: jpeg(doc, 2480, 3508, 1_500_000), Small: small });
    });
    // The first level does not do, the next one tried does too much, and the one after that is right, but too mild for the small one to gain by.
    const qualities: number[] = [];
    const result = await run(source, 700_000, async ({ components, width }, size, quality) => {
      if (qualities.at(-1) !== quality) qualities.push(quality);
      const harsh = quality < FLOOR + 0.01;
      const length = width === WIDTH ? (harsh ? 1000 : 1_000_000) : harsh ? 100_000 : quality === BEST ? 1_450_000 : 450_000;
      return fakeJpeg(size.width, size.height, components, length);
    });
    expect([qualities.length, qualities[1]]).toEqual([3, expect.closeTo(FLOOR, 6)]);
    expect(result).toMatchObject({ recoded: 1, failed: 0, broken: 0 });

    const small = await shownOn(result.file, 'Small');
    expect(entry(small, 'Filter')).toBe('/FlateDecode');
    expect(small.dict.lookup(n('ColorSpace'), PDFArray).lookup(3, PDFRawStream).contents).toEqual(colors);
  });
});

// ---------------------------------------------------- bits and their meaning

/** What a reader makes of samples of two bytes: 65535 is 255. */
const rounded = (bytes: Uint8Array) => new Uint8Array(bytes.length / 2).map((_, at) => Math.round((bytes[at * 2]! * 256 + bytes[at * 2 + 1]!) / 257));

describe('samples of another number of bits', () => {
  test.each([['DeviceRGB', 3], ['DeviceGray', 1]] as const)('two bytes each, in %s, come over to the nearest byte', async (space, components) => {
    const deep = noise(PIXELS * components * 2, 31);
    const { given, after } = await press((doc) => picture(doc, flat(guessed(deep, WIDTH * components * 2, components * 2, [1, 2, 3, 4, 0])), {
      Width: WIDTH, Height: HEIGHT, BitsPerComponent: 16, ColorSpace: space, Filter: 'FlateDecode',
      DecodeParms: { Predictor: 15, Colors: components, Columns: WIDTH, BitsPerComponent: 16 },
    }));
    expect(given).toMatchObject({ form: 'samples', components });
    expect(given.bytes).toEqual(rounded(deep));
    expect([entry(after, 'BitsPerComponent'), entry(after, 'ColorSpace')]).toEqual(['8', `/${space}`]);
  });

  test.each([4, 2])('%i bits each run from black to white all the same', async (bits) => {
    const row = Math.ceil((WIDTH * bits) / 8);
    const bytes = noise(row * HEIGHT * 2, 32).subarray(0, row * HEIGHT);
    const { given, after } = await press((doc) => picture(doc, flat(bytes), {
      Width: WIDTH, Height: HEIGHT, BitsPerComponent: bits, ColorSpace: 'DeviceGray', Filter: 'FlateDecode',
    }));
    const wanted = new Uint8Array(PIXELS).map((_, at) => {
      const bit = (at % WIDTH) * bits;
      return (((bytes[Math.floor(at / WIDTH) * row + (bit >> 3)]! >> (8 - bits - (bit & 7))) & (2 ** bits - 1)) * 255) / (2 ** bits - 1);
    });
    expect(given.bytes).toEqual(wanted);
    expect(entry(after, 'BitsPerComponent')).toBe('8');
  });
});

describe('a picture that says what its smallest and largest samples stand for', () => {
  test.each([8, 16])('reversed samples of %i bits are handed over as what they stand for', async (bits) => {
    const samples = noise((PIXELS * 3 * bits) / 8, 41);
    const { given, after } = await press((doc) => picture(doc, flat(samples), {
      Width: WIDTH, Height: HEIGHT, BitsPerComponent: bits, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode', Decode: [1, 0, 1, 0, 1, 0],
    }));
    expect(given.bytes).toEqual((bits === 16 ? rounded(samples) : samples).map((value) => 255 - value));
    expect(after.dict.has(n('Decode'))).toBe(false);
  });

  test('zero to one is what they stand for anyway, however often it is said', async () => {
    const samples = noise(PIXELS, 42);
    const { given } = await press((doc) => picture(doc, flat(samples), { Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceGray', Filter: 'FlateDecode', Decode: [0, 1, 0, 1, 0, 1] }));
    expect(given.bytes).toEqual(samples);
  });

  test('a JPEG holds the same samples again, and what they stand for stays written next to it', async () => {
    const { given, after } = await press((doc) => jpeg(doc, 800, 600, 50_000, { Decode: [1, 0, 1, 0, 1, 0] }));
    expect(given.form).toBe('jpeg');
    expect(entry(after, 'Decode')).toBe('[ 1 0 1 0 1 0 ]');
  });
});

// ------------------------------------------------------ inks of a press

describe('a picture in the inks of a press', () => {
  test('is handed over in its four inks, and stays in them', async () => {
    const inks = noise(PIXELS * 4, 45);
    const profile = noise(500, 46);
    const { given, after } = await press((doc) => picture(doc, flat(guessed(inks, WIDTH * 4, 4, [4, 2])), {
      Width: WIDTH, Height: HEIGHT, ColorSpace: ['ICCBased', doc.context.register(doc.context.stream(profile, { N: 4 }))], Filter: 'FlateDecode',
      DecodeParms: { Predictor: 15, Colors: 4, Columns: WIDTH },
    }));
    expect(given).toMatchObject({ form: 'samples', components: 4 });
    expect(given.bytes).toEqual(inks);
    expect(after.dict.lookup(n('ColorSpace'), PDFArray).lookup(1, PDFRawStream).contents).toEqual(profile);
  });

  test('may be a JPEG that holds them upside down, as Photoshop writes it', async () => {
    const inks = noise(PIXELS * 4, 47);
    const { given, after } = await press((doc) => picture(doc, encodeJpeg(inks, WIDTH, HEIGHT, 4, 1), {
      Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceCMYK', Filter: 'DCTDecode', Decode: [1, 0, 1, 0, 1, 0, 1, 0],
    }));
    // A browser would hand over red, green and blue. The inks come as they are in the JPEG, and what they stand for stays written next to it.
    expect(given).toMatchObject({ form: 'samples', components: 4, width: WIDTH, height: HEIGHT });
    expect(given.bytes.length).toBe(inks.length);
    expect(given.bytes.reduce((most, value, at) => Math.max(most, Math.abs(value - inks[at]!)), 0)).toBeLessThanOrEqual(6);
    expect([entry(after, 'ColorSpace'), entry(after, 'Decode')]).toEqual(['/DeviceCMYK', '[ 1 0 1 0 1 0 1 0 ]']);
  });

  test('stays as it is if it is a JPEG that nobody can read', async () => {
    const source = await make((doc) => void page(doc, A4, 'q 595 0 0 355 0 0 cm /Im0 Do Q', {
      Im0: picture(doc, fakeJpeg(800, 600, 4, 50_000), { Width: 800, Height: 600, ColorSpace: 'DeviceCMYK', Filter: 'DCTDecode' }),
    }));
    expect(await run(source, 1, codec().recode)).toMatchObject({ recoded: 0, failed: 0, broken: 1 });
  });
});

// ----------------------------------------------- packed several times over

describe('a picture packed several times over', () => {
  const samples = noise(PIXELS * 3, 51);

  test('is unpacked as often', async () => {
    const rows = guessed(samples, WIDTH * 3, 3, [2]);
    const { given, after } = await press((doc) => picture(doc, ascii85(flat(rows)), {
      Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceRGB', Filter: ['ASCII85Decode', 'FlateDecode'], DecodeParms: [null, { Predictor: 15, Colors: 3, Columns: WIDTH }],
    }));
    expect(given.bytes).toEqual(samples);
    expect([entry(after, 'Filter'), after.dict.has(n('DecodeParms'))]).toEqual(['/DCTDecode', false]);
  });

  test('or in the way of old programs', async () => {
    const { given } = await press((doc) => picture(doc, lzw(samples), { Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceRGB', Filter: 'LZWDecode' }));
    expect(given.bytes).toEqual(samples);
  });

  test('or not packed at all', async () => {
    const { given, after } = await press((doc) => picture(doc, samples, { Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceRGB' }));
    expect(given.bytes).toEqual(samples);
    expect(entry(after, 'Filter')).toBe('/DCTDecode');
  });

  test('a JPEG written in letters is handed over as the JPEG it is', async () => {
    const photo = fakeJpeg(800, 600, 3, 50_000);
    const { given, after } = await press((doc) => picture(doc, new TextEncoder().encode(`${Buffer.from(photo).toString('hex')}>`), {
      Width: 800, Height: 600, ColorSpace: 'DeviceRGB', Filter: ['ASCIIHexDecode', 'DCTDecode'],
    }));
    expect(given.form).toBe('jpeg');
    expect(given.bytes).toEqual(photo);
    expect(entry(after, 'Filter')).toBe('/DCTDecode');
  });
});

// --------------------------------------------------- seen through a mask

describe('a picture that is seen through a mask', () => {
  const samples = noise(PIXELS * 3, 61);
  const solid = noise(PIXELS, 62);

  test('is handed over with how solid each pixel is, and the mask itself stays byte for byte', async () => {
    const { given, after, before } = await press((doc) => picture(doc, flat(samples), {
      Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode',
      SMask: picture(doc, flat(solid), { Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceGray', Filter: 'FlateDecode' }),
    }));
    expect(given.mask).toEqual({ width: WIDTH, height: HEIGHT, bytes: solid });
    const mask = (stream: PDFRawStream) => stream.dict.lookup(n('SMask')) as PDFRawStream;
    expect(mask(after).contents).toEqual(mask(before).contents);
  });

  test('may have a mask of fewer bits, or one that says what is hidden', async () => {
    const row = Math.ceil(WIDTH / 2);
    const rough = noise(row * HEIGHT, 63);
    const soft = await press((doc) => picture(doc, flat(samples), {
      Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode',
      SMask: picture(doc, flat(rough), { Width: WIDTH, Height: HEIGHT, BitsPerComponent: 4, ColorSpace: 'DeviceGray', Decode: [1, 0], Filter: 'FlateDecode' }),
    }));
    expect(soft.given.mask).toMatchObject({ width: WIDTH, height: HEIGHT });
    expect([...soft.given.mask!.bytes.subarray(0, 2)]).toEqual([255 - (rough[0]! >> 4) * 17, 255 - (rough[0]! & 15) * 17]);

    const hard = await press((doc) => picture(doc, flat(samples), {
      Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode',
      // A one hides, unless the mask says otherwise. Such a mask may have any size.
      Mask: picture(doc, flat(new Uint8Array([0b10100000, 0b01000000])), { Width: 3, Height: 2, BitsPerComponent: 1, ImageMask: true, Filter: 'FlateDecode' }),
    }));
    expect(hard.given.mask).toEqual({ width: 3, height: 2, bytes: new Uint8Array([0, 255, 0, 255, 0, 255]) });
  });

  test('may have a soft mask of another size only if it is a JPEG already', async () => {
    const fine = noise(1600 * 1200, 64);
    const seenThroughIt = (doc: PDFDocument) => picture(doc, flat(fine), { Width: 1600, Height: 1200, ColorSpace: 'DeviceGray', Filter: 'FlateDecode' });
    const { given } = await press((doc) => jpeg(doc, 800, 600, 50_000, { SMask: seenThroughIt(doc) }));
    expect(given.mask).toEqual({ width: 1600, height: 1200, bytes: fine });
  });

  test('may itself be what the rest of a page is seen through, and then it stays byte for byte', async () => {
    const grey = (doc: PDFDocument, seed: number) => picture(doc, flat(noise(90_000, seed)), { Width: 300, Height: 300, ColorSpace: 'DeviceGray', Filter: 'FlateDecode' });
    const source = await make((doc) => {
      const drawing = (content: string, more: Record<string, unknown>) => doc.context.register(doc.context.stream(content, { BBox: [0, 0, 600, 800], ...more } as never));
      const [plain, within, tile] = [grey(doc, 1), grey(doc, 2), grey(doc, 3)];
      const inner = drawing('/Deep Do', { Subtype: 'Form', Resources: { XObject: { Deep: within } } });
      const pattern = drawing('/Tile Do', { PatternType: 1, PaintType: 1, TilingType: 1, XStep: 600, YStep: 800, Resources: { XObject: { Tile: tile } } });
      const group = drawing('/Plain Do /Inner Do /Pattern cs /P scn 0 0 600 800 re f', {
        Subtype: 'Form', Group: { S: 'Transparency', CS: 'DeviceGray' }, Resources: { XObject: { Plain: plain, Inner: inner }, Pattern: { P: pattern } },
      });
      const added = page(doc, [600, 800], '/G gs /Photo Do', { Photo: jpeg(doc, 800, 600, 50_000), Plain: plain, Within: within, Tile: tile });
      added.node.Resources()!.set(n('ExtGState'), doc.context.obj({ G: { SMask: { S: 'Luminosity', G: group } } }));
    });
    const result = await run(source, 1, codec().recode);
    expect(result.recoded).toBe(1);
    for (const key of ['Plain', 'Within', 'Tile']) expect((await shownOn(result.file, key)).contents).toEqual((await shownOn(source, key)).contents);
  });

  test('may have a mask that is a JPEG itself', async () => {
    const slope = new Uint8Array(PIXELS).map((_, at) => at % WIDTH);
    /** Seen through a JPEG with so many rows in it. */
    const seenThrough = (rows: number) => (doc: PDFDocument) => picture(doc, flat(samples), {
      Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode',
      SMask: picture(doc, encodeJpeg(slope, WIDTH, rows, 1, 1), { Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceGray', Decode: [1, 0], Filter: 'DCTDecode' }),
    });
    const { given } = await press(seenThrough(HEIGHT));
    expect(given.mask).toMatchObject({ width: WIDTH, height: HEIGHT });
    expect(given.mask!.bytes.reduce((most, value, at) => Math.max(most, Math.abs(255 - value - slope[at]!)), 0)).toBeLessThanOrEqual(2);

    // If there is something else in the JPEG than the file says, nobody knows what shows.
    const source = await make((doc) => void page(doc, A4, 'q 595 0 0 355 0 0 cm /Im0 Do Q', { Im0: seenThrough(HEIGHT - 1)(doc) }));
    expect(await run(source, 1, codec().recode)).toMatchObject({ recoded: 0, failed: 0, broken: 1 });
  });

  // A reader takes the other colour out again by the mask, pixel by pixel, and that has to come out as before.
  const mixed = (doc: PDFDocument, mask = solid) => picture(doc, flat(samples), {
    Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode',
    SMask: picture(doc, flat(mask), { Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceGray', Filter: 'FlateDecode', Matte: [0, 1, 0.2] }),
  });

  test('and has been mixed with a colour already, keeps every pixel, the colour in it and what the mask says of that', async () => {
    const { given, after, before } = await press(mixed);
    expect(given.bytes).toEqual(samples);
    expect(given.mask).toBeUndefined();
    expect([numberOf(after, 'Width'), numberOf(after, 'Height')]).toEqual([WIDTH, HEIGHT]);
    const mask = (stream: PDFRawStream) => stream.dict.lookup(n('SMask')) as PDFRawStream;
    expect([entry(mask(after), 'Matte'), mask(after).contents]).toEqual(['[ 0 1 0.2 ]', mask(before).contents]);
  });

  test('and has only a part of its mask, counts as damaged, for readers do not agree on what shows of it', async () => {
    const source = await make((doc) => void page(doc, A4, 'q 595 0 0 355 0 0 cm /Im0 Do Q', { Im0: mixed(doc, solid.subarray(0, PIXELS / 2)) }));
    expect(await run(source, 1, codec().recode)).toMatchObject({ recoded: 0, failed: 0, broken: 1 });
  });

  test('and that a browser has no room for at its full size, stays as it is', async () => {
    const source = await make((doc) => void page(doc, A4, 'q 595 0 0 355 0 0 cm /Im0 Do Q', { Im0: mixed(doc) }));
    const result = await run(source, 1, async (_, { width, height }) => fakeJpeg(width - 1, height - 1, 3, 5000));
    expect(result).toMatchObject({ recoded: 0, failed: 1 });
  });
});
