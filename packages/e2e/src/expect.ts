import { expect as base } from '@playwright/test';
import type { TestFile } from './files.ts';
import { difference, Look, type Box } from './looks.ts';
import { unpackPdf } from './readPdf.ts';
import { parseColor } from './samples/pictures.ts';

interface Likeness {
  /** How far two pixels may be apart in each channel, out of 255. */
  within?: number;
  /** What part of the pixels may be further apart than that, from 0 to 1. */
  except?: number;
}

/** The looks that were last found to differ, by the names they have in the report. */
let unlike: Record<string, Look> = {};

/** Hands them over, and forgets them. A test may ask many times until two looks are alike, so only its end tells which ones to show. */
export function takeUnlike(): Record<string, Look> {
  const last = unlike;
  unlike = {};
  return last;
}

/**
 * Playwright's own `expect`, which can also compare what is seen and look inside a PDF. What is added here answers at
 * once. If it had to be waited for, a test that forgets to would pass whatever the answer.
 */
export const expect = base.extend({
  /** For one pixel: `expect(look.at(10, 10)).toBeColor('#e0261b')`. A JPEG and a browser's canvas both shift colours a little. */
  toBeColor(received: string, expected: string, within = 8) {
    const pass = difference(parseColor(received), 0, parseColor(expected), 0) <= within;
    return { pass, name: 'toBeColor', expected, actual: received, message: () => `Expected a colour ${pass ? 'other than' : 'within'} ${pass ? '' : `${within} of `}${expected}, and it is ${received}` };
  },

  /** For places and sizes: every number named in `expected` is the same here, give or take `within`. */
  toBeNear(received: object | null | undefined, expected: Record<string, number> | Box, within = 1) {
    const found = Object.fromEntries(Object.keys(expected).map((name) => [name, (received as Record<string, unknown> | null)?.[name]]));
    const pass = Object.entries(expected).every(([name, value]) => Math.abs(Number(found[name] ?? NaN) - value) <= within);
    return { pass, name: 'toBeNear', expected, actual: found, message: () => `Expected ${JSON.stringify(found)} ${pass ? 'not ' : ''}to be within ${within} of ${JSON.stringify(expected)}` };
  },

  /** For two looks, or for one that has to be of one colour all over. If a test fails because they differ, both are in its report, with the places where they do. */
  toLookLike(received: Look, wanted: Look | string, { within = 8, except = 0 }: Likeness = {}) {
    const { width, height } = received;
    const expected = typeof wanted === 'string' ? new Look(width, height, Buffer.alloc(width * height * 4, parseColor(wanted))) : wanted;
    const sizes = [received, expected].map(({ width, height }) => `${width} by ${height}`);
    if (sizes[0] !== sizes[1]) {
      if (!this.isNot) unlike = { expected, received };
      return { pass: false, name: 'toLookLike', message: () => `Expected a picture of ${sizes[1]}, and it is ${sizes[0]}` };
    }
    // White, and red where they differ.
    const places = new Look(width, height, new Uint8Array(width * height * 4).fill(255));
    let count = 0;
    let first = '';
    for (let y = 0, at = 0; y < height; y++) {
      for (let x = 0; x < width; x++, at += 4) {
        if (difference(received.pixels, at, expected.pixels, at) <= within) continue;
        if (count++ === 0) first = `${x}, ${y}`;
        places.pixels.fill(0, at + 1, at + 3);
      }
    }
    const pass = count <= except * width * height;
    if (!pass && !this.isNot) unlike = { expected, received, difference: places };
    return { pass, name: 'toLookLike', message: () => (pass ? 'Expected two pictures that differ' : `${count} pixels out of ${width * height} differ by more than ${within}, the first at ${first}`) };
  },

  /**
   * For a PDF: whether a text is anywhere in the file, also where no reader shows it. Text in a font that numbers
   * its letters in a way of its own, as Cyrillic usually is, does not come up here. Ask `readPdf` for that, and
   * before believing that something is gone, check that it was found in the original.
   */
  toHold(received: Pick<TestFile, 'bytes'>, text: string) {
    const whole = unpackPdf(received);
    const pass = spellings(text).some((spelling) => whole.includes(spelling));
    return { pass, name: 'toHold', message: () => `Expected the file ${pass ? 'not to hold' : 'to hold'} "${text}" anywhere` };
  },
});

/** The ways a text can be written in a PDF: letter by letter, in two bytes each, or as numbers. */
function spellings(text: string): string[] {
  const forms = [Buffer.from(text, 'latin1'), Buffer.from(text, 'utf8'), Buffer.from(text, 'utf16le').swap16()];
  return forms.flatMap((form) => [form.toString('latin1'), form.toString('hex'), form.toString('hex').toUpperCase()]);
}
