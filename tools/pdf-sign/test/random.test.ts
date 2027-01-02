import { Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { expect } from 'vitest';
import { promise } from '../../../packages/kit/test/promise.ts';
import { changedDots, changes, FEW, letErrorsGo, openIt, rich, show, turnedDown } from '../../../packages/pdf/test/rich.ts';
import { exportPdf, LeftOutError } from '../src/engine/export.ts';
import { readPage } from '../src/engine/read.ts';
import type { FieldValue, Widget } from '../src/engine/types.ts';
import { loadFont } from './font-files.ts';

letErrorsGo();

const SIZE = 10;

promise('a text stands where it was put, above all that is there or with a warning, and nothing else has changed', {
  rounds: 200,
  make: (next) => ({ wrong: changes(next), page: next(3), x: next(140), y: next(180) }),
  keep: async ({ wrong, page, x, y }) => {
    // Not mended yet: pdf.js does not show a highlight that does not say where its lines are (`QuadPoints`). But if a text is put on
    // it, its drawing becomes a part of the page, and then it is there.
    if (wrong.some(({ piece, at }) => piece === 27 && at >= 9 && at <= 17)) return;
    const bytes = rich(wrong);
    const before = await show(bytes);
    // The tool opens no file in which it cannot show a page.
    if (!before?.pages[page] || !before.pages.every(Boolean)) return;
    // A page can say that it is smaller than the text.
    if (x + 50 > before.pages[page].width || y + 15 > before.pages[page].height) return;
    const task = openIt(bytes);
    let isWarned = false;
    const made = await (async () => {
      try {
        const shown = await task.promise;
        const widgets: Widget[] = [];
        const values: Record<string, FieldValue> = {};
        const pages = [];
        for (const index of before.pages.keys()) pages.push(await readPage(await shown.getPage(index + 1), index, widgets, values));
        const items = [{ id: 'text', kind: 'text' as const, page, x, y, size: SIZE, text: 'ZIGZAG' }];
        return await exportPdf({ bytes, password: null, pages, widgets, changes: {}, items, loadFont, lang: 'en' });
      } finally {
        await task.destroy();
      }
    })().catch((error: unknown) => {
      if (!(error instanceof LeftOutError)) return turnedDown(wrong)(error);
      isWarned = true;
      return error.bytes;
    });
    if (!made) return;
    const after = (await show(made))!;
    expect(after.pages.length).toBe(before.pages.length);
    const around = { x: x - 2, y: y - 4, width: 50, height: SIZE + 8 };
    for (const [index, now] of after.pages.entries()) {
      const old = before.pages[index]!;
      expect([now!.width, now!.height]).toEqual([old.width, old.height]);
      // pdf.js sees a space between two texts on one line.
      const [words, oldWords] = [now!, old].map(({ text }) => text.split('|').filter((word) => word.trim() && word !== 'ZIGZAG'));
      expect(words).toEqual(oldWords);
      expect(changedDots(old, now!, index === page ? around : undefined)).toBeLessThanOrEqual(FEW);
    }
    const again = openIt(made);
    try {
      const signed = await (await again.promise).getPage(page + 1);
      const written = (await signed.getTextContent()).items.flatMap((item) => ('str' in item && item.str === 'ZIGZAG' ? [Util.transform(signed.getViewport({ scale: 1 }).transform, item.transform)] : []));
      expect(written).toHaveLength(1);
      const [a, b, , , left, foot] = written[0] as number[];
      expect([a, b].map((value) => Math.round(value! * 10) / 10)).toEqual([SIZE, 0]);
      expect([Math.abs(left! - x) < 3, foot! > y && foot! < y + SIZE + 4]).toEqual([true, true]);
    } finally {
      await again.destroy();
    }
    // Readers draw a field after all that the page has, and its mark can hide what was put there. The tool says so. In the upper part
    // of the first page there is no field.
    if (isWarned) return expect(wrong.length > 0 || page > 0 || y > 90).toBe(true);
    // Black on whatever was there, and not under it.
    const { width, dots } = after.pages[page]!;
    let dark = 0;
    for (let row = y; row < y + 15; row++) for (let at = (row * width + x) * 4; at < (row * width + x + 45) * 4; at += 4) if (dots[at]! + dots[at + 1]! + dots[at + 2]! < 200) dark++;
    expect(dark).toBeGreaterThan(20);
  },
});
