import { expect, test, vi } from 'vitest';
import { rawPages, rawPdf } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { compress, load } from '../src/engine/compress.ts';

test('a long file is read and written in small steps, and after each the page gets its turn', async () => {
  const parts = Array.from({ length: 5000 }, (_, index) => 6 + index);
  const { bytes } = rawPdf('long.pdf', {
    ...rawPages(['First']), 1: `<< /Type /Catalog /Pages 2 0 R /Parts [${parts.map((part) => `${part} 0 R`).join(' ')}] >>`,
    ...Object.fromEntries(parts.map((part) => [part, `<< /Part ${part} >>`])),
  });
  // Only in the build pdf-lib pauses in another way.
  const pauses = vi.spyOn(globalThis, 'setTimeout');
  const doc = await load(bytes);
  // One after every hundred objects.
  expect(pauses.mock.calls.length).toBeGreaterThanOrEqual(50);
  pauses.mockClear();
  const made = await compress(doc, bytes.length, { limit: bytes.length, recode: async () => null });
  // And one after every fifty: when they are packed, and when they are written.
  expect(pauses.mock.calls.length).toBeGreaterThanOrEqual(200);
  pauses.mockRestore();
  expect((await load(made.bytes!)).context.enumerateIndirectObjects().length).toBeGreaterThan(5000);
});
