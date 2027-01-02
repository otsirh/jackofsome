import { PDFDocument } from '@cantoo/pdf-lib';
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test } from 'vitest';
import { readPdf, unpackPdf } from '../../../packages/e2e/src/readPdf.ts';
import { jpeg } from '../../../packages/e2e/src/samples/pictures.ts';
import { rawPages, rawPdf } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { redact } from '../src/engine/redact.ts';

const picture = { width: 595, height: 842, parts: [{ x: 0, y: 0, width: 595, height: 842, bytes: jpeg('page.jpg', 20, 10).bytes }] };

test.each([[1], [2]])('the new file says in which language it is, and nothing else that stands there: with %i of two pages as a picture', async (covered) => {
  const { bytes } = rawPdf('contract.pdf', { ...rawPages(['Tenant', 'Rent']), 1: '<< /Type /Catalog /Pages 2 0 R /Lang (bg-BG-x-SECRET) >>' });
  const saved = await redact(await PDFDocument.load(bytes), new Map(Array.from({ length: covered }, (_, index) => [index, picture])));
  expect((await readPdf({ bytes: saved })).info.Language).toBe('bg-BG');
  expect(unpackPdf({ bytes: saved })).not.toContain('SECRET');
});
