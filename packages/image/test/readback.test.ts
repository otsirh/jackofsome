import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ReadBackError, readsBack } from '../src/readback.ts';
import { canEncode, encode, isBlank, isSeeThrough, readPixels, toPngUrl } from '../src/scale.ts';
import { dice } from './files.ts';
import { pageIn, type Answer } from './page.ts';

afterEach(() => void vi.unstubAllGlobals());

const faithful: Answer = (drawn) => drawn;
const isSolid = (at: number) => at % 4 === 3;

describe('a browser is believed when what comes back is what was drawn', () => {
  const roll = dice();
  test.each<[string, Answer]>([
    ['to the last bit', faithful],
    ['but for the last bit, as in Brave', (drawn, at) => (isSolid(at) ? drawn : drawn ^ roll(2))],
    ['but for the last two, as in Firefox', (drawn, at) => (isSolid(at) ? drawn : drawn ^ roll(4))],
    ['but for three steps either way, as in Safari', (drawn) => drawn + roll(7) - 3],
  ])('%s', (_, answer) => {
    pageIn(answer);
    for (let time = 0; time < 50; time++) expect(readsBack()).toBe(true);
  });
});

describe('and not when it is something else', () => {
  const roll = dice();
  test.each<[string, Answer]>([
    ['noise, as in Firefox and Tor Browser that resist fingerprinting', () => roll(256)],
    ['white', () => 255],
    ['nothing', () => 0],
    ['a shade of it', (drawn) => drawn + 4],
    ['one wrong value among the right ones', (drawn, at) => (at === 30 ? drawn - 10 : drawn)],
    ['an error', () => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    }],
  ])('%s', (_, answer) => {
    pageIn(answer);
    for (let time = 0; time < 50; time++) expect(readsBack()).toBe(false);
  });
});

test('nothing is read from a canvas in a browser that is not believed', async () => {
  const { canvas, context, asked } = pageIn(() => 255);
  await expect(encode(canvas, 'image/png')).rejects.toThrow(ReadBackError);
  expect(() => readPixels(context)).toThrow(ReadBackError);
  expect(() => isSeeThrough(context)).toThrow(ReadBackError);
  expect(() => isBlank(context)).toThrow(ReadBackError);
  expect(() => toPngUrl(canvas)).toThrow(ReadBackError);
  // Only the check itself, once for each.
  expect(asked).toEqual(Array(5).fill('getImageData'));
  // It does write the format, though, and a tool may offer it.
  expect(await canEncode('image/webp')).toBe(true);
});

test('once the person allows it, the next try goes through', async () => {
  let allowed = false;
  const { canvas, context } = pageIn((drawn) => (allowed ? drawn : 255));
  await expect(encode(canvas, 'image/jpeg')).rejects.toThrow(ReadBackError);
  allowed = true;
  expect((await encode(canvas, 'image/jpeg'))!.type).toBe('image/jpeg');
  expect(readPixels(context).data).toHaveLength(8);
  expect(toPngUrl(canvas)).toMatch(/^data:image\/png/);
});

/** Read any other way, a canvas gives a wrong picture in some browsers and says nothing. No one would see it in our own. */
test('no tool reads a canvas past the check', () => {
  const root = resolve(import.meta.dirname, '../../..');
  // What the browser tests are written with is not a part of the site.
  const reading = globSync('{apps,packages,tools}/*/src/**/*.{ts,tsx}', { cwd: root, exclude: ['packages/e2e/**'] })
    .filter((file) => /\.(getImageData|toBlob|toDataURL|convertToBlob)\(/.test(readFileSync(resolve(root, file), 'utf8')));
  // The first of them is there for `encode()` alone, which makes the check before it.
  expect(reading.sort()).toEqual(['encodeInWorker', 'readback', 'scale'].map((name) => `packages/image/src/${name}.ts`));
});
