import { PDFDocument } from '@cantoo/pdf-lib';
import { expect, test, vi } from 'vitest';
import { openPdf } from '../src/engine/open.ts';

/** So many questions, each with two buttons to choose from. Of a real file with all these pdf.js itself would need too long. */
const QUESTIONS = 100_000;

/** What pdf.js says of them: in each group the second one is on. */
const buttons = Array.from({ length: QUESTIONS * 2 }, (_, index) => ({
  id: `${index}R`, subtype: 'Widget', fieldType: 'Btn', fieldName: `Question ${index >> 1}`, fieldFlags: 0, radioButton: true, buttonValue: `B${index % 2}`, fieldValue: 'B1', rect: [20, 20, 28, 28],
}));
const page = {
  getViewport: () => ({ width: 595, height: 842, convertToViewportPoint: (x: number, y: number) => [x, 842 - y] }),
  getAnnotations: async () => buttons,
};
const doc = {
  numPages: 1,
  getPage: async () => page,
  getCalculationOrderIds: async () => null,
  getOptionalContentConfig: async () => ({ isVisible: () => true }),
};
vi.mock('@jackofsome/pdf', async (original) => ({
  ...(await original<object>()),
  openFile: async () => ({ doc, close: () => {} }),
  checkSaving: () => PDFDocument.create(),
  coverOf: async () => null,
}));

test('a form with a great many radio buttons opens, and it is known which of them are on', async () => {
  // To look for the others of its group among all buttons, once for each of them, would take minutes.
  const { widgets, values } = await openPdf(new File([], 'form.pdf'));
  expect(widgets).toHaveLength(QUESTIONS * 2);
  expect(Object.keys(values)).toHaveLength(QUESTIONS);
  for (let question = 0; question < QUESTIONS; question++) if (values[`Question ${question}`] !== `${question * 2 + 1}R`) expect.fail(`Question ${question}`);
});
