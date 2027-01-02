import { expect } from 'vitest';
import { unpackPdf } from '../../../packages/e2e/src/readPdf.ts';
import { jpeg } from '../../../packages/image/test/files.ts';
import { promise } from '../../../packages/kit/test/promise.ts';
import { changedDots, changes, FEW, letErrorsGo, LINE, LINES, openIt, OWN, rich, show, turnedDown } from '../../../packages/pdf/test/rich.ts';
import { alsoPictures, loadOriginal, redact, type Picture } from '../src/engine/redact.ts';

letErrorsGo();

const PHOTO = jpeg({ width: 20, height: 20 });

promise('nothing of a page with a box is in the finished file, nor what is under the box and out of sight on another page, and the rest looks as before', {
  rounds: 200,
  make: (next) => {
    const hasLines = next(2) === 1;
    // The last page lies on its side, and its line is somewhere else.
    const page = next(hasLines ? 2 : 3);
    return { wrong: changes(next), hasLines, page, box: hasLines && next(2) === 1 ? LINE : { x: next(150), y: next(150), width: 1 + next(150), height: 1 + next(60) } };
  },
  keep: async ({ wrong, hasLines, page, box }) => {
    const bytes = rich(wrong, hasLines);
    const before = await show(bytes);
    // The tool opens no file in which it cannot show a page.
    if (!before?.pages[page] || !before.pages.every(Boolean)) return;
    const task = openIt(bytes);
    try {
      const shown = await task.promise;
      const original = await loadOriginal({ bytes, password: null, pages: before.refs }).catch(turnedDown(wrong));
      if (!original) return;
      const others = await alsoPictures(original, shown, new Map([[page, [box]]]));
      const pictures = new Map<number, Picture>([page, ...others].map((index) => {
        const { width, height } = before.pages[index]!;
        return [index, { width, height, parts: [{ bytes: PHOTO, x: 0, y: 0, width, height }] }];
      }));
      const made = await redact(original, pictures).catch(turnedDown(wrong));
      if (!made) return;
      const after = (await show(made))!;
      expect(after.pages.length).toBe(before.pages.length);
      for (const [index, now] of after.pages.entries()) {
        const old = before.pages[index]!;
        expect([now!.width, now!.height]).toEqual([old.width, old.height]);
        if (pictures.has(index)) expect(now!.text).toBe('');
        else expect([now!.text, changedDots(old, now!) <= FEW]).toEqual([old.text, true]);
      }
      const inside = unpackPdf({ bytes: made });
      const isElsewhere = (word: string) => before.pages.some((other, index) => !pictures.has(index) && other!.text.includes(word));
      // A wrong reference can make something of one page a part of another one. What is written there is seen there.
      const gone = wrong.some(({ is }) => is.endsWith(' R')) ? OWN[page]!.slice(0, 1).filter((word) => !isElsewhere(word)) : [...pictures.keys()].flatMap((index) => OWN[index]!);
      // The other pages have that line in them, too, and nobody sees it there.
      if (hasLines && box === LINE && wrong.length === 0) gone.push(LINES[page]!);
      expect(gone.filter((word) => inside.includes(word))).toEqual([]);
      // Nobody can see in the tool what the bookmarks say, so they stay behind.
      if (wrong.length === 0) expect(inside).not.toMatch(/TITLETWO|\/Outlines/);
    } finally {
      await task.destroy();
    }
  },
});
