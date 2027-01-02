import '../../../packages/pdf/test/ownWorker.ts';
import { expect } from 'vitest';
import { promise } from '../../../packages/kit/test/promise.ts';
import { changedDots, changes, FEW, letErrorsGo, rich, show, turnedDown } from '../../../packages/pdf/test/rich.ts';
import { compress, load } from '../src/engine/compress.ts';

letErrorsGo();

promise('a packed file is smaller and looks as before, page by page', {
  rounds: 200,
  make: (next) => ({ wrong: changes(next) }),
  keep: async ({ wrong }) => {
    const bytes = rich(wrong);
    const before = await show(bytes);
    // Where pages cannot be found any more, pdf.js shows an empty one. All of ours say something.
    const pages = before?.pages.filter((page) => page?.text) ?? [];
    if (pages.length === 0) return;
    const doc = await load(bytes).catch(turnedDown(wrong));
    if (!doc) return;
    const { bytes: made } = await compress(doc, bytes.length, { limit: bytes.length, recode: async () => null });
    // There was nothing to gain, and the file stays as it is.
    if (!made) return;
    expect(made.length).toBeLessThan(bytes.length);
    // There is nothing left to gain in this one. It may come back smaller all the same, but never larger.
    const again = await compress(await load(made), made.length, { limit: made.length, recode: async () => null });
    expect(again.bytes?.length ?? 0).toBeLessThan(made.length);
    const after = (await show(made))!.pages.filter((page) => page?.text);
    expect(after.length).toBe(pages.length);
    for (const [index, now] of after.entries()) {
      const old = pages[index]!;
      expect([now!.text, now!.width, now!.height, changedDots(old, now!) <= FEW]).toEqual([old.text, old.width, old.height, true]);
    }
  },
});
