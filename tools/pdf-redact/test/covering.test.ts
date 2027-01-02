import { PDFDocument, PDFName, StandardFonts } from '@cantoo/pdf-lib';
import { advance, type HistoryStep } from '@jackofsome/kit';
import { draw } from '@jackofsome/pdf';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test } from 'vitest';
import type { Box } from '../src/boxes.ts';
import { coverLeftovers } from '../src/save.ts';

const LEFT = 20;
/** A file with one line on each page, in Courier at 10 points, where every letter is 6 wide. */
async function open(...lines: string[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Courier);
  for (const line of lines) doc.addPage([300, 400]).drawText(line, { x: LEFT, y: 360, size: 10, font });
  return getDocument({ data: await doc.save(), verbosity: 0 }).promise;
}
/** The box that a person puts over some words of such a line. */
const byHand = (page: number, line: string, words: string): Box =>
  ({ id: 'by hand', page, x: LEFT + line.indexOf(words) * 6, y: 30, width: words.length * 6, height: 13 });

test('the boxes over the other places are one step to undo, and what redo leads to gets those that it lacks', async () => {
  const NAME = 'Maria Petrova';
  const put = (page: number): HistoryStep<Box[]> => ({ kind: 'set', change: (boxes) => [...boxes, byHand(page, NAME, NAME)] });
  const undo = { kind: 'undo' } as const;
  // A file is made with the name covered on the first page only. On the second one it was too, but that is undone.
  const made = [put(0), put(1), undo].reduce(advance<Box[]>, { past: [], present: [], future: [] });
  const doc = await open(NAME, NAME, NAME);
  const { all, missingFrom } = await coverLeftovers({ doc }, [{ text: NAME, pages: [1, 2] }], made.present, () => {});

  // While the pages are read, the first box is undone as well.
  const cover: HistoryStep<Box[]> = { kind: 'insert', change: (boxes) => [...boxes, ...missingFrom(boxes)] };
  const now = [undo, cover].reduce(advance<Box[]>, made);
  const found = new Set(all.map(({ id }) => id));
  const pages = (boxes: Box[]) => boxes.map(({ id, page }) => `${page} ${found.has(id) ? 'found' : id}`).sort();
  expect(pages(now.present)).toEqual(['0 found', '1 found', '2 found']);
  expect(now.future.map(pages)).toEqual([['0 by hand', '1 found', '2 found'], ['0 by hand', '1 by hand', '2 found']]);
  // A box is the same one wherever it is, and one undo takes them all away.
  expect(now.future[1]!.at(-1)).toEqual(now.present.find(({ page }) => page === 2));
  expect(advance(now, undo).present).toEqual([]);
});

test('what was left to be seen beside a box stays so, and what was under one is not to be seen again', async () => {
  const [NUMBER, LINE] = ['8501011234', 'EGN 8501011234 of Maria'];
  // On the first page only the end of the number is covered.
  const made = [byHand(0, LINE, '1234'), byHand(1, LINE, NUMBER)];
  const { missingFrom } = await coverLeftovers({ doc: await open(LINE, LINE, LINE) }, [{ text: NUMBER, pages: [2] }], made, () => {});
  const pages = (boxes: Box[]) => missingFrom(boxes).map(({ page }) => page).sort();
  expect(pages(made)).toEqual([2]);
  expect(pages(made.slice(0, 1))).toEqual([1, 2]);
  // Moved aside, a box hides nothing any more. One that covers it from another place is as good.
  expect(pages([made[0]!, { ...made[1]!, y: 200 }])).toEqual([1, 2]);
  expect(pages([made[0]!, { ...made[1]!, x: 0, y: 0, width: 300, height: 400 }, byHand(2, LINE, LINE)])).toEqual([]);
});

test('while the other places are looked for, a page can be drawn, and neither misses anything', async () => {
  const doc = await PDFDocument.create();
  const { ref } = await doc.embedFont(StandardFonts.Courier);
  const { context } = doc;
  // A typed text, red all over. Only its look says what it is, and that is not packed.
  const look = context.stream('1 0 0 rg 0 0 100 100 re f 0 g BT /F1 10 Tf 5 5 Td (Maria Petrova) Tj ET', {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], Resources: { Font: { F1: ref } },
  });
  const typed = context.obj({ Type: 'Annot', Subtype: 'FreeText', F: 4, Rect: [0, 0, 100, 100], AP: { N: context.register(look) } });
  doc.addPage([100, 100]).node.set(PDFName.of('Annots'), context.obj([typed]));
  const file = await doc.save();

  const missed: string[] = [];
  for (let step = 0; step < 100; step++) {
    const doc = await getDocument({ data: file.slice(), verbosity: 0 }).promise;
    const page = await doc.getPage(1);
    const { canvas } = (doc.canvasFactory as { create: (width: number, height: number) => { canvas: HTMLCanvasElement } }).create(100, 100);
    const { drawn } = draw(page, { canvas, viewport: page.getViewport({ scale: 1 }) });
    for (let i = 0; i < step; i++) await Promise.resolve();
    const { all } = await coverLeftovers({ doc }, [{ text: 'Maria Petrova', pages: [0] }], [], () => {});
    await drawn;
    if (all.length !== 1) missed.push(`${step}: the text`);
    if (canvas.getContext('2d')!.getImageData(50, 50, 1, 1).data[1] !== 0) missed.push(`${step}: the drawing`);
  }
  expect(missed).toEqual([]);
});
