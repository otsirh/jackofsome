import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test } from 'vitest';
import { unpackPdf } from '../../../packages/e2e/src/readPdf.ts';
import { rawPages, rawPdf } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { brotliPdf } from '../../../packages/pdf/test/inBrotli.ts';
import { changedDots, FEW, OWN, richObjects, show } from '../../../packages/pdf/test/rich.ts';
import { put } from './put.ts';

test('the pages of a file that is packed with Brotli go together with others, and the new file has none of it', async () => {
  const bytes = brotliPdf(richObjects());
  const before = (await show(bytes))!;
  const made = await put({ bytes, other: rawPdf('', rawPages(['Another'])).bytes }, [['bytes', 2], ['other', 0], ['bytes', 0]]);
  const after = (await show(made))!;
  expect(after.pages.map((page) => page!.text)).toEqual([before.pages[2]!.text, 'Another', before.pages[0]!.text]);
  for (const [was, is] of [[2, 0], [0, 2]] as const) expect(changedDots(before.pages[was]!, after.pages[is]!)).toBeLessThanOrEqual(FEW);
  const inside = unpackPdf({ bytes: made });
  expect(inside).not.toMatch(/Brotli/);
  // And nothing of the page that was left out.
  expect(OWN[1]!.filter((word) => inside.includes(word))).toEqual([]);
});
