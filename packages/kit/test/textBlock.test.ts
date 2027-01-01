import { describe, expect, test } from 'vitest';
import { breakLines } from '../src/breakLines.ts';
import { fitBlock, isFromRight, LINE_HEIGHT, plainLines, rememberBlocks, roomFor, steer, type TextBlock } from '../src/textBlock.ts';

/** Every letter is half as wide as it is large. */
const halves = (line: string, size: number) => (line.length * size) / 2;
/** Room for twenty letters of 10 points on a line, and for five such lines. */
const room = { width: 100, height: 5 * 10 * LINE_HEIGHT };
const SIZES = [10, 8, 6, 5];
const fit = (text: string, sizes = SIZES) => fitBlock(text, sizes, room, halves);
/** So many words of four letters. With their spaces, four go on a line of 10 points. */
const words = (count: number) => Array(count).fill('абвг').join(' ');

test('a pasted text has a line feed wherever another program ends a line, spaces for its tabs, and no hyphens that are not seen', () => {
  expect(plainLines('Name\tPrice\r\nTea\v2.50\u2028Milk\u20291.80\fHalb\u00adpension\r')).toBe('Name    Price\nTea\n2.50\nMilk\n1.80\nHalbpension\n');
});

describe('a text on a page', () => {
  test('goes on in the next line where there is no room, and ends a line where the person has', () => {
    expect(fit('Sofia,\n25 December')).toEqual({ lines: ['Sofia,', '25 December'], size: 10, width: 55, height: 24, isWhole: true, widest: 55, next: Infinity });
    expect(fit(`${words(6)}\n\n10`)).toMatchObject({ lines: [words(4), words(2), '', '10'], size: 10, width: 95, height: 48, isWhole: true });
  });

  test('gets smaller letters if it is too high, no smaller than it has to', () => {
    // There is room for five lines of four words, for six of five words, for eight of six words, and for ten of eight words.
    expect([20, 21, 30, 31, 48, 49, 80].map((count) => fit(words(count)).size)).toEqual([10, 8, 8, 6, 6, 5, 5]);
    expect(fit('a\nb\nc\nd\ne').size).toBe(10);
    expect(fit('a\nb\nc\nd\ne\nf').size).toBe(8);
  });

  test('is not whole if even the smallest letters are too many. It has the lines then that have room', () => {
    const [rows, letters] = [Math.floor(room.height / (5 * LINE_HEIGHT)), 40];
    expect(fit('0'.repeat(rows * letters))).toMatchObject({ size: 5, isWhole: true });
    const { size, isWhole, lines, height } = fit(`${'0'.repeat(rows * letters)}\nmore`);
    expect({ size, isWhole, height }).toEqual({ size: 5, isWhole: false, height: expect.closeTo(room.height) });
    expect(lines).toEqual(Array(rows).fill('0'.repeat(letters)));
  });

  test('gets smaller letters, too, if one of them is wider than the page or a line is higher', () => {
    expect(fitBlock('ab', [300, 200, 100], { width: 100, height: 900 }, halves)).toMatchObject({ size: 200, lines: ['a', 'b'], isWhole: true });
    expect(fitBlock('ab', [100, 50, 10], { width: 100, height: 60 }, halves)).toMatchObject({ size: 50, isWhole: true });
    expect(fitBlock('ab', [100], { width: 100, height: 60 }, halves)).toMatchObject({ lines: ['ab'], isWhole: false });
    expect(fitBlock('ab', [300], { width: 100, height: 900 }, halves)).toMatchObject({ isWhole: false });
  });

  test('is as wide as its widest line, with the spaces that a person has just typed at its end, as far as there is room', () => {
    expect(fit('ab  ').width).toBe(20);
    expect(fit(`ab${' '.repeat(40)}`)).toMatchObject({ width: 100, isWhole: true });
    expect(fit('').width).toBe(0);
  });

  test('has the same lines in a box that a browser breaks by itself, if that is wider than the widest and narrower than the next one', () => {
    let seed = 7;
    const dice = (below: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 16) % below;
    for (let round = 0; round < 200; round++) {
      const text = Array.from({ length: 1 + dice(20) }, () => 'абвгдежзийклмнопрст'.slice(0, 1 + dice(19))).join(dice(4) ? ' ' : '\n');
      const { widest, next, lines, size } = fitBlock(text, [10], { width: 20 + dice(100), height: 1e4 }, halves);
      expect(widest).toBeLessThan(next);
      for (const share of [0, 0.5, 0.99]) {
        const box = next === Infinity ? widest + share * 50 : widest + share * (next - widest);
        expect([...breakLines(text, box, (line) => halves(line, size))], `${text} in ${box}`).toEqual(lines);
      }
    }
  });

  test('of a whole document is there at once: only what has room is looked at', () => {
    let measured = 0;
    const count = (line: string, size: number) => {
      measured++;
      return halves(line, size);
    };
    const letter = { width: 495, height: 842 };
    const sizes = [12, 11, 10, 9, 8, 7, 6, 5];
    for (const text of ['The tenant pays the rent by bank transfer. '.repeat(20_000), 'one line\n'.repeat(50_000), 'Щ'.repeat(100_000)]) {
      measured = 0;
      const block: TextBlock = fitBlock(text, sizes, letter, count);
      expect(block).toMatchObject({ size: 5, isWhole: false });
      expect(block.lines).toHaveLength(140);
      expect(measured, text.slice(0, 10)).toBeLessThan(2_000);
    }
  });
});

