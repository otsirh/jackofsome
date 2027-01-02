import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test, vi } from 'vitest';
import { unpackPdf } from '../../../packages/e2e/src/readPdf.ts';
import { brotliPdf } from '../../../packages/pdf/test/inBrotli.ts';
import { changedDots, FEW, richObjects, show } from '../../../packages/pdf/test/rich.ts';
import { exportPdf } from '../src/engine/export.ts';
import { openPdf } from '../src/engine/open.ts';
import { loadFont } from './font-files.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

test('a form that is packed with Brotli is filled in and signed as any other, and the new file has none of it', async () => {
  const bytes = brotliPdf(richObjects());
  const before = (await show(bytes))!;
  const { close, ...opened } = await openPdf(new File([bytes as Uint8Array<ArrayBuffer>], 'form.pdf'));
  close();
  const items = [{ id: 'text', kind: 'text' as const, page: 2, x: 10, y: 150, size: 10, text: 'ZIGZAG' }];
  const made = await exportPdf({ ...opened, changes: { name: 'Ana' }, items, loadFont, lang: 'en' });
  expect(unpackPdf({ bytes: made })).not.toMatch(/Brotli/);
  const after = (await show(made))!;
  expect(after.pages.map((page) => page!.text.split('|').filter((word) => word === 'ZIGZAG'))).toEqual([[], [], ['ZIGZAG']]);
  const [first, second, third] = after.pages.map((page, index) => (except?: Parameters<typeof changedDots>[2]) => changedDots(before.pages[index]!, page!, except));
  // The field is there, and the text.
  expect(first!()).toBeGreaterThan(FEW);
  expect(first!({ x: 8, y: 124, width: 84, height: 18 })).toBeLessThanOrEqual(FEW);
  expect(second!()).toBeLessThanOrEqual(FEW);
  expect(third!({ x: 8, y: 146, width: 50, height: 18 })).toBeLessThanOrEqual(FEW);
  const again = await openPdf(new File([made as Uint8Array<ArrayBuffer>], 'form.pdf'));
  again.close();
  expect(again.values).toMatchObject({ name: 'Ana' });
});
