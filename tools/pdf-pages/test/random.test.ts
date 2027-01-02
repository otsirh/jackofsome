import '../../../packages/pdf/test/ownWorker.ts';
import { expect } from 'vitest';
import { unpackPdf } from '../../../packages/e2e/src/readPdf.ts';
import { promise, several } from '../../../packages/kit/test/promise.ts';
import { changedDots, changes, FEW, letErrorsGo, OWN, rich, show, turnedDown } from '../../../packages/pdf/test/rich.ts';
import { assemble } from '../src/engine/assemble.ts';
import { StillThereError, type Turn } from '../src/engine/pages.ts';

letErrorsGo();

promise('the pages that were chosen look as before, in their order and turned, and nothing of the others is in the file', {
  rounds: 200,
  make: (next) => ({ wrong: changes(next), hasLines: next(4) === 3, chosen: several(next, 4, () => ({ index: next(3), turn: (next(4) * 90) as Turn }), 1) }),
  keep: async ({ wrong, hasLines, chosen }) => {
    const bytes = rich(wrong, hasLines);
    const before = await show(bytes);
    const pages = chosen.filter(({ index }) => before?.pages[index]).map((page, at) => ({ id: `${at}`, source: 'a', ...page }));
    if (!before || pages.length === 0) return;
    const source = { kind: 'pdf' as const, bytes, password: null, ...(before.pages.every(Boolean) && { pages: before.refs }) };
    let isAsked = false;
    const made = await assemble(new Map([['a', source]]), pages).catch((error: unknown) => {
      if (error instanceof StillThereError) {
        isAsked = true;
        return error.bytes;
      }
      return turnedDown(wrong)(error);
    });
    if (!made) return;
    const after = (await show(made, pages.map(({ turn }) => turn)))!;
    expect(after.pages.length).toBe(pages.length);
    for (const [at, { index }] of pages.entries()) {
      const [old, now] = [before.pages[index]!, after.pages[at]!];
      expect([now.text, now.width, now.height]).toEqual([old.text, old.width, old.height]);
      expect(changedDots(old, now)).toBeLessThanOrEqual(FEW);
    }
    // Each of these pages has something of the others in it, out of sight.
    if (hasLines && wrong.length === 0) expect(isAsked).toBe(new Set(pages.map(({ index }) => index)).size < 3);
    // A wrong reference can make something of one page a part of another one.
    if (isAsked || wrong.some(({ is }) => is.endsWith(' R'))) return;
    const inside = unpackPdf({ bytes: made });
    expect(OWN.flatMap((words, index) => (pages.some((page) => page.index === index) ? [] : words)).filter((word) => inside.includes(word))).toEqual([]);
  },
});
