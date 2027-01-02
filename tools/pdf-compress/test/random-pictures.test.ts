import '../../../packages/pdf/test/ownWorker.ts';
import { PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { beforeAll, expect, vi } from 'vitest';
import { dice } from '../../../packages/image/test/files.ts';
import { drawForReal } from '../../../packages/image/test/realPage.ts';
import { any, promise } from '../../../packages/kit/test/promise.ts';
import { letErrorsGo, turnedDown } from '../../../packages/pdf/test/rich.ts';
import { recode } from '../src/codec.ts';
import { compress, load } from '../src/engine/compress.ts';
import { shrink } from '../src/engine/shrink.ts';
import { farthest, fileOf, look, makeUp, type MadeUp } from './madeUp.ts';

letErrorsGo();
beforeAll(() => {
  drawForReal();
  return () => void vi.unstubAllGlobals();
});

/**
 * What the harshest level may cost in any colour of a spot. Most of it is the grain, which a JPEG does not keep, and what shows through a mask that is
 * finer than the new picture: one that has something wrong in it may be nothing but grain. And a JPEG has one colour for two pixels beside each
 * other, which is all that a picture of two columns or rows has. One that is mixed up in any way is off by a hundred and more.
 */
const lostIn = ({ pictures, odd }: MadeUp) => (odd?.ofMask || pictures.some(({ width, height }) => Math.min(width, height) < 8) ? 60 : 30);

const press = async (bytes: Uint8Array, limit: number, { odd }: MadeUp) => {
  const doc = await load(bytes).catch(turnedDown(odd ? [{} as never] : []));
  return doc && compress(doc, bytes.length, { limit, recode });
};

promise('pictures of every kind look as before once they are smaller, and what is said of them is so', {
  rounds: 240,
  make: makeUp,
  keep: async (input) => {
    const { bytes, pictured } = await fileOf(input);
    const before = await look(bytes);
    if (!before) return;
    const limit = Math.max(1, Math.round(bytes.length * input.share));
    const outcome = await press(bytes, limit, input);
    if (!outcome) return;
    const { bytes: made, recoded, failed, broken } = outcome;
    // Only where something is wrong with the file, something may go wrong with it.
    if (!input.odd) expect([failed, broken]).toEqual([0, 0]);
    if (made) {
      expect(made.length).toBeLessThan(bytes.length);
      const after = (await look(made))!;
      expect(after.length).toBe(before.length);
      // If a picture is not packed, pdf.js turns its samples round in the file itself, and back again on the next page. Only the first page is what it was.
      const isLoose = input.odd?.key === 'Filter' && input.pictures.some(({ decode, mask }) => decode !== 'none' || (mask && mask.decode !== 'none'));
      for (const [index, page] of after.slice(0, isLoose ? 1 : undefined).entries()) {
        const { off, ...where } = farthest(before[index]!, page);
        expect(off, `page ${index + 1}, ${JSON.stringify(where)}`).toBeLessThan(lostIn(input));
      }
      // As many pictures are new as it says. With a wrong length, a line end may have come to one that was there before.
      const isKnown = (image: Uint8Array) => pictured.some((known) => Buffer.compare(known, image.subarray(0, known.length)) === 0);
      const images = (await PDFDocument.load(made)).context.enumerateIndirectObjects().map(([, object]) => object).filter((object) => object instanceof PDFRawStream);
      expect(images.filter(({ dict, contents }) => String(dict.lookup(PDFName.of('Filter'))) === '/DCTDecode' && !isKnown(contents))).toHaveLength(recoded);
    }
    // Only if nothing gets it small enough, it may say so.
    if ((made ?? bytes).length > limit) {
      const least = await press(bytes, 1, input);
      expect((least!.bytes ?? bytes).length).toBeGreaterThan(limit);
    }
  },
});

promise('what is hidden behind a mask has no part in what is made of a picture, at any size', {
  rounds: 200,
  make: (next) => ({
    components: any(next, [3, 1, 4] as const), width: 1 + next(40), height: 1 + next(40), to: [1 + next(40), 1 + next(40)] as const,
    // The mask may have a size of its own. Only what it hides as a whole is hidden for certain then.
    mask: next(2) === 0 ? null : ([1 + next(40), 1 + next(40)] as const), steps: 2 + next(4), seed: next(1000),
  }),
  keep: ({ components, width, height, to, mask, steps, seed }) => {
    const roll = dice(seed + 1);
    const [wide, high] = mask ?? [width, height];
    const solid = Uint8Array.from({ length: wide * high }, () => Math.round((255 * roll(steps)) / (steps - 1)));
    const shown = shrink({ width: wide, height: high, components: 1, form: 'samples', bytes: solid }, { width, height });
    const colors = Uint8Array.from({ length: width * height * components }, () => roll(256));
    const size = { width: Math.min(width, to[0]), height: Math.min(height, to[1]) };
    const made = [0, 255].map((hidden) => shrink({
      width, height, components, form: 'samples', bytes: colors.map((value, at) => (shown[Math.floor(at / components)] ? value : hidden)), mask: { width: wide, height: high, bytes: solid },
    }, size));
    expect(made[0]).toEqual(made[1]);
    // And no colour comes out that was not there, as far as anything is seen.
    if (shown.every(Boolean)) for (let part = 0; part < components; part++) {
      const [all, now] = [colors, made[0]!].map((bytes) => bytes.filter((_, at) => at % components === part)) as [Uint8Array, Uint8Array];
      expect(Math.min(...now)).toBeGreaterThanOrEqual(Math.min(...all) - 1);
      expect(Math.max(...now)).toBeLessThanOrEqual(Math.max(...all) + 1);
    }
  },
});
