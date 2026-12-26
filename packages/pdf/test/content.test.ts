import { decodePDFRawStream, PDFDocument, type PDFContext } from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { AT_ONCE, Commands, firstBytes, joined, unpacked } from '../src/content.ts';

const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));
const text = (content: Uint8Array) => Buffer.from(content).toString('latin1');

/** Each command with the piece of the content that is its own, and at the end what is left for none. */
function pieces(content: string): [string, string][] {
  const commands = new Commands(bytes(content));
  const found: [string, string][] = [];
  for (;;) {
    const command = commands.next();
    found.push([command ?? '', content.slice(commands.from, commands.to)]);
    if (command === undefined) return found;
  }
}
const words = (content: string) => pieces(content).map(([command]) => command).filter(Boolean);

describe('drawing commands', () => {
  test('come one by one, with the numbers and the name written for them', () => {
    const commands = new Commands(bytes('q -1.5 0 +2 .5 7. 10 cm /F1 12 Tf /Two#20words Do Q'));
    const found = [];
    for (let command = commands.next(); command; command = commands.next()) found.push([command, ...commands.numbers, commands.name]);
    expect(found).toEqual([['q', ''], ['cm', -1.5, 0, 2, 0.5, 7, 10, ''], ['Tf', 12, 'F1'], ['Do', 'Two#20words'], ['Q', 'Two#20words']]);
  });

  test('each has its piece of the content, and what follows the last one is told apart', () => {
    expect(pieces('q\n1 0 0 1 5 5 cm % moved\n[(a) 5] TJ 7 7')).toEqual([
      ['q', 'q'], ['cm', '\n1 0 0 1 5 5 cm'], ['TJ', ' % moved\n[(a) 5] TJ'], ['', ' 7 7'],
    ]);
    expect(pieces('')).toEqual([['', '']]);
  });

  test('are not looked for in texts, names, lists and comments', () => {
    expect(words('(Q \\) Q ( Q ) \\\\) Tj <51 Q> Tj /Q gs [Q (Q) [Q] Q] TJ /P <</Q Q/A[Q]/B<</C Q>>>> BDC % Q\rf % Q\nS')).toEqual(['Tj', 'Tj', 'gs', 'TJ', 'BDC', 'f', 'S']);
    // Marks end a word without any space.
    expect(words('q[(a)]TJ/F1 9 Tf(b)Tj%Q\nQ')).toEqual(['q', 'TJ', 'Tf', 'Tj', 'Q']);
  });

  test('a word that is no command is stepped over, however long', () => {
    expect(words(`true 5 null foo Q ${'x'.repeat(300_000)} f qQ -- S`)).toEqual(['Q', 'f', 'S']);
  });

  test.each([
    ['a text', '(Q ( Q ) Q'], ['a text in hex digits', '<51 Q'], ['a list', '[ (a) [ Q ] Q'], ['a dictionary', '/P << /A [ Q ] Q'], ['a comment', '% Q'],
  ])('%s that never ends takes all the rest', (_, rest) => {
    expect(pieces(`q f ${rest}`)).toEqual([['q', 'q'], ['f', ' f'], ['', ` ${rest}`]]);
  });
});

describe('a small picture among the commands', () => {
  test.each([
    ['any bytes', 'Q (Q\0\xff[<</\n'],
    ['no space before its end', 'QQQ'],
    // As in any packed data, the two letters come up by chance.
    ['its own end in it', 'a EI \xf3\x01 Q\n'],
    ['its own end in it, in letters only', '9EI\n8zz!Q EI\n`abc\n'],
    ['its own end and a command in it, in letters that end by themselves', 'abEI\nQ/5EI\nq~>', '/F /A85'],
    ['the same, packed before', 'abEI\nQ/5EI\nq~>\n', '/Filter [ /ASCII85Decode /FlateDecode ]'],
  ])('is one command, with %s', (_, data, filter = '') => {
    const picture = `\nBI /W 1 /H 1 /CS /G ${filter} ID ${data}EI`;
    expect(pieces(`q${picture} Q`)).toEqual([['q', 'q'], ['ID', picture], ['Q', ' Q'], ['', '']]);
  });

  test('ends before another one, and at the end of the content', () => {
    expect(words('BI /W 1 ID a\nEI\nBI /W 1 ID b\nEI')).toEqual(['ID', 'ID']);
    expect(pieces('BI /W 1 ID a\nEI\r\n')).toEqual([['ID', 'BI /W 1 ID a\nEI'], ['', '\r\n']]);
    expect(words('BI /W 1 ID a\nEI\tf BI /W 1 ID a\nEI/F1 9 Tf')).toEqual(['ID', 'Tf']);
  });

  test('takes all the rest if it never ends', () => {
    for (const rest of [' BI /W 1 ID a Q Q', ' BI /W 1 ID', ' BI /W 1']) expect(pieces(`f${rest}`)).toEqual([['f', 'f'], ['', rest]]);
    // It is not one without its BI, though.
    expect(words('f ID Q Q')).toEqual(['f', 'ID', 'Q', 'Q']);
  });

  test('is read at once, however often its end seems to come', () => {
    expect(words(`BI ID ${'EI ('.repeat(500_000)}`)).toEqual(['ID']);
  });
});

