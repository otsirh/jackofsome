import { PDFDict, PDFInvalidObject, PDFName, PDFRef, PDFStream, PDFString } from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import './ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { rawPages, rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';
import { load, save } from '../src/write.ts';

/** What the description of a file says beside the title and the like, as pdf.js reads it. */
async function described(file: Uint8Array, password?: string) {
  const doc = await getDocument({ data: file.slice(), password, verbosity: 0 }).promise;
  const { info } = await doc.getMetadata();
  return Object.fromEntries((info as { Custom?: Map<string, unknown> }).Custom ?? []);
}

/** A file with this in its description. The word in it that means nothing makes pdf-lib by itself give up on all of it. */
const describedAs = (says: string) => rawPdf('odd.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
  4: `<< /Spoiled Word /Before 3 ${says} /After 7 >>`,
}, { trailer: '/Info 4 0 R' }).bytes;

describe('a value is written the way pdf.js reads it', () => {
  test.each([
    ['5', 5], ['-5', -5], ['.5', 0.5], ['5.', 5], ['+5', 5], ['--5', -5], ['90-', 90], ['1-2', 12], ['-.5-5', -0.55], ['-\n5', -5],
    ['1.2.3', 1.2], ['1e5', 1], ['0x10', 0], ['4x', 4], ['7 8', 7], ['3 0 Rx', 3],
    ['.', 0], ['-', 0], ['+', 0], ['- 5', 0],
    ['true', true], ['True', undefined], ['trueish', undefined], ['null', undefined], ['Word', undefined],
    ['(a(b)c)', 'a(b)c'], [String.raw`(a\)b)`, 'a)b'], [String.raw`(\101)`, 'A'], ['(% no comment)', '% no comment'],
    ['<4 1x4 2>', 'AB'], ['<414>', 'A@'],
    ['/Name', { name: 'Name' }], ['/A#42#4', { name: 'AB#4' }], ['/A##42', { name: 'A##42' }], ['/A#4zB', { name: 'A#4zB' }], ['/A#z42', { name: 'A#z42' }], ['/', { name: '' }],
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

  test.each(['\r\n', '\r', '\n'])('a text that goes on in the next line after a backslash is one line to all who ask for it, with %j between them', async (end) => {
    const file = describedAs(`/Odd (in \\${end}one\\${end} line\\\\${end})`);
    const read = `in one line\\${end}`;
    expect((await described(file)).Odd).toBe(read);
    const doc = await load(file, null);
    expect(doc.context.lookup(PDFRef.of(4), PDFDict).lookup(PDFName.of('Odd'), PDFString).decodeText()).toBe(read);
    expect((await described(await save(doc))).Odd).toBe(read);
  });

  test.each([')', '7)', '[1 2', '(open', '+-5'])('%s: pdf.js cannot read it either, and it stays as it is', async (spelling) => {
    const file = describedAs(`/Odd ${spelling}`);
    expect(await described(file)).toEqual({});
    const doc = await load(file, null);
    expect(doc.context.lookup(PDFRef.of(4))).toBeInstanceOf(PDFInvalidObject);
    const result = await save(doc);
    expect(Buffer.from(result).toString('latin1')).toContain(`/Before 3 /Odd ${spelling} /After 7 >>`);
    // Also if what comes after it in the new file would end what has no end in the old one.
    expect(await described(result)).toEqual({});
  });

  test.each([
    // What means nothing is not the same as nothing: there is something, and it is of no use.
    ['[Word]', '[ true ]'], ['[1 >> 2]', '[ 1 true 2 ]'], ['[{ } null]', '[ true true null ]'],
    // After this word pdf.js expects the bytes of a picture, and does not read ahead.
    ['[ID 5]', '[ true null 5 ]'],
    ['[-0 1.50 100000000000000000000]', '[ 0 1.5 100000000000000000000.0 ]'],
  ])('%s is written as %s', async (spelling, value) => {
    const doc = await load(describedAs(`/Odd ${spelling}`), null);
    const file = Buffer.from(await save(doc, { useObjectStreams: false })).toString('latin1');
    expect(file).toContain(`/Odd ${value}`);
  });

  test('a text that nothing ends, in an object of its own, has nothing of the objects after it', async () => {
    const file = rawPdf('odd.pdf', {
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
      4: '<< /Odd 5 0 R /After 7 >>',
      5: '(open',
      6: '(left out)',
    }, { trailer: '/Info 4 0 R' }).bytes;
    // For pdf.js it goes on up to the end of the file, over whatever is there.
    expect((await described(file)).Odd).toMatch(/^open\n.*left out/s);
    expect(await described(await save(await load(file, null)))).toEqual({ Odd: 'open\n', After: 7 });
  });

  test('a file is turned down if there is a picture where a value belongs: nobody can tell what is what in it', async () => {
    const file = describedAs('/Odd BI /W 1 /H 1 /BPC 8 /CS /G ID x EI');
    expect(await described(file)).toMatchObject({ Before: 3 });
    await expect(load(file, null)).rejects.toThrow('Nobody can tell what this is');
  });
});

describe('a stream that does not end with the word for it', () => {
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

describe('how a stream is packed', () => {
  const COMMANDS = 'BT /F1 20 Tf 60 742 Td (Seen) Tj ET';
  const FLATE = deflateSync(COMMANDS);
  /** With a zero in front of its only row: nothing was taken away from what comes after that. */
  const ROW = deflateSync(`\0${COMMANDS}`);
  const HEX = `${FLATE.toString('hex')}>`;
  const IN_ROWS = `<< /Predictor 12 /Columns ${COMMANDS.length} >>`;
  /** A page that draws this, packed as it says, in object 5. */
  const packed = (content: string | Uint8Array, says: string) => rawPdf('odd.pdf', { ...rawPages(['']), 5: stream(content, says), 9: '/FlateDecode' }).bytes;
  const textIn = async (file: Uint8Array) => {
    const page = await (await getDocument({ data: file.slice(), verbosity: 0 }).promise).getPage(1);
    return (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join('');
  };
  /** What a file says of that stream, and what pdf.js reads there. */
  const read = async (file: Uint8Array) => {
    const doc = await load(file, null);
    const { dict } = doc.context.lookup(PDFRef.of(5), PDFStream);
    return { says: String(dict).replace(/\/Length \d+/, '').replace(/\s+/g, ' ').slice(3, -3).trim(), text: await textIn(file), saved: await save(doc) };
  };

  // These names are for the small pictures among the commands of a page. pdf.js goes by them for every stream, and before
  // the others, and nobody else does.
  test.each<[string, string | Uint8Array, string]>([
    ['/F /FlateDecode', FLATE, '/Filter /FlateDecode'],
    ['/F 9 0 R', FLATE, '/Filter 9 0 R'],
    ['/F /FlateDecode /Filter /ASCIIHexDecode', FLATE, '/Filter /FlateDecode'],
    ['/F [/ASCIIHexDecode /FlateDecode] /DP [null null]', HEX, '/Filter [ /ASCIIHexDecode /FlateDecode ] /DecodeParms [ null null ]'],
    [`/Filter /FlateDecode /DP ${IN_ROWS}`, ROW, `/Filter /FlateDecode /DecodeParms ${IN_ROWS}`],
    [`/DecodeParms ${IN_ROWS} /Filter /FlateDecode /DP null`, FLATE, '/DecodeParms null /Filter /FlateDecode'],
  ])('is said in full in the new file, for all readers: %s', async (says, content, inFull) => {
    const before = await read(packed(content, says));
    expect(before).toMatchObject({ says: inFull, text: 'Seen' });
    expect(await read(before.saved)).toMatchObject({ says: inFull, text: 'Seen' });
  });

  // It may also be the name of a file that has the content. pdf.js takes what is here as it is, and most readers do not mind the name.
  test.each(['/F (page.bin) /Filter /FlateDecode', '/F << /Type /Filespec >> /Filter /FlateDecode /DP null', '/F null /Filter /FlateDecode'])('stays as it is said if there is no way to pack under the short name: %s', async (says) => {
    expect(await read(packed(COMMANDS, says))).toMatchObject({ says, text: 'Seen' });
  });
});

test('a file with many large pictures that say something odd is read in one go', async () => {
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