describe('a line has the direction that it has as a part of its paragraph', () => {
  const [ARABIC, HEBREW, LATIN] = ['\u061c', '\u200f', '\u200e'];
  test.each<[what: string, lines: string[], shown: string[]]>([
    ['nothing in it is read from the right', ['12 is a number,', '13 is another'], ['12 is a number,', '13 is another']],
    ['a line of its own', ['שלום 12.'], ['שלום 12.']],
    ['a line that starts with letters of the other kind', ['مرحبا', 'Sofia مرحبا'], [`${ARABIC}مرحبا${LATIN}`, `${ARABIC}${ARABIC}Sofia مرحبا`]],
    ['a line without any letters', ['שלום', '12, 50', 'שלום'], [`${HEBREW}שלום${HEBREW}`, `${HEBREW}${HEBREW}12, 50${HEBREW}`, `${HEBREW}${HEBREW}שלום`]],
    ['a paragraph that starts from the left', ['Sofia (', 'مرحبا) 1'], [`${LATIN}Sofia (${ARABIC}`, `${LATIN}${LATIN}مرحبا) 1`]],
    ['Dhivehi, which is written much like Arabic', ['ދިވެހި', '1'], [`${ARABIC}ދިވެހި`, `${ARABIC}${ARABIC}1`]],
  ])('%s', (_, lines, shown) => {
    expect(steer(lines)).toEqual(shown);
  });

  test('and starts on that side', () => {
    const sides = (lines: string[]) => steer(lines).map((line) => (isFromRight(line) ? 'right' : 'left'));
    expect(sides(['مرحبا', 'Sofia', '12'])).toEqual(['right', 'right', 'right']);
    expect(sides(['Sofia', 'مرحبا', '12'])).toEqual(['left', 'left', 'left']);
    expect(sides(['12, שלום'])).toEqual(['right']);
    expect(sides(['12'])).toEqual(['left']);
  });
});

test('the lines of a text are worked out once, and forgotten when many others have come after it', () => {
  const inLines = rememberBlocks();
  const worked: string[] = [];
  const ask = (key: string) => inLines(key, () => {
    worked.push(key);
    return fit(key.slice(0, 1));
  });
  expect(ask('a')).toBe(ask('a'));
  ask('b');
  ask('a');
  expect(worked).toEqual(['a', 'b']);

  // More letters than are kept in all. This one stays all the same, as it was asked for last.
  const long = 'c'.repeat(1_000_001);
  expect(ask(long)).toBe(ask(long));
  expect(worked).toEqual(['a', 'b', long]);
  ask('a');
  ask(long);
  expect(worked).toEqual(['a', 'b', long, 'a', long]);
});

describe('the room that a text has for its lines', () => {
  const room = (toEdge: number, size: number, broken?: { size: number; room: number }) => roomFor({ toEdge, width: 595 }, size, broken);

  test('goes from where it starts to the edge, but is never too narrow to read in', () => {
    expect([500, 300, 192, 100, 10].map((toEdge) => room(toEdge, 12))).toEqual([500, 300, 192, 192, 192]);
    // In larger letters as many of them have room, up to the width of the page.
    expect([24, 36, 48].map((size) => room(300, size))).toEqual([384, 576, 595]);
  });

  test('goes to the edge also in another size, and back', () => {
    for (const toEdge of [495, 595, 20]) {
      for (const [size, other] of [[12, 13], [12, 11], [48, 47], [24, 60]] as const) {
        const before = { size, room: room(toEdge, size) };
        const after = { size: other, room: room(toEdge, other, before) };
        expect(after.room, `${size} to ${other}, ${toEdge} from the edge`).toBe(room(toEdge, other));
        expect(room(toEdge, size, after), `and back to ${size}`).toBe(before.room);
      }
    }
  });

  test('lets the lines of a text stay as they are if it was moved away from the edge, until they come to it again', () => {
    const column = { size: 12, room: 240 };
    expect([6, 12, 18, 24].map((size) => room(400, size, column))).toEqual([120, 240, 360, 400]);
  });

  test('or if it was moved up to the edge and stands against it, until they are as wide as the page', () => {
    const column = { size: 12, room: 240 };
    expect([6, 12, 18, 36].map((size) => room(100, size, column))).toEqual([120, 240, 360, 595]);
  });
});
