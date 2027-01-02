import { decodePDFRawStream, PDFDocument, PDFString, type PDFContext } from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import './ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { rawPages, rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';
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
/** Each command with the numbers written for it. */
function numbered(content: string): [string, ...number[]][] {
  const commands = new Commands(bytes(content));
  const found: [string, ...number[]][] = [];
  for (let command = commands.next(); command; command = commands.next()) found.push([command, ...commands.numbers]);
  return found;
}

describe('drawing commands', () => {
  test('come one by one, with the numbers and the name written for them', () => {
    const commands = new Commands(bytes('q -1.5 0 +2 .5 7. 10 cm /F1 12 Tf /Two#20words Do Q'));
    const found = [];
    for (let command = commands.next(); command; command = commands.next()) found.push([command, ...commands.numbers, commands.name]);
    expect(found).toEqual([['q', ''], ['cm', -1.5, 0, 2, 0.5, 7, 10, ''], ['Tf', 12, 'F1'], ['Do', 'Two#20words'], ['Q', '']]);
  });

  // pdf.js does it like this, and so does Preview. Others forget what is too much.
  test.each<[string, [said: string, ...numbers: number[]][]]>([
    ['80 0 0 q 30 0 0 cm', [['q'], ['80 0 0 30 0 0 cm', 80, 0, 0, 30, 0, 0]]],
    ['1 2 3 4 q 5 w 6 7 8 cm q', [['q'], ['5 w', 5], ['2 3 4 6 7 8 cm', 2, 3, 4, 6, 7, 8], ['q']]],
    ['/F1 /G1 gs 9 Tf', [['/G1 gs'], ['/F1 9 Tf', 9]]],
    ['/F1 (a) [ 1 /B ] true << /C 2 >> q 3 rg W Tj', [['q'], ['true << /C 2 >> 3 rg', 3], ['W'], ['[ 1 /B ] Tj']]],
    // The last ones are its own.
    ['1 0 0 g', [['0 g', 0]]],
    // These take as many as there are, and nothing that was written before.
    ['1 2 q 3 4 5 6 7 scn sc', [['q'], ['3 4 5 6 7 scn', 3, 4, 5, 6, 7], ['sc']]],
    // What does not mean anything takes nothing.
    ['1 0 xyz 0 null 1 5 5 cm', [['1 0 xyz 0 null 1 5 5 cm', 1, 0, 0, 1, 5, 5]]],
    ['1 2 BI /W 3 /H 4 ID a\nEI l', [['BI /W 3 /H 4 ID a\nEI'], ['1 2 l', 1, 2]]],
  ])('give what is too much to the next one that has too little: %s', (content, expected) => {
    const commands = new Commands(bytes(content));
    const found: [string, ...number[]][] = [];
    while (commands.next()) found.push([text(commands.said).trim().replace(/\s+/g, ' ').replace('ID a EI', 'ID a\nEI'), ...commands.numbers]);
    expect(found).toEqual(expected);
  });

  test('with too little for them are passed over, with all they have', () => {
    const commands = new Commands(bytes('7 q 1 2 3 4 cm 5 w w 6 /F1 Tf /F2 Tf 8 9 l'));
    const found = [];
    for (let command = commands.next(); command; command = commands.next()) found.push([command, commands.lacks]);
    expect(found).toEqual([['q', false], ['cm', true], ['w', false], ['w', true], ['Tf', false], ['Tf', true], ['l', false]]);
  });

  test('take the name that is theirs', () => {
    const commands = new Commands(bytes('/F1 /G1 gs 9 Tf /P << /MCID 1 /X /Y >> BDC 5 Do'));
    const found = [];
    while (commands.next()) found.push(commands.name);
    expect(found).toEqual(['G1', 'F1', 'P', '']);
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
    expect(words(`true 5 null Exq Q ${'x'.repeat(300_000)} f -- S`)).toEqual(['Q', 'f', 'S']);
  });

  test.each([
    ['a text', '(Q ( Q ) Q'], ['a text in hex digits', '<51 Q'], ['a list', '[ (a) [ Q ] Q'], ['a dictionary', '/P << /A [ Q ] Q'], ['a comment', '% Q'],
  ])('%s that never ends takes all the rest', (_, rest) => {
    expect(pieces(`q f ${rest}`)).toEqual([['q', 'q'], ['f', ' f'], ['', ` ${rest}`]]);
  });
});

