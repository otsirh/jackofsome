import { PDFDocument } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test } from 'vitest';
import { exportPdf } from '../src/engine/export.ts';
import { readPage } from '../src/engine/read.ts';
import type { Widget } from '../src/engine/types.ts';
import { loadFont } from './font-files.ts';

/** As in a text that was made for fun. With more than 120,000 on one letter, the libraries themselves fail. */
const MANY = 100_000;
const open = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), verbosity: 0 }).promise;

// With a look back at all the others for each letter or sign, every one of these would take minutes.
test.each([
  ['a letter with a great many accents', `a${'\u0301'.repeat(MANY)}`],
  ['an Arabic letter with a great many vowels', `ب${'\u064e'.repeat(MANY)}`],
  ['a great many accents without a letter', '\u0301'.repeat(MANY)],
  ['a great many letters without a space', 'аб'.repeat(MANY)],
])('%s can be saved, in a field and on the page', async (_, text) => {
  const doc = await PDFDocument.create();
  doc.getForm().createTextField('name').addToPage(doc.addPage([600, 800]), { x: 50, y: 500, width: 500, height: 30 });
  const bytes = await doc.save({ updateFieldAppearances: false });
  const widgets: Widget[] = [];
  const page = await readPage(await (await open(bytes)).getPage(1), 0, widgets, {});
  const item = { id: '1', page: 0, kind: 'text' as const, x: 50, y: 100, size: 20, text };
  const saved = await exportPdf({ bytes, password: null, pages: [page], widgets, changes: { name: text }, items: [item], loadFont, lang: 'en' });

  const made = await (await open(saved)).getPage(1);
  // Not by `toBe()`: where they differ, it would be looking for the place for minutes.
  expect((await made.getAnnotations())[0].fieldValue === text, 'The text is in the field').toBe(true);
  const { items } = await made.getTextContent();
  const read = items.map((item) => ('str' in item ? item.str : '')).join('').normalize('NFD');
  // Of a line that goes on past the edge, pdf.js gives only what is on the page.
  expect(read.length, 'How many characters are on the page').toBeGreaterThan(40);
  expect([...new Set(read)].sort()).toEqual([...new Set(text)].sort());
});
