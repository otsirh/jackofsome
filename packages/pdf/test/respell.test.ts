import { PDFDict, PDFDocument, PDFInvalidObject, PDFName, PDFRef, PDFStream } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test } from 'vitest';
import { rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';
import { load, save } from '../src/write.ts';

/** What the description of a file says beside the title and the like, as pdf.js reads it. */
async function described(file: Uint8Array, password?: string) {
  const doc = await getDocument({ data: file.slice(), password, verbosity: 0 }).promise;
  const { info } = await doc.getMetadata();
  return Object.fromEntries((info as { Custom?: Map<string, unknown> }).Custom ?? []);
}

/** A file with this in its description. The word in it that means nothing makes pdf-lib give up on all of it. */
const describedAs = (says: string) => rawPdf('odd.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
  4: `<< /Spoiled Word /Before 3 ${says} /After 7 >>`,
}, { trailer: '/Info 4 0 R' }).bytes;

describe('a value that pdf-lib cannot read is written the way pdf.js reads it', () => {
  test.each([
    ['5', 5], ['-5', -5], ['.5', 0.5], ['5.', 5], ['+5', 5], ['--5', -5], ['90-', 90], ['1-2', 12], ['-.5-5', -0.55], ['-\n5', -5],
    ['1.2.3', 1.2], ['1e5', 1], ['0x10', 0], ['4x', 4], ['7 8', 7], ['3 0 Rx', 3],
    ['.', 0], ['-', 0], ['+', 0], ['- 5', 0],
    ['true', true], ['True', undefined], ['trueish', undefined], ['null', undefined], ['Word', undefined],
    ['(a(b)c)', 'a(b)c'], [String.raw`(a\)b)`, 'a)b'], [String.raw`(\101)`, 'A'], ['(% no comment)', '% no comment'],
    ['<4 1x4 2>', 'AB'], ['<414>', 'A@'],
    ['/Name', { name: 'Name' }], ['/A#42#4', { name: 'AB#4' }], ['/', { name: '' }],
    ['[1 2-] % a comment\n', undefined], ['[1 >> 2]', undefined], ['<< /In [ << /Side 1- >> ] >>', undefined],
    [']]', undefined], ['{ 1 }', undefined], ['3 0 R', undefined],
  ])('%s', async (spelling, value) => {
    const file = describedAs(`/Odd ${spelling}`);
    const read = await described(file);
    expect(read).toEqual({ Before: 3, Odd: value, After: 7 });
    const doc = await load(file, null);
    expect(doc.context.lookup(PDFRef.of(4))).toBeInstanceOf(PDFDict);
    expect(await described(await save(doc))).toEqual(read);
  });

  test.each([')', '7)', '[1 2', '(open', '+-5'])('%s: pdf.js cannot read it either, and it stays as it is', async (spelling) => {
    const file = describedAs(`/Odd ${spelling}`);
    expect(await described(file)).toEqual({});
    const doc = await load(file, null);
    expect(doc.context.lookup(PDFRef.of(4))).toBeInstanceOf(PDFInvalidObject);
    expect(Buffer.from(await save(doc)).toString('latin1')).toContain(`/Before 3 /Odd ${spelling} /After 7 >>`);
  });
});

describe('a stream whose end pdf-lib does not find', () => {
  /** A page that draws this, with another word of nine letters in place of "endstream" after it. */
  const drawing = (content: string, word: string) => {
    const { bytes } = rawPdf('odd.pdf', {
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>',
      4: stream(content),
    });
    return new Uint8Array(Buffer.from(Buffer.from(bytes).toString('latin1').replace('endstream', word), 'latin1'));
  };

  // The file is gone through in steps of 8192 bytes. At these lengths the word begins in one step and ends in the next.
  test.each([8183, 8190])('is read up to the misspelled word after it, %i bytes further on', async (length) => {
    const content = `0 0 9 9 re${'f'.padStart(length - 10)}`;
    const doc = await load(drawing(content, 'endsteam '), null);
    // The line break in front of the word may come with it, as in pdf.js.
    expect(doc.context.lookup(PDFRef.of(4), PDFStream).getContentsString().trimEnd()).toBe(content);
  });

  test('stays as it is if there is no such word: nobody can say that there is nothing in it', async () => {
    const result = await save(await load(drawing('0 0 9 9 re f', 'no ending'), null));
    expect(Buffer.from(result).toString('latin1')).toContain('stream\n0 0 9 9 re f\nno ending');
  });
});

test('a file with many large pictures that have such a value is put right in one go', async () => {
  // Every byte of these pictures is the one with which an object begins. To look for each of them would take minutes.
  const picture = (number: number) => stream(new Uint8Array(50_000).fill('<'.charCodeAt(0)), `/Odd Word /Number ${number}`);
  const { bytes } = rawPdf('odd.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
    ...Object.fromEntries(Array.from({ length: 400 }, (_, index) => [index + 4, picture(index)])),
  });
  const { context } = await load(bytes, null);
  for (let number = 4; number < 404; number++) expect(context.lookup(PDFRef.of(number), PDFStream).getContentsSize()).toBe(50_000);
});

test('what stands in the content of a stream is not taken for an object of the file, a PDF in a PDF for one', async () => {
  const { bytes } = rawPdf('odd.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /Names 5 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>',
    4: stream('0 0 9 9 re f'),
    5: stream('8 0 obj\nnull\nendobj\n9 0 obj\n<< /Odd Word >>\nendobj\n4 0 obj\n(Not of this file)\nendobj\n', '/Odd Word'),
  });
  const doc = await load(bytes, null);
  expect(doc.context.lookup(PDFRef.of(4), PDFStream).getContentsString()).toBe('0 0 9 9 re f');
});

test('a file is turned down if such a value is packed and locked in it', async () => {
  const doc = await PDFDocument.create();
  const odd = doc.context.register(doc.context.obj({ Odd: PDFInvalidObject.of(new Uint8Array(Buffer.from('Word'))) }));
  doc.addPage().node.set(PDFName.of('More'), odd);
  doc.encrypt({ userPassword: 'secret' });
  const file = await doc.save({ useObjectStreams: true });
  expect((await getDocument({ data: file.slice(), password: 'secret', verbosity: 0 }).promise).numPages).toBe(1);
  await expect(load(file, 'secret')).rejects.toThrow('What is packed in a locked file');
});