// Some programs save the space between them. pdf.js reads such a page as if it was there, and that is what a person sees.
describe('words that stand together', () => {
  test.each([
    ['(a)TjETQq', ['Tj', 'ET', 'Q', 'q']],
    // The longest one counts: `BT`, and not `B`.
    ['BTB*BXBBMCBDCEMCf*fW*WT*TJscnscsSCNSCSd0d1d', ['BT', 'B*', 'BX', 'B', 'BMC', 'BDC', 'EMC', 'f*', 'f', 'W*', 'W', 'T*', 'TJ', 'scn', 'sc', 's', 'SCN', 'SC', 'S', 'd0', 'd1', 'd']],
    // A word that is no command hides the one behind it, but not the one before it.
    ['Qxq fo BMq TjX Xq EMQ Tq rf S', ['Q', 'f', 'q', 'Tj', 'S']],
    ['trueq falseQ nullf', ['q', 'Q', 'f']],
    // One byte that is no letter is a word of its own, and several are the beginning of one.
    ['\x80q \x01Q \x80\x81f S', ['q', 'Q', 'S']],
  ])('are told apart where a command ends: %s', (content, commands) => {
    expect(words(content)).toEqual(commands);
  });

  test.each<[string, [string, ...number[]][]]>([
    ['1 0 0RG0 0 m10 10 l.5w', [['RG', 1, 0, 0], ['m', 0, 0], ['l', 10, 10], ['w', 0.5]]],
    ['1.5.3 5+5 .5.5-3 sc', [['sc', 1.5, 0.3, 5, 5, 0.5, 0.53]]],
    ['--5 -.5 5-3 5- 5.-3 sc', [['sc', -5, -0.5, 53, 5, 5.3]]],
    ['-\n5 +\r\n5 -\r.5 sc', [['sc', -5, 5, -0.5]]],
    ['- . --. -\n. +(a) sc', [['sc', 0, 0, 0, 0, 0]]],
    ['5e3 5x l', [['l', 5, 5]]],
    // Those in a list are for the list.
    ['[3 2]0 d/P<</MCID 5>>BDC7Tw', [['d', 0], ['BDC'], ['Tw', 7]]],
  ])('are told apart where a number ends: %s', (content, commands) => {
    expect(numbered(content)).toEqual(commands);
  });

  test('that nobody can read are stepped over as one', () => {
    // pdf.js gives up on the page at each of them. Other readers go on.
    expect(numbered('-q Q +-5 l .x S 5 ---5 w 7 ..5q -[(a)] sc')).toEqual([['Q'], ['l'], ['S'], ['w', 5], ['sc', 7, 0]]);
  });

  test('are odd, because not all readers understand them, and so are other words that some do not', () => {
    const odd = (content: string) => {
      const commands = new Commands(bytes(content));
      while (commands.next());
      return [commands.hasOdd, commands.hasOddNumber];
    };
    expect(odd('q 1 0 0 1 -5. +.5 cm[(a)1.5.3 x]TJ/F1 9 Tf BI /IM true ID fQ 5-3\nEI Q')).toEqual([false, false]);
    for (const content of ['fQ', 'Q1 0 0 rg', 'xyz', 'true', '\x80q']) expect(odd(content), content).toEqual([true, false]);
    // Whoever reads another number has all that comes after it in another place, and so has whoever forgets one.
    for (const content of ['80 0 0 q 30 0 0 cm', '5 w w', '5 0cm', '1.5.3 w', '6.1e-17 w', '5-3 w', '5- w', '--5 w', '-\n5 w', '- w', '. w', '-q', 'BI /W 9ID a\nEI']) {
      expect(odd(content), content).toEqual([true, true]);
    }
  });

  test('are read as pdf.js reads them, in contents made at random', async () => {
    let seed = 1;
    const pick = <T>(all: readonly T[]): T => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return all[(seed >>> 16) % all.length]!;
    };
    // Commands that pdf.js hands on as they are written: what it calls them, and how many numbers they need.
    const COMMANDS: Record<string, [keyof typeof OPS, number]> = {
      q: ['save', 0], Q: ['restore', 0], cm: ['transform', 6], J: ['setLineCap', 1], j: ['setLineJoin', 1], M: ['setMiterLimit', 1], i: ['setFlatness', 1],
      BT: ['beginText', 0], ET: ['endText', 0], Tc: ['setCharSpacing', 1], Tw: ['setWordSpacing', 1], TL: ['setLeading', 1], Ts: ['setTextRise', 1],
      Td: ['moveText', 2], TD: ['setLeadingMoveText', 2], 'T*': ['nextLine', 0], d0: ['setCharWidth', 2],
    };
    // Sometimes there are too many before a command, or too few.
    const AMISS = [0, 0, 0, 0, -1, 1, -2, 2, 5];
    const NUMBERS = ['0', '7', '-3', '--4', '+5', '.5', '6.', '-.25', '5-3', '-1.5-', '-\n8', '- ', '.\n', '00.10', '1234567.891'];
    const OTHERS = ['', '', '', '', 'Xq ', 'EMQ ', 'BM', 'fal', 'true', 'nul', '%Q\n', '\x80', '\x80\xffQ '];
    const contents = Array.from({ length: 200 }, () => {
      const parts = Array.from({ length: 20 }, () => {
        const command = pick(Object.keys(COMMANDS));
        const numbers = Array.from({ length: Math.max(0, COMMANDS[command]![1] + pick(AMISS)) }, () => pick(NUMBERS));
        return [numbers.join(pick([' ', '\n', '\t% 5 Q\r'])), command, pick(OTHERS)].join(pick(['', '', ' ']));
      });
      // Always the same one at the end, to see that no other is missing there: pdf.js itself adds a Q for each q that has none.
      return `${parts.join('')} 9 i`;
    });

    const objects = rawPages(contents);
    contents.forEach((content, index) => (objects[5 + 2 * index] = stream(content)));
    const doc = await getDocument({ data: rawPdf('random.pdf', objects).bytes, verbosity: 0 }).promise;
    for (const [index, content] of contents.entries()) {
      const { fnArray, argsArray } = await (await doc.getPage(index + 1)).getOperatorList();
      const ours: number[][] = [];
      const commands = new Commands(bytes(content));
      for (let command = commands.next(); command; command = commands.next()) {
        if (!commands.lacks) ours.push([OPS[COMMANDS[command]![0]], ...commands.numbers]);
      }
      const theirs = ours.map((_, at) => [fnArray[at], ...((argsArray[at] ?? []) as unknown[]).filter((one) => typeof one === 'number')]);
      expect({ content, read: ours }).toEqual({ content, read: theirs });
    }
  });
});

