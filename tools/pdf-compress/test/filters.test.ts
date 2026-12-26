import { PDFDocument, decodePDFRawStream } from '@cantoo/pdf-lib';
import { describe, expect, test } from 'vitest';
import { from85, fromHex, fromLzw, fromRuns, type Undo } from '../src/engine/filters.ts';
import { asCodes, ascii85, hex, lzw, lzwInFull, noise, runs } from './helpers.ts';

const text = (value: string) => new TextEncoder().encode(value);
const bytes = (...values: number[]) => Uint8Array.from(values);
const undo = (how: Undo, packed: Uint8Array, early: 0 | 1 = 1, most = 1_000_000) => how(packed, most, early);

const PAGE = text(Array.from({ length: 900 }, (_, line) => `BT /F${line % 7} ${line % 13} Tf 72 ${line} Td (Line ${line * 7919}) Tj ET`).join('\n'));
/** What a stream may hold: nothing, a byte, drawing commands, long runs, zeros, a font or a photo. */
const CONTENTS = {
  nothing: bytes(), 'one byte': bytes(7), 'two bytes': bytes(255, 0), 'three bytes': bytes(1, 2, 3), 'drawing commands': PAGE,
  'one byte again and again': new Uint8Array(5000).fill(65), zeros: new Uint8Array(1001), 'a pattern': new Uint8Array(3000).map((_, at) => at % 3),
  noise: noise(20_000, 5), 'the highest bytes': new Uint8Array(1003).fill(255),
};

/** After as many codes as this, every one of twelve bits stands for something. */
const FULL = new Array<number>(4096 - 257).fill(65);

describe('gives back what was packed', () => {
  const ways: [string, string, Undo, (plain: Uint8Array) => Uint8Array, 0 | 1][] = [
    ['two letters a byte', 'ASCIIHexDecode', fromHex, hex, 1],
    ['five letters for four bytes', 'ASCII85Decode', from85, ascii85, 1],
    ['runs', 'RunLengthDecode', fromRuns, runs, 1],
    ['codes', 'LZWDecode', fromLzw, (plain) => lzwInFull(plain, 1), 1],
    ['codes that grow as late as they can', 'LZWDecode', fromLzw, (plain) => lzwInFull(plain, 0), 0],
    ['codes of nine bits only', 'LZWDecode', fromLzw, lzw, 1],
  ];
  test.each(ways)('%s', async (_, filter, how, pack, early) => {
    const { context } = await PDFDocument.create();
    for (const [kind, plain] of Object.entries(CONTENTS)) {
      const packed = pack(plain);
      expect(undo(how, packed, early), kind).toEqual(plain);
      // The packing of this test is the packing that readers know.
      const parms = early ? {} : { DecodeParms: { EarlyChange: 0 } };
      if (plain.length > 0) expect(new Uint8Array(decodePDFRawStream(context.stream(packed, { Filter: filter, ...parms })).decode()), kind).toEqual(plain);
    }
  });

  test('also with line breaks in between, capitals, and a last letter that is left over', () => {
    expect(undo(fromHex, text('48 65\r\n6C6c\t6F7>'))).toEqual(text('Hellop'));
    expect(undo(from85, text('87cUR\nD]i,"\r\nEbo7&~>'))).toEqual(undo(from85, text('87cURD]i,"Ebo7&~>')));
    expect(undo(from85, text('87cURD]i,"Ebo80~>'))).toEqual(text('Hello World!'));
  });

  test('also when every code there is has been given away', () => {
    expect(undo(fromLzw, asCodes([256, ...FULL, 256, 66, 257]))).toEqual(Uint8Array.from([...FULL, 66]));
  });

  test('and passes over whatever comes after the end', () => {
    for (const [how, pack] of [[fromHex, hex], [from85, ascii85], [fromRuns, runs], [fromLzw, lzwInFull]] as const) {
      expect(undo(how, Uint8Array.from([...pack(PAGE), 13, 10, 0, 99])), how.name).toEqual(PAGE);
    }
  });
});

test('gives nothing for a stream that readers may take in different ways', () => {
  const cut = (packed: Uint8Array) => packed.subarray(0, packed.length - 1);
  const odd: [string, Undo, Uint8Array][] = [
    ['no end', fromHex, cut(hex(PAGE))],
    ['a letter that is none of the digits', fromHex, text('48656C6G>')],
    ['a zero byte between the letters', fromHex, bytes(0x34, 0x38, 0, 0x34, 0x38, 0x3e)],
    ['no end', from85, ascii85(PAGE).subarray(0, -2)],
    ['half an end', from85, cut(ascii85(PAGE))],
    ['a letter past the last one', from85, text('87cUv~>')],
    ['a beginning that PDF does not have', from85, text('<~87cUR~>')],
    ['zeros in the middle of a number', from85, text('87zUR~>')],
    ['a number of more than four bytes', from85, text('uuuuu~>')],
    ['more than four bytes at the end', from85, text('87cURuuu~>')],
    ['a single letter at the end', from85, text('87cUR8~>')],
    ['fewer bytes than counted', fromRuns, bytes(5, 1, 2, 3)],
    ['a count with nothing after it', fromRuns, bytes(0, 1, 200)],
    ['no end', fromLzw, asCodes([256, 65, 66])],
    ['nothing at all', fromLzw, bytes()],
    ['a code that is not given yet', fromLzw, asCodes([256, 65, 260, 257])],
    ['a code for a piece where there was none before', fromLzw, asCodes([256, 258, 257])],
    ['more pieces than there are codes', fromLzw, asCodes([256, ...FULL, 65, 257])],
  ];
  for (const [what, how, packed] of odd) expect(undo(how, packed), `${how.name}: ${what}`).toBeNull();
});

test('never gives more than there is room for', () => {
  const zeros = new Uint8Array(90_000);
  for (const [how, packed] of [[fromLzw, lzwInFull(zeros)], [fromRuns, runs(zeros)], [from85, ascii85(zeros)]] as const) {
    expect(how(packed, 200_000, 1), how.name).toEqual(zeros);
    expect(how(packed, 89_999, 1), how.name).toBeNull();
  }
});
