import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test } from 'vitest';
import { findBlanks, snapToBlank } from '../src/engine/blanks.ts';

async function blanksOf(...lines: [text: string, x: number, y: number][]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  for (const [text, x, y] of lines) page.drawText(text, { x, y, size: 10, font });
  const loaded = await getDocument({ data: await doc.save(), verbosity: 0 }).promise;
  const blanks = await findBlanks(await loaded.getPage(1), (text) => font.widthOfTextAtSize(text, 10));
  return { blanks, width: (text: string) => font.widthOfTextAtSize(text, 10) };
}

test('a dotted line is found after its label, with the baseline above the dots', async () => {
  const { blanks, width } = await blanksOf(['Name ....................', 50, 700]);
  expect(blanks).toHaveLength(1);
  expect(blanks[0]!.x).toBeCloseTo(50 + width('Name '), 1);
  expect(blanks[0]!.width).toBeCloseTo(width('....................'), 1);
  expect(blanks[0]!.baseline).toBeCloseTo(100 - 1.5, 1);
});

test('several gaps in one line stay separate, and full stops are not gaps', async () => {
  const { blanks } = await blanksOf(['No. ....... / ....20.... y.', 50, 700], ['A sentence. Art. 54, p. 6.', 50, 600]);
  expect(blanks).toHaveLength(3);
});

test('text on an underscored line sits on the baseline', async () => {
  const { blanks } = await blanksOf(['Name ______', 50, 700]);
  expect(blanks[0]!.baseline).toBeCloseTo(100, 1);
});

test('a click snaps to the nearest line and only near a line', () => {
  const blanks = [
    { x: 100, width: 300, baseline: 200, size: 10 },
    { x: 100, width: 300, baseline: 212, size: 10 },
  ];
  expect(snapToBlank(blanks, 110, 199)).toMatchObject({ x: 102, baseline: 200 });
  expect(snapToBlank(blanks, 300, 209)).toMatchObject({ x: 300, baseline: 212 });
  expect(snapToBlank(blanks, 300, 300)).toBeNull();
  expect(snapToBlank(blanks, 50, 200)).toBeNull();
});
