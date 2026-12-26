import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, test } from 'vitest';
import { AnnotationMode, OPS } from '../src/pdfjs.ts';

test('the numbers of pdf.js that are written down here are the ones that it has', () => {
  expect(pdfjs.OPS).toMatchObject(OPS);
  expect(pdfjs.AnnotationMode).toMatchObject(AnnotationMode);
});
