import { expect } from 'vitest';
import { any, promise, several, type Next } from '../../../packages/kit/test/promise.ts';
import { compare, type Line, type Row } from '../src/compare.ts';

// Letters that have something to do with each other, by their looks, as capitals, or in pieces, in the alphabets where that is hardest.
const PIECES = [
  'a', 'а', 'A', 'e', 'é', 'e\u0301', 'B', 'В', 'x', '1', '5', ' ', ' ', '  ', '.', ',', '-', '\u00a0', '\t', '\u200b', '\u00ad', '\u200d', '\u200c', '\ufeff', '\f', '\v', '\u2028', '\u3000',
  'й', 'и\u0306', 'word', 'дума', '한', '\u1112\u1161\u11ab', '東', '京', 'カ', 'ｶ', 'か\u3099', 'が', '👍🏽', '👍', '👩\u200d💻', '🇧🇬', '\ud83d', '\u212a', 'k', 'ﬁ', 'ก\u0e49', 'لا', 'ء',
  'ά', 'α', 'Α', 'Ά', 'ι', 'ϊ', 'ΐ', 'Ϊ', 'ς', 'σ', 'Σ', 'ᾳ', 'ΑΙ', 'և', 'եւ', 'ԵՒ', 'ԵՎ', 'ß', 'ẞ', 'SS', 'ss', 'i', 'I', 'İ', 'ı', 'i\u0307', 'ŉ', 'ʼN', 'ǆ', 'ǅ', 'Ǆ',
];
/** One of these, or any other character that there is. */
const piece = (next: Next): string => {
  if (next(4) < 3) return any(next, PIECES);
  const unit = String.fromCodePoint(next(next(3) === 0 ? 0x3000 : 0x10000) + 0x10000 * (next(5) === 4 ? 1 + next(16) : 0));
  return /[\r\n]/.test(unit) ? '' : unit;
};
const line = (next: Next) => several(next, 10, () => piece(next));
/** The same letter in another way: as a capital, in small, in one piece, in several, and as the plain letter that it was made of. */
const WAYS = [(text: string) => text.toUpperCase(), (text: string) => text.toLowerCase(), ...['NFC', 'NFD', 'NFKC'].map((form) => (text: string) => text.normalize(form))];
/** The same line with up to three changes. */
function edited(next: Next, old: string[]): string[] {
  const now = [...old];
  for (let left = next(4); left > 0; left--) {
    const at = next(now.length + 1);
    if (next(2) === 0) now.splice(at, next(2), ...several(next, 1, () => piece(next)));
    else now.splice(at, 1, any(next, WAYS)(now[at] ?? ''));
  }
  return now;
}

interface Texts {
  older: string[];
  newer: string[];
  ignoreCase: boolean;
  ignoreSpaces: boolean;
}

const whole = (line: Line | null) => line?.parts.map(({ text }) => text).join('');
const unmarked = (line: Line) => line.parts.map(({ text, changed }) => (changed ? '' : text)).join('');

/** Two characters that Unicode calls the same look different to a reader: they stay as they are. */
const ON_THEIR_OWN = /([\u0374\u037e\u0387\u1fbe\u1fef\u1ffd\u2000\u2001\u2126\u212a\u212b\u2329\u232a\uf900-\ufad9\u{2f800}-\u{2fa1d}])/u;
const inOnePiece = (text: string) => text.split(ON_THEIR_OWN).map((part, index) => (index % 2 === 1 ? part : part.normalize('NFC'))).join('');
/** What is left of a text if something in it does not count. */
const counted = (text: string, { ignoreSpaces }: Texts) => (ignoreSpaces ? inOnePiece(text).replace(/[\s\u200b]+/g, '') : inOnePiece(text));
/** At least these are the same where case does not count, */
const inSmall = (text: string) => text.toLowerCase().replaceAll('ς', 'σ');
/** and no others than these. */
const inCapitals = (text: string) => text.toUpperCase().replaceAll('ẞ', 'SS').normalize('NFD').replace(/\u0307/g, '').replace(/([\u0370-\u03ff])\p{M}+/gu, '$1')
  .replace(/\u0399/g, 'I').replaceAll('\u0535\u054e', '\u0535\u0552').normalize('NFC');

promise('out of what is shown both texts can be put together again, what differs is marked, and what is the same is not', {
  rounds: 2500,
  make: (next): Texts => {
    const old = several(next, 4, () => line(next), 1);
    const now = old.flatMap((each) => [[each], [each], [edited(next, each)], [edited(next, each)], [], [line(next), each]][next(6)]!);
    const text = (lines: string[][]) => lines.map((pieces) => pieces.join(''));
    return { older: text(old), newer: text(now), ignoreCase: next(3) === 2, ignoreSpaces: next(3) === 2 };
  },
  keep: (texts) => {
    const { older, newer, ...options } = texts;
    const [left, right] = [older, newer].map((lines) => lines.map((each) => `${each}\n`).join('')) as [string, string];
    const { rows, added, removed, changed, inPieces } = compare(left, right, options)!;
    for (const [side, lines] of [['left', older], ['right', newer]] as const) {
      const shown = rows.filter((row) => row[side]);
      expect(shown.map((row) => [row[side]!.number, whole(row[side])])).toEqual(lines.map((each, index) => [index + 1, each]));
    }
    const count = (kind: Row['kind']) => rows.filter((row) => row.kind === kind).length;
    expect([added, removed, changed]).toEqual([count('added'), count('removed'), count('changed')]);
    for (const { kind, left, right } of rows) {
      expect([Boolean(left), Boolean(right)]).toEqual([kind !== 'added', kind !== 'removed']);
      if (!left || !right) continue;
      const [one, other] = [counted(whole(left)!, texts), counted(whole(right)!, texts)];
      if (one === other || (options.ignoreCase && inSmall(one) === inSmall(other))) expect(kind).toBe('same');
      if (!options.ignoreCase ? one !== other : inCapitals(one) !== inCapitals(other)) expect(kind).toBe('changed');
      expect([left, right].some(({ parts }) => parts.some((part) => part.changed))).toBe(kind === 'changed');
      // If the marked parts were cut out, nobody could tell the two lines apart.
      const [rest, others] = [left, right].map((each) => counted(unmarked(each), texts)) as [string, string];
      expect(options.ignoreCase ? inCapitals(rest) : rest).toBe(options.ignoreCase ? inCapitals(others) : others);
    }
    // What is stored in another way is not marked, so its lines are named.
    const stored = rows.flatMap(({ left, right }) => (left && right && unmarked(left) !== unmarked(right) ? [right.number] : []));
    if (options.ignoreCase || options.ignoreSpaces) return;
    expect(inPieces?.lines ?? []).toEqual(stored);
    // So is the first letter of them that is, and it is there.
    if (!inPieces) return;
    expect(inPieces.letter).not.toBe('');
    expect(newer[inPieces.lines[0]! - 1]!.normalize('NFD')).toContain(inPieces.letter.normalize('NFD'));
  },
});