describe('a small picture among the commands', () => {
  test.each([
    ['any bytes', 'Q (Q\0\xff[<</\n'],
    ['no space before its end', 'QQQ'],
    // As in any packed data, the two letters come up by chance.
    ['its own end in it', 'a EI \xf3\x01 Q\n'],
    ['its own end in it, in letters only', '9EI\n8zz!Q EI\n`abc\n'],
    ['its own end and a word like a command in it', 'a EI fog\nq\n'],
    ['its own end and a command in it, in dark colours', 'a EI B \x1f\x05\n'],
    ['its own end over and over', `${'EI '.repeat(30)}\x05\n`],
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
    // Before words that stand together, too, and even if they go on for longer than is looked at.
    expect(words('BI /W 1ID a\nEI Qq2 0 0 2 0 0cm BI /W 1ID b\nEI')).toEqual(['ID', 'Q', 'q', 'cm', 'ID']);
    expect(words(`BI /W 1 ID a\nEI Q${'0.123456789012 '.repeat(6)}c BI /W 1 ID b\nEI`)).toEqual(['ID', 'Q', 'c', 'ID']);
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
  /** Whether pdf.js finds the command in it, if that is what a page draws. */
  const isFound = async (content: Uint8Array, entries: Entries) => {
    const { bytes: file } = rawPdf('odd.pdf', { ...rawPages(['']), 5: stream(content, String(context.obj(entries)).slice(2, -2)) });
    const page = await (await getDocument({ data: file, verbosity: 0 }).promise).getPage(1);
    return (await page.getOperatorList()).fnArray.includes(OPS.transform);
  };

  test('gives the commands, packed or not', () => {
    expect(text(unpacked(context.stream(bytes('q Q'), {})))).toBe('q Q');
    expect(text(unpacked(context.stream(packed, { Filter: 'FlateDecode', DecodeParms: { Predictor: 1 } })))).toBe('q 1 0 0 1 5 5 cm');
    const twice = bytes(`${Buffer.from(packed).toString('hex')}>`);
    expect(text(unpacked(context.stream(twice, { Filter: ['ASCIIHexDecode', 'FlateDecode'], DecodeParms: [null, null] })))).toBe('q 1 0 0 1 5 5 cm');
  });

  // These names are for the small pictures among the commands. But pdf.js goes by them here too, and before the others.
  test.each<[string, Entries]>([
    ['the short names alone', { F: 'FlateDecode', DP: { Predictor: 1 } }],
    ['a list under the short name', { F: ['FlateDecode'], DP: [null] }],
    ['the short name, and another way under the long one', { F: 'FlateDecode', Filter: 'ASCIIHexDecode' }],
    ['the short name, and other settings under the long one', { Filter: 'FlateDecode', DP: {}, DecodeParms: { Predictor: 12, Columns: 4 } }],
    ['the short name, and nothing but that there are no settings', { Filter: 'FlateDecode', DP: null, DecodeParms: { Predictor: 12, Columns: 4 } }],
    ['the short word for the way', { Filter: 'Fl' }],
    ['the short words for two ways', { F: ['AHx', 'Fl'] }],
  ])('gives the commands if it is said by %s', async (_, entries) => {
    const content = entries.F instanceof Array && entries.F.length > 1 ? bytes(`${Buffer.from(packed).toString('hex')}>`) : packed;
    expect(await isFound(content, entries)).toBe(true);
    for (const upToDamage of [false, true]) expect(text(unpacked(context.stream(content, entries), { upToDamage }))).toBe('q 1 0 0 1 5 5 cm');
  });

  test('takes the bytes as they are if there is neither a name nor a list for how they are packed', async () => {
    const plain = bytes('q 1 0 0 1 5 5 cm');
    for (const way of [null, 5, true, PDFString.of('FlateDecode'), { Name: 'FlateDecode' }]) {
      for (const entries of [{ Filter: way }, { F: way, Filter: 'FlateDecode' }]) {
        const says = { ...entries, DecodeParms: { Predictor: 12 } };
        expect(await isFound(plain, says)).toBe(true);
        for (const upToDamage of [false, true]) expect(text(unpacked(context.stream(plain, says), { upToDamage }))).toBe('q 1 0 0 1 5 5 cm');
      }
    }
  });

  test.each<[string, Entries]>([
    ['a way nobody knows', { Filter: 'Whatever' }],
    // pdf-lib would undo the packing alone, and give out numbers that mean nothing.
    ['differences from a guess', { Filter: 'FlateDecode', DecodeParms: { Predictor: 12, Columns: 4 } }],
    ['differences from a guess, among other ways', { Filter: ['FlateDecode'], DecodeParms: [{ Predictor: 2 }] }],
    ['a way nobody knows, by its short name', { F: 'Whatever', Filter: 'FlateDecode' }],
    ['differences from a guess, by its short name', { Filter: 'FlateDecode', DP: { Predictor: 12, Columns: 4 } }],
    ['differences from a guess, with a short name only for the way', { F: 'FlateDecode', DecodeParms: { Predictor: 12, Columns: 4 } }],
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
