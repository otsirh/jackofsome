import { PDFDocument } from '@cantoo/pdf-lib';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { crc32, deflateSync } from 'node:zlib';
import '../../../packages/pdf/test/ownWorker.ts';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { exportPdf } from '../src/engine/export.ts';
import type { ImageItem } from '../src/engine/types.ts';
import { forgetSignature, isRemembered, loadSignature, saveSignature, watchSignature } from '../src/signature/store.ts';

afterEach(() => void vi.unstubAllGlobals());

const KEY = 'jackofsome:pdf-sign:signature';

/** A browser with this in its storage, and with room for so many letters. */
function browser(value: string | null, room = Infinity): Map<string, string> {
  const kept = new Map(value === null ? [] : [[KEY, value]]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, text: string) => {
      if (text.length > room) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      kept.set(key, text);
    },
    removeItem: (key: string) => void kept.delete(key),
  });
  return kept;
}

/** A browser that does not let the page near its storage at all. */
function blockedBrowser(): void {
  const refuse = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  };
  vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, removeItem: refuse });
}

/** A part of a PNG: its length, its name, what is in it, and the checksum of the last two. */
function part(name: string, content: Uint8Array): Buffer {
  const checked = Buffer.concat([Buffer.from(name), content]);
  const [length, checksum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(content.length);
  checksum.writeUInt32BE(crc32(checked));
  return Buffer.concat([length, checked, checksum]);
}

/** How many values a pixel has in each kind of PNG: gray, colour, and the same two with how solid it is. */
const VALUES: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

/** A picture with stripes in it. Its checksums are right, whatever size it claims and however many rows it has. */
function png(width: number, height: number, { kind = 6, bits = 8, rows = height } = {}): Buffer {
  const heading = Buffer.alloc(13);
  heading.writeUInt32BE(width, 0);
  heading.writeUInt32BE(height, 4);
  heading.set([bits, kind], 8);
  // A row starts with a zero: what follows are the values themselves, and not how they differ from the ones before them.
  const row = Buffer.from(Array.from({ length: 1 + (width * VALUES[kind]! * bits) / 8 }, (_, at) => (at % 3 ? 255 : 0)));
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    part('IHDR', heading), part('IDAT', deflateSync(Buffer.concat(Array(rows).fill(row)))), part('IEND', Buffer.alloc(0)),
  ]);
}

