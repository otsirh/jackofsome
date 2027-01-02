import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test } from 'vitest';
import { unpackPdf } from '../../../packages/e2e/src/readPdf.ts';
import { rawPages, rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { jpeg } from '../../../packages/image/test/files.ts';
import { brotliPdf, inBrotli } from '../../../packages/pdf/test/inBrotli.ts';
import { changedDots, FEW, letErrorsGo, OWN, richObjects, show } from '../../../packages/pdf/test/rich.ts';
import { loadOriginal, redact, UnreadablePagesError } from '../src/engine/redact.ts';

letErrorsGo();

/** The file with a picture in the place of its first page. */
async function redacted(bytes: Uint8Array) {
  const { pages, refs } = (await show(bytes))!;
  const { width, height } = pages[0]!;
  const picture = { width, height, parts: [{ bytes: jpeg({ width: 20, height: 20 }), x: 0, y: 0, width, height }] };
  return redact(await loadOriginal({ bytes, password: null, pages: refs }), new Map([[0, picture]]));
}

test('of a file that is packed with Brotli nothing of a page with a box comes along, and the new file has none of it', async () => {
  const bytes = brotliPdf(richObjects());
  const made = await redacted(bytes);
  const [before, after] = [(await show(bytes))!, (await show(made))!];
  expect(after.pages.map((page) => page!.text)).toEqual(['', before.pages[1]!.text, before.pages[2]!.text]);
  for (const index of [1, 2]) expect(changedDots(before.pages[index]!, after.pages[index]!)).toBeLessThanOrEqual(FEW);
  const inside = unpackPdf({ bytes: made });
  expect(inside).not.toMatch(/Brotli/);
  expect(OWN[0]!.filter((word) => inside.includes(word))).toEqual([]);
});

test('a page that nobody can look into is not handed over, also if it is Brotli that is damaged', async () => {
  const whole = inBrotli(stream('BT /F1 20 Tf 60 742 Td (Maria Petrova) Tj ET'));
  const file = rawPdf('', { ...rawPages(['First', 'Second'], ''), 7: { ...whole, body: whole.body.slice(0, -3) } }).bytes;
  const { refs } = (await show(rawPdf('', rawPages(['First', 'Second'])).bytes))!;
  const picture = { width: 595, height: 842, parts: [{ bytes: jpeg({ width: 20, height: 20 }), x: 0, y: 0, width: 595, height: 842 }] };
  const original = () => loadOriginal({ bytes: file, password: null, pages: refs });
  await expect(redact(await original(), new Map([[0, picture]]))).rejects.toThrow(UnreadablePagesError);
  // With a picture in its place it is.
  const made = await redact(await original(), new Map([[0, picture], [1, picture]]));
  expect(unpackPdf({ bytes: made })).not.toMatch(/Brotli/);
});