test('parts are read as one, but a word does not go on from one to the next', () => {
  const whole = joined(['1 0 0', '1 5 5 c', 'm q', 'Q'].map(bytes));
  expect(text(whole)).toBe('1 0 0\n1 5 5 c\nm q\nQ\n');
  expect(joined([])).toHaveLength(0);
});

describe('unpacking', async () => {
  const { context } = await PDFDocument.create();
  /** What goes into the description of a stream, written the short way. */
  type Entries = NonNullable<Parameters<PDFContext['stream']>[1]>;
  const packed = deflateSync(bytes('q 1 0 0 1 5 5 cm'));

  test('gives the commands, packed or not', () => {
    expect(text(unpacked(context.stream(bytes('q Q'), {})))).toBe('q Q');
    expect(text(unpacked(context.stream(packed, { Filter: 'FlateDecode', DecodeParms: { Predictor: 1 } })))).toBe('q 1 0 0 1 5 5 cm');
    const twice = bytes(`${Buffer.from(packed).toString('hex')}>`);
    expect(text(unpacked(context.stream(twice, { Filter: ['ASCIIHexDecode', 'FlateDecode'], DecodeParms: [null, null] })))).toBe('q 1 0 0 1 5 5 cm');
  });

  test.each<[string, Entries]>([
    ['a way nobody knows', { Filter: 'Whatever' }],
    // pdf-lib would undo the packing alone, and give out numbers that mean nothing.
    ['differences from a guess', { Filter: 'FlateDecode', DecodeParms: { Predictor: 12, Columns: 4 } }],
    ['differences from a guess, among other ways', { Filter: ['FlateDecode'], DecodeParms: [{ Predictor: 2 }] }],
  ])('refuses content packed in %s', (_, entries) => {
    for (const upToDamage of [false, true]) expect(() => unpacked(context.stream(packed, entries), { upToDamage })).toThrow();
  });

  test('finds nothing in an empty stream, however it is said to be packed', () => {
    for (const Filter of ['FlateDecode', 'Whatever']) expect(unpacked(context.stream(bytes(''), { Filter }))).toHaveLength(0);
  });

  test('refuses what is no stream', () => {
    for (const object of [undefined, context.obj({}), context.obj([])]) expect(() => unpacked(object, { upToDamage: true })).toThrow();
  });

  test('refuses a damaged stream, or gives what comes before the damage', () => {
    const whole = 'q 1 0 0 1 5 5 cm (abcdefghijklmnopqrstuvwxyz) Tj Q';
    const cut = context.stream(deflateSync(bytes(whole)).subarray(0, -12), { Filter: 'FlateDecode' });
    expect(() => unpacked(cut)).toThrow();
    const rest = whole.replace(text(unpacked(cut, { upToDamage: true })), '');
    expect(rest).toMatch(/^[j-z]+\) Tj Q$/);
    const spoiled = context.stream(bytes('no such packing'), { Filter: 'FlateDecode' });
    expect(() => unpacked(spoiled)).toThrow();
    expect(unpacked(spoiled, { upToDamage: true })).toHaveLength(0);
  });

  test('refuses what is longer than any drawing, or gives as much of it as there may be room for', () => {
    const endless = context.stream(new Uint8Array(AT_ONCE + 1), {});
    expect(() => unpacked(endless)).toThrow();
    expect(unpacked(endless, { upToDamage: true })).toHaveLength(AT_ONCE);
  });

  test('goes no further than it is asked to, and makes no room for what is not there', () => {
    const zeros = context.stream(deflateSync(new Uint8Array(20_000_000)), { Filter: 'FlateDecode' });
    const some = firstBytes(decodePDFRawStream(zeros), 5000);
    expect(some).toHaveLength(5000);
    expect(some.buffer.byteLength).toBeLessThan(10_000_000);
    for (const Filter of ['FlateDecode', undefined]) {
      expect(firstBytes(decodePDFRawStream(context.stream(packed, Filter ? { Filter } : {})), 2 ** 50)).toHaveLength(Filter ? 16 : packed.length);
    }
  });
});