const address = (bytes: Uint8Array) => `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
const PICTURE = png(12, 5);
const signature = { src: address(PICTURE), width: 12, height: 5 };
const remembered = (value: unknown) => {
  browser(typeof value === 'string' ? value : JSON.stringify(value));
  return loadSignature();
};

describe('a remembered signature', () => {
  test('comes back as it was', () => {
    browser(null);
    saveSignature(signature);
    expect(loadSignature()).toEqual(signature);
  });

  test.each<[string, object]>([
    ['nothing', {}],
    ['texts', { width: '12', height: '5' }],
    ['a negative width', { width: -12, height: 5 }],
    ['a width of 1 and a height of a million', { width: 1, height: 1_000_000 }],
    ['the sizes of another one', { width: 5, height: 12 }],
  ])('is as large as its picture, when what is written next to it is %s', (_, sizes) => {
    expect(remembered({ src: signature.src, ...sizes })).toEqual(signature);
  });

  test('is not used when it was cut short, wherever that was', () => {
    const whole = JSON.stringify(signature);
    for (let end = 0; end < whole.length; end++) expect(remembered(whole.slice(0, end)), `the first ${end} letters`).toBeNull();
    for (let end = 0; end < signature.src.length; end++) {
      expect(remembered({ ...signature, src: signature.src.slice(0, end) }), `the first ${end} letters of the picture`).toBeNull();
    }
  });

  // Browsers show many such pictures all the same, and pdf-lib writes a garbled one into the file without a word.
  test('is not used when a single bit of its picture is wrong', () => {
    for (let bit = 0; bit < PICTURE.length * 8; bit++) {
      const damaged = Buffer.from(PICTURE);
      damaged[bit >> 3]! ^= 1 << (bit & 7);
      expect(remembered({ ...signature, src: address(damaged) }), `bit ${bit & 7} of byte ${bit >> 3}`).toBeNull();
    }
  });

  test('is not used when a letter of its picture is lost, or there is one too many', () => {
    const { src } = signature;
    for (let at = src.indexOf(',') + 1; at < src.length; at++) {
      expect(remembered({ ...signature, src: src.slice(0, at) + src.slice(at + 1) }), `without letter ${at}`).toBeNull();
      // A browser passes over a line break in an address, and pdf-lib reads it as a letter.
      expect(remembered({ ...signature, src: `${src.slice(0, at)}\n${src.slice(at)}` }), `with a line break at ${at}`).toBeNull();
    }
  });

  test.each<[string, unknown]>([
    ['nothing at all', ''],
    ['null', 'null'],
    ['a list', []],
    ['a text', '"signature"'],
    ['a signature without a picture', { width: 12, height: 5 }],
    ['a picture that is a number', { ...signature, src: 5 }],
    ['the address of a canvas that gave no picture', { ...signature, src: 'data:,' }],
    ['a picture on another site', { ...signature, src: 'https://example.com/signature.png' }],
    ['a JPEG that is called a PNG', { ...signature, src: address(Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex')) }],
    ['a picture without its end', { ...signature, src: address(PICTURE.subarray(0, -12)) }],
    ['a picture of no height', { ...signature, src: address(png(12, 0)) }],
    // pdf-lib believes any size. With this one it keeps the tab busy for so long that the work in it is lost.
    ['a picture that claims to be larger than any browser draws', { ...signature, src: address(png(60_000, 60_000, { rows: 1 })) }],
  ])('is not used when it is %s', (_, value) => {
    expect(remembered(value)).toBeNull();
    expect(isRemembered()).toBe(true);
  });

  test('is not there when nothing has been remembered, or the browser does not let the page look', () => {
    browser(null);
    expect([loadSignature(), isRemembered()]).toEqual([null, false]);
    blockedBrowser();
    expect([loadSignature(), isRemembered()]).toEqual([null, false]);
  });
});

describe('whether the browser has remembered a signature', () => {
  test('is told', () => {
    browser(null);
    expect(saveSignature(signature)).toBe(true);
    expect(isRemembered()).toBe(true);
    forgetSignature();
    expect(isRemembered()).toBe(false);
  });

  test('is told when another tab has changed that', () => {
    const kept = browser(null);
    const window = new EventTarget();
    vi.stubGlobal('window', window);
    const change = (key: string | null) => window.dispatchEvent(Object.assign(new Event('storage'), { key }));
    const heard = vi.fn();
    const stop = watchSignature(heard);
    kept.set(KEY, JSON.stringify(signature));
    change(KEY);
    expect(heard).toHaveBeenLastCalledWith(signature);
    change('jackofsome:shell:lang');
    expect(heard).toHaveBeenCalledTimes(1);
    // Whoever clears all that a site has kept names none of it.
    kept.clear();
    change(null);
    expect(heard).toHaveBeenLastCalledWith(null);
    stop();
    change(KEY);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  test('is told when there is no room for it, and the one before it stays', () => {
    const before = { src: address(png(2, 2)), width: 2, height: 2 };
    const text = JSON.stringify(before);
    browser(text, text.length);
    expect(saveSignature(signature)).toBe(false);
    expect(loadSignature()).toEqual(before);
    // Not to remember one takes no room.
    forgetSignature();
    expect(isRemembered()).toBe(false);
  });

  test('is told when it does not let the page near its storage', () => {
    blockedBrowser();
    expect(saveSignature(signature)).toBe(false);
    expect(forgetSignature).not.toThrow();
  });
});

describe('in the file', () => {
  const sign = async (...items: ImageItem[]) => {
    const doc = await PDFDocument.create();
    const pages = [doc.addPage([600, 800]), doc.addPage([600, 800])].map(({ ref }) => ({
      width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] as [number, number, number, number, number, number],
      ref: { num: ref.objectNumber, gen: ref.generationNumber },
    }));
    const loadFont = async () => new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));
    return exportPdf({ bytes: await doc.save(), password: null, pages, widgets: [], changes: {}, items, loadFont, lang: 'en' });
  };
  const place = (id: string, page: number, src: string): ImageItem => ({ id, page, kind: 'image', src, x: 50, y: 50, width: 120, height: 50 });

  // Canvases give the last kind with 8 bits. The others are what some browser may give in its place.
  test.each(
    Object.keys(VALUES).flatMap((kind) => [8, 16].map((bits) => [Number(kind), bits])),
  )('a remembered signature is written whatever kind of PNG it is: %i with %i bits', async (kind, bits) => {
    const kept = remembered({ ...signature, src: address(png(12, 5, { kind, bits })) });
    expect(kept).toMatchObject({ width: 12, height: 5 });
    await expect(sign(place('1', 0, kept!.src))).resolves.toBeInstanceOf(Uint8Array);
  });

  test('when one cannot be written, it is said which one', async () => {
    const broken = place('broken', 1, 'data:image/png;base64,AAAA');
    await expect(sign(place('whole', 0, signature.src), broken)).rejects.toMatchObject({ item: broken });
  });
});
