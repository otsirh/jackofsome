import { alphabetOf, BLANK, BLANK_OR_UNSEEN, composed, hasDouble, kindOf, lookOf, UNSEEN, type Kind } from '@jackofsome/kit';
import { diffArrays } from 'diff';

export interface CompareOptions {
  ignoreCase: boolean;
  /** Spaces do not count, not even whether there are any. They still show where a word ends. */
  ignoreSpaces: boolean;
}

export interface Part {
  text: string;
  changed: boolean;
  /** It has one of the odd characters of its line in it. */
  odd?: boolean;
}

/** A character in a marked part that nobody can see, or that is taken for another one, and what it is. */
export interface Odd {
  character: string;
  kind: Kind;
}

export interface Line {
  /** One-based line number. */
  number: number;
  parts: Part[];
  /** Each of them once. */
  odd?: Odd[];
}

export interface Row {
  kind: 'same' | 'changed' | 'added' | 'removed';
  left: Line | null;
  right: Line | null;
}

export interface Comparison {
  rows: Row[];
  added: number;
  removed: number;
  changed: number;
  /**
   * Lines with a letter that is stored differently in the two versions, by their numbers in the new one, and the first such
   * letter: in one piece or in several, or as one of two characters that Unicode calls the same. To a reader it is the same
   * letter, so it is not marked, but to a program it is not.
   */
  inPieces: { letter: string; lines: number[] } | null;
}

/**
 * Null when the texts are so large and different that comparing would freeze
 * the page. Time that runs out later costs only detail: the lines that changed
 * are still found, but no longer matched up or compared word by word.
 */
export function compare(left: string, right: string, options: CompareOptions, timeout = TIMEOUT): Comparison | null {
  const time = timeFor(timeout);
  const [a, b] = [splitLines(left), splitLines(right)];
  const same = linesInCommon(a, b, options, time, timeout);
  if (!same) return null;
  const rows: Row[] = [];
  addRows(rows, a, b, same, 0, 0, options, time);
  return summary(rows, rows, options);
}

/** Milliseconds. */
const TIMEOUT = 2000;

const timeFor = (timeout: number): Time => ({
  deadline: performance.now() + timeout, dictionary: segmenter ? timeout / 4 : 0, known: new Map(),
  commonLook: remembered((look) => loose(look).replace(/\p{M}/gu, '')), areSameWords: remembered(areSameWords),
});

/** The places of the lines that are in both texts. Nothing if the time runs out. */
function linesInCommon(a: string[], b: string[], options: CompareOptions, time: Time, timeout: number): [number, number][] | undefined {
  const keys = (lines: string[]) => lines.map((line) => normalize(line, options));
  const sought = (lines: string[]) => keys(lines).map((key, index): Sought => ({ key, counts: lines[index]! }));
  return options.ignoreCase
    ? inCommonIf(sought(a), sought(b), remembered(loose), timeout, options, time)
    : inCommon(keys(a), keys(b), timeout);
}

/** Rows are added one at a time throughout: a block can have more lines than a call takes arguments. */
function addRows(
  rows: Row[], a: string[], b: string[], same: [number, number][], startA: number, startB: number, options: CompareOptions, time: Time,
): void {
  let i = 0;
  let j = 0;
  for (const [sameA, sameB] of [...same, [a.length, b.length] as const]) {
    if (sameA > i || sameB > j) alignBlock(rows, a.slice(i, sameA), b.slice(j, sameB), startA + i, startB + j, options, time);
    if (sameA < a.length) rows.push({ kind: 'same', left: plain(a[sameA]!, startA + sameA), right: plain(b[sameB]!, startB + sameB) });
    i = sameA + 1;
    j = sameB + 1;
  }
}

/** `looked` are the rows in which something can be stored in another way though it looks the same. */
function summary(rows: Row[], looked: Row[], options: CompareOptions): Comparison {
  const counts = { same: 0, changed: 0, added: 0, removed: 0 };
  for (const row of rows) counts[row.kind]++;
  return { rows, added: counts.added, removed: counts.removed, changed: counts.changed, inPieces: findPieces(looked, options) };
}

/** Characters in both texts together. With less than this all of it takes a moment, and with more a browser would seem to hang. */
export const LARGE = 6_000_000;
/** So many lines are looked at around a difference, and more if the texts do not come together again in them. */
const AROUND = 1000;
/** They have come together again where so many lines in a row are the same. */
const TOGETHER = 10;
/** Milliseconds for two large texts. Meanwhile the page goes on, but nobody waits for ever. */
const PATIENCE = 20_000;
/** With more rows there may be no memory left, and then the browser closes the tab. */
const MOST_ROWS = 10_000_000;

/**
 * The same for two large texts, in steps between which the page can have its turn. Most of such texts is the same in both, and
 * that is passed over without a look at its lines. Only around a difference the lines are compared like those of other texts.
 */
export function* compareLarge(left: string, right: string, options: CompareOptions): Generator<undefined, Comparison | null> {
  const began = performance.now();
  const rows: Row[] = [];
  const looked: Row[] = [];
  /** Where the rest begins in each text, and how many lines are before it. */
  let [atLeft, atRight, lineLeft, lineRight] = [0, 0, 0, 0];
  for (;;) {
    const end = atLeft + linesAlike(left, atLeft, right, atRight);
    for (const start of lineStarts(left, atLeft, end)) {
      rows.push(new SameRow(left, start, ++lineLeft, ++lineRight));
      if (rows.length > MOST_ROWS) return null;
      if (rows.length % AT_ONCE === 0) yield;
    }
    atRight += end - atLeft;
    atLeft = end;
    if (atLeft === left.length && atRight === right.length) {
      for (const row of looked) {
        if (row.left) row.left = shortened(row.left);
        if (row.right) row.right = shortened(row.right);
      }
      return summary(rows, looked, options);
    }

    for (let most = AROUND; ; most *= 4) {
      yield;
      const spent = performance.now() - began;
      if (spent > PATIENCE) return null;
      const time = timeFor(spent > PATIENCE / 2 ? 0 : TIMEOUT);
      const [endLeft, endRight] = [afterLines(left, atLeft, most), afterLines(right, atRight, most)];
      const isRest = endLeft === left.length && endRight === right.length;
      let [a, b] = [splitLines(left.slice(atLeft, endLeft)), splitLines(right.slice(atRight, endRight))];
      let same = linesInCommon(a, b, options, time, TIMEOUT);
      if (!same) return null;
      if (!isRest) {
        same = same.slice(0, reliable(same));
        if (same.length === 0) continue;
        const [lastA, lastB] = same.at(-1)!;
        [a, b] = [a.slice(0, lastA + 1), b.slice(0, lastB + 1)];
      }
      const from = rows.length;
      addRows(rows, a, b, same, lineLeft, lineRight, options, time);
      for (let index = from; index < rows.length; index++) looked.push(rows[index]!);
      if (rows.length > MOST_ROWS) return null;
      [atLeft, atRight] = isRest ? [endLeft, endRight] : [afterLines(left, atLeft, a.length), afterLines(right, atRight, b.length)];
      lineLeft += a.length;
      lineRight += b.length;
      break;
    }
  }
}

/** Rows that are made in a row, before the page has its turn. */
const AT_ONCE = 100_000;

/**
 * A line that is the same in both texts to the last character. There can be millions of them, and somebody sees a few. So it
 * knows only where it stands, and it is taken out of the text when it is asked for.
 */
class SameRow implements Row {
  private readonly text: string;
  private readonly start: number;
  private readonly inLeft: number;
  private readonly inRight: number;

  constructor(text: string, start: number, inLeft: number, inRight: number) {
    this.text = text;
    this.start = start;
    this.inLeft = inLeft;
    this.inRight = inRight;
  }
  get kind() {
    return 'same' as const;
  }
  get left(): Line {
    return shortened(plain(this.line, this.inLeft - 1));
  }
  get right(): Line {
    return shortened(plain(this.line, this.inRight - 1));
  }
  /** Two rows are compared by what they are written out as, and all of the text is not part of this one. */
  toJSON(): Row {
    return { kind: this.kind, left: this.left, right: this.right };
  }
  private get line(): string {
    LINE_END.lastIndex = this.start;
    return this.text.slice(this.start, LINE_END.exec(this.text)?.index);
  }
}

const LINE_END = /\r\n?|\n/g;

/** Of a line in a large text no more is shown than about this, because there can be hundreds of such lines beside each other. */
const MOST_IN_ROW = 10_000;
/** So much is shown of what is the same on each side of a change, and of a change ten times as much at each end. */
const BESIDE = 200;

/** A line with "…" for what is left out of it, if it is long. Every change is still there, for as long as there is room. */
function shortened(line: Line): Line {
  if (line.parts.reduce((length, { text }) => length + text.length, 0) <= MOST_IN_ROW) return line;
  const last = line.parts.length - 1;
  const parts: Part[] = [];
  let room = MOST_IN_ROW;
  for (const [index, part] of line.parts.entries()) {
    // What is the same is of interest only beside a change. Where nothing has changed, that is the beginning of the line.
    const [head, tail] = part.changed ? [10 * BESIDE, 10 * BESIDE] : last === 0 ? [room, 0] : [index === 0 ? 0 : BESIDE, index === last ? 0 : BESIDE];
    const { length } = part.text;
    // Half of an emoji is no character.
    const text = length <= head + tail ? part.text
      : `${part.text.slice(0, head).replace(/[\ud800-\udbff]$/, '')}…${part.text.slice(length - tail).replace(/^[\udc00-\udfff]/, '')}`;
    parts.push({ ...part, text });
    room -= text.length;
    if (room <= 0) {
      if (index < last) parts.push({ text: '…', changed: false });
      break;
    }
  }
  return { ...line, parts };
}

/** Where the next so many lines end, or the text. */
function afterLines(text: string, start: number, count: number): number {
  LINE_END.lastIndex = start;
  for (let line = 0; line < count; line++) if (!LINE_END.exec(text)) return text.length;
  return LINE_END.lastIndex;
}

/** Where the lines begin from one place to another. Like `splitLines()`, it finds none after the last line end. */
function* lineStarts(text: string, start: number, end: number): Generator<number> {
  while (start < end) {
    yield start;
    start = afterLines(text, start, 1);
  }
}

/** How many characters are the same from two places on, in whole lines. */
function linesAlike(one: string, i: number, other: string, j: number): number {
  const most = Math.min(one.length - i, other.length - j);
  const areSame = (from: number, to: number) => one.slice(i + from, i + to) === other.slice(j + from, j + to);
  let same = 0;
  // Twice as many each time, from a power of two on: the next difference can be in the next line, or behind hundreds of megabytes.
  let step = 1024;
  while (same < most && areSame(same, Math.min(same + step, most))) {
    same = Math.min(same + step, most);
    step *= 2;
  }
  if (same === most && one.length - i === other.length - j) return same;
  for (; step >= 1; step = Math.floor(step / 2)) if (same + step <= most && areSame(same, same + step)) same += step;
  return Math.max(0, one.slice(i, i + same).lastIndexOf('\n') + 1);
}

/** How many of these pairs stay, whatever comes after them: up to the last place where the texts have been together for a while. */
function reliable(same: [number, number][]): number {
  for (let end = same.length; end >= TOGETHER; end--) {
    const [[fromA, fromB], [toA, toB]] = [same[end - TOGETHER]!, same[end - 1]!];
    if (toA - fromA === TOGETHER - 1 && toB - fromB === TOGETHER - 1) return end;
  }
  return 0;
}

/** What a comparison may still spend, and what it has worked out already. */
interface Time {
  /** When to stop looking for detail. */
  deadline: number;
  /** Milliseconds left for finding words in the browser's dictionary, which can take a hundred times as long as finding spaces. */
  dictionary: number;
  /** What counts in a word, a sign or a letter. The same ones come again and again. */
  known: Map<string, Pick<Piece, 'key' | 'look'>>;
  /** What the looks of all words that can be the same have in common. A Greek letter can look like a Latin one, so no accent is left. */
  commonLook: (look: string) => string;
  /** `areSameWords()`, which works out each answer once here. */
  areSameWords: (pair: string) => boolean;
}

function splitLines(text: string): string[] {
  const lines = text.split(/\r\n|\r|\n/);
  // A final line break ends the last line; it does not start another.
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** U+200B is a space without any width. Some texts in Thai, Khmer or Burmese have it between the words. */
const SPACES = /[\s\u200B]+/g;

/**
 * What counts in a text. In a line this has to be what counts in its words, put together, or the line would be called
 * changed without a word to show for it.
 */
const normalize = (text: string, options: CompareOptions): string => counted(composed(text), options);

/** The same, but a letter in one piece is not yet the same as one in several. */
function counted(text: string, { ignoreCase, ignoreSpaces }: CompareOptions): string {
  let result = text;
  if (ignoreCase) result = small(result);
  if (ignoreSpaces) result = result.replace(SPACES, '');
  return result;
}

/** Σ becomes ς at the end of a word and σ elsewhere, which can be another letter for the word alone than in its line. */
const small = (text: string): string => text.toLowerCase().replaceAll('ς', 'σ');

/**
 * What counts in the look of a text. Texts that are the same have to look the same as well. Where case does not count, all of
 * them are looked at in capitals: В looks like B, but в does not look like b.
 */
function look(text: string, options: CompareOptions, capitals = (text: string) => text.toUpperCase()): string {
  return counted(lookOf(options.ignoreCase ? capitals(counted(text, options)) : text), options);
}

/**
 * Whether two texts, each in one or more pieces, are the same but for their capitals. Small letters alone do not tell: the capitals
 * of ß are SS, those of i and ı are İ and I in Turkish, and in Greek the accents go.
 */
function areSame(one: string[], other: string[], options: CompareOptions, { areSameWords }: Time): boolean {
  const [all, others] = [one.join(''), other.join('')];
  // Neither have all the words of two huge lines. So there a capital is like its small letter, and nothing else is looked at.
  if (all.length + others.length > LARGE) return normalize(all, options) === normalize(others, options);
  const cut = (pieces: string[]): string[] =>
    pieces.map((text) => normalize(settleAccents(text), { ...options, ignoreCase: false })).join('').match(/[\p{L}\p{M}]+|[^\p{L}\p{M}]+/gu) ?? [];
  const [words, otherWords] = [cut(one), cut(other)];
  return words.length === otherWords.length
    && words.every((word, place) => word === otherWords[place] || areSameWords(`${word}\n${otherWords[place]}`));
}

/** The same for two words with a line break between them. It takes both to tell: SS is like ß and like ss, but ss is not like ß. */
function areSameWords(pair: string): boolean {
  // The one capital that ß has stands for it wherever SS does.
  const [one, other] = pair.replaceAll('ẞ', 'ß').split('\n') as [string, string];
  if (small(one) === small(other)) return true;
  if (one === one.toLowerCase() && other === other.toLowerCase()) return false;

  const read = (word: string) => ({
    // Where a letter is several in capitals, there is nothing in the places of the others.
    letters: withAccents(word).flatMap((letter) => [letter, ...withAccents(letter.toUpperCase()).slice(1).fill('')]),
    capitals: inCapitals(word).map(withAccents),
  });
  const [a, b] = [read(one), read(other)];
  // Behind the first of several, the others can be small as well: ﬁ is FI or Fi.
  const isCapitalOf = ({ letters, capitals }: typeof a, letter: string, place: number) =>
    capitals.some((all) => letter === all[place] || (letters[place] === '' && letter === small(all[place] ?? '')));
  return a.letters.length === b.letters.length && a.letters.every((letter, place) => {
    const beside = b.letters[place]!;
    return small(letter) === small(beside) || isCapitalOf(b, letter, place) || isCapitalOf(a, beside, place);
  });
}

/** The letters of a word, each with its accents. */
const withAccents = (word: string): string[] => word.match(/[^]\p{M}*/gu) ?? [];

/**
 * A word in capitals, in all the ways to write it. In Turkish i keeps its dot. In Greek the accents go, and some then put two dots
 * on a letter that could be read together with the one before it: Μάιος is ΜΑΪΟΣ or ΜΑΙΟΣ. For և Unicode has only the older of
 * two ways.
 */
function inCapitals(word: string): string[] {
  // Firefox has no Greek for `toLocaleUpperCase()`.
  const inGreek = (text: string) =>
    text.toUpperCase().normalize('NFD').replace(/([\u0370-\u03FF]\u0308?)[\u0300-\u0304\u0306\u0311\u0313\u0314\u0342]+/g, '$1');
  const withDots = word.normalize('NFD').replace(TWO_DOTS, '$1\u0308');
  return [word.toUpperCase(), word.toLocaleUpperCase('tr'), inGreek(word), inGreek(withDots), word.replaceAll('և', 'ԵՎ').toUpperCase()].map(composed);
}

/** The Greek ι or υ that needs two dots once the vowel before it has lost its accent, if neither has them already. */
const TWO_DOTS = /([αεηιουωΑΕΗΙΟΥΩ][\u0304\u0306\u0313\u0314]*[\u0300-\u0303\u0311\u0342]\u0345?[ιυΙΥ])(?!\u0308)/g;

/** What a text in small letters has in common with all that can be the same: its capitals, without what some ways leave out. */
const loose = (text: string): string =>
  text.toUpperCase().normalize('NFD').replace(/(I\p{M}*?)\u0307+|([\u0370-\u03FF])\p{M}+/gu, '$1$2').replaceAll('ԵՎ', 'ԵՒ');

/** Greek letters in a row, with their accents. */
const GREEK = /[\u0370-\u03FF\u1F00-\u1FFF][\u0300-\u03FF\u1F00-\u1FFF]*/g;
const SMALL_GREEK = /(?=\p{sc=Grek})\p{Ll}/u;
/** The Greek capitals of letters that can have an accent. */
const WITHOUT_ACCENT = /[ΑΕΗΙΟΡΥΩΪΫ]/g;

/**
 * Makes those Greek capitals of a line small that cannot have lost an accent, because their word has small letters: Αλλα is not
 * Άλλα. A word of one letter goes with the next word: many sentences begin with Η, which is "the", and ή is "or".
 */
function settleAccents(line: string): string {
  if (line.search(WITHOUT_ACCENT) < 0 || !SMALL_GREEK.test(line)) return line;
  const words = line.match(GREEK)!;
  let isSmall = true;
  for (let place = words.length - 1; place >= 0; place--) {
    const word = words[place]!;
    const hasSmall = SMALL_GREEK.test(word);
    if (hasSmall || word.length > 1) isSmall = hasSmall;
    if (isSmall) words[place] = word.replace(WITHOUT_ACCENT, small);
  }
  let place = 0;
  return line.replace(GREEK, () => words[place++]!);
}

/** What two lists have in common, in its order, by the places in both. Nothing if the time runs out. */
function inCommon<Item>(a: Item[], b: Item[], timeout: number, comparator?: (one: Item, other: Item) => boolean): [number, number][] | undefined {
  const changes = diffArrays(a, b, { timeout, comparator });
  if (!changes) return undefined;
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  for (const { value, removed, added } of changes) {
    if (!removed && !added) value.forEach((_, index) => pairs.push([i + index, j + index]));
    if (!added) i += value.length;
    if (!removed) j += value.length;
  }
  return pairs;
}

/** A line or a word that is looked for in the other text. */
interface Sought {
  /** Two with an equal one are the same. */
  key: string;
  /** The text as it is compared, for asking about two with different ones. */
  counts: string;
}

/**
 * The same where case does not count, and it has to be asked about two texts whether they are the same. diffArrays() would then
 * compare each with all the others, which can take minutes. So it gets only those that have one in the other list.
 */
function inCommonIf(
  a: Sought[], b: Sought[], common: (key: string) => string, timeout: number, options: CompareOptions, time: Time,
): [number, number][] | undefined {
  // In most texts no two with different keys could be the same, and there is nothing to ask.
  const keys = new Set([...a, ...b].map(({ key }) => key));
  if (new Set(Array.from(keys, common)).size === keys.size) return inCommon(a.map(({ key }) => key), b.map(({ key }) => key), timeout);

  const deadline = performance.now() + timeout;
  /** The texts of `b` with their keys, by what they have in common with all that can be the same. */
  const groups = new Map<string, Map<string, string>>();
  for (const { key, counts } of b) groups.set(common(key), (groups.get(common(key)) ?? new Map<string, string>()).set(counts, key));
  const groupOf = ({ key }: Sought) => groups.get(common(key));
  const [groupsA, groupsB] = [a.map(groupOf), b.map(groupOf)];
  /** For each text of `a`, those of `b` that are the same. */
  const same = new Map<string, Set<string>>();
  let asked = 0;
  for (const [place, { key, counts }] of a.entries()) {
    const group = groupsA[place];
    if (!group || same.has(counts)) continue;
    // One question for each is always in time. There are many more only where the same is written in a great many ways.
    if (asked > a.length && performance.now() > deadline) return undefined;
    asked += group.size;
    same.set(counts, new Set(Array.from(group.keys()).filter((other) => key === group.get(other) || areSame([counts], [other], options, time))));
  }
  const found = new Set(Array.from(same.values()).flatMap((texts) => Array.from(texts)));
  const placesA = Array.from(a.keys()).filter((place) => same.get(a[place]!.counts)?.size);
  const placesB = Array.from(b.keys()).filter((place) => found.has(b[place]!.counts));
  // Most of those that are compared have nothing in common, which their groups tell at once.
  const areAlike = (i: number, j: number) => groupsA[i] === groupsB[j] && same.get(a[i]!.counts)!.has(b[j]!.counts);
  return inCommon(placesA, placesB, timeout, areAlike)?.map(([i, j]) => [placesA[i]!, placesB[j]!]);
}

function plain(text: string, index: number, changed = false): Line {
  return { number: index + 1, parts: [{ text, changed }] };
}

/** Lines sharing less than this are shown as one removed and one added, not as an edit. */
const SIMILAR = 0.4;
/** Above this many line pairs, matching by similarity costs more than it helps. */
const MAX_PAIRS = 10_000;

/** Adds the rows of a changed block, pairing up the lines that are edits of each other and keeping their order. */
function alignBlock(
  rows: Row[], a: string[], b: string[], startA: number, startB: number, options: CompareOptions, time: Time,
): void {
  let i = 0;
  let j = 0;
  for (const [pairA, pairB] of [...pairUp(a, b, options, time), [a.length, b.length] as const]) {
    for (; i < pairA; i++) rows.push({ kind: 'removed', left: plain(a[i]!, startA + i), right: null });
    for (; j < pairB; j++) rows.push({ kind: 'added', left: null, right: plain(b[j]!, startB + j) });
    if (i === a.length && j === b.length) break;
    const [left, right] = compareWords(a[i]!, b[j]!, options, time);
    // Two lines can be different and all their words the same: without the spaces, a Greek letter depends on the word before.
    const kind = [left, right].some(({ parts }) => parts.some(({ changed }) => changed)) ? 'changed' : 'same';
    rows.push({ kind, left: { number: startA + i + 1, ...left }, right: { number: startB + j + 1, ...right } });
    i++;
    j++;
  }
}

/** The lines that are edits of each other, in their order. */
function pairUp(a: string[], b: string[], options: CompareOptions, time: Time): [number, number][] {
  // Two huge lines by themselves are two versions of one file, as a rule. To find out whether they are would take all the time.
  if (a.length === 1 && b.length === 1 && a[0]!.length + b[0]!.length > LARGE) return [[0, 0]];
  // None where lines were only added or only removed.
  if (a.length === 0 || b.length === 0 || performance.now() >= time.deadline) return [];
  if (a.length * b.length <= MAX_PAIRS) return bestPairs(a, b, options, time);

  // So many cannot be compared each with all the others. But the ones that look the same are found as quickly as equal ones,
  // and a whole text can have another kind of space in it. Between them there may be few enough again.
  const looks = (lines: string[]) => readAll(lines, (line) => look(line, options, loose).replace(/\s+/g, ' ').trim(), time);
  const [looksA, looksB] = [looks(a), looks(b)];
  if (!looksA || !looksB) return [];
  const inBoth = (lines: string[], others: string[]) => {
    const known = new Set(others);
    return Array.from(lines.keys()).filter((index) => known.has(lines[index]!));
  };
  const [placesA, placesB] = [inBoth(looksA, looksB), inBoth(looksB, looksA)];
  const rest = time.deadline - performance.now();
  const alike = inCommon(placesA.map((index) => looksA[index]!), placesB.map((index) => looksB[index]!), rest) ?? [];
  if (alike.length === 0) return [];

  const pairs: [number, number][] = [];
  let fromA = 0;
  let fromB = 0;
  for (const [toA, toB] of [...alike.map(([i, j]) => [placesA[i]!, placesB[j]!] as const), [a.length, b.length] as const]) {
    for (const [pairA, pairB] of pairUp(a.slice(fromA, toA), b.slice(fromB, toB), options, time)) pairs.push([fromA + pairA, fromB + pairB]);
    if (toA < a.length) pairs.push([toA, toB]);
    fromA = toA + 1;
    fromB = toB + 1;
  }
  return pairs;
}

/** What a function finds in each of the lines, or nothing if the time is up before all of them are read. */
function readAll<Found>(lines: string[], read: (line: string) => Found, { deadline }: Time): Found[] | undefined {
  const all: Found[] = [];
  for (const line of lines) {
    if (performance.now() >= deadline) return undefined;
    all.push(read(line));
  }
  return all;
}

/** The in-order pairing with the highest total similarity. */
function bestPairs(a: string[], b: string[], options: CompareOptions, time: Time): [number, number][] {
  // All the words of a huge line have no room in memory. Its beginning tells as much.
  const [partsA, partsB] = [a, b].map((lines) => lines.map((line) => (line.length > LARGE ? line.slice(0, 100_000) : line))) as [string[], string[]];
  const koreanA = partsA.map((line) => KOREAN.test(line));
  const koreanB = partsB.map((line) => KOREAN.test(line));
  const compareAll = (cut?: Cut) => {
    const words = (line: string) => {
      // The other spaces are needed here, to tell the words apart.
      const joined = cut && options.ignoreSpaces ? line.replace(SPACED, '$1') : line;
      return wordCounts(look(joined, { ...options, ignoreSpaces: false }, loose), cut);
    };
    const [wordsA, wordsB] = [readAll(partsA, words, time), readAll(partsB, words, time)];
    return wordsA && wordsB && similarities(wordsA, wordsB);
  };
  // Where one of two lines is Korean, both are cut at spaces, and where neither is, into pairs of letters. Only a text in
  // several languages needs both ways.
  const spaced = koreanA.includes(true) || koreanB.includes(true) ? compareAll() : null;
  const unspaced = koreanA.includes(false) && koreanB.includes(false) ? compareAll(letterPairs) : null;
  if (spaced === undefined || unspaced === undefined) return [];
  const width = b.length + 1;
  const score = new Float64Array((a.length + 1) * width);
  const similar = new Float64Array(a.length * b.length);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const likeness = (koreanA[i] || koreanB[j] ? spaced : unspaced)![i * b.length + j]!;
      similar[i * b.length + j] = likeness;
      const paired = likeness >= SIMILAR ? likeness + score[(i + 1) * width + j + 1]! : 0;
      score[i * width + j] = Math.max(paired, score[(i + 1) * width + j]!, score[i * width + j + 1]!);
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const best = score[i * width + j]!;
    if (best === 0) break;
    const likeness = similar[i * b.length + j]!;
    if (likeness >= SIMILAR && best === likeness + score[(i + 1) * width + j + 1]!) pairs.push([i++, j++]);
    else if (best === score[(i + 1) * width + j]!) i++;
    else j++;
  }
  return pairs;
}

interface WordCounts {
  counts: Map<string, number>;
  total: number;
}

function wordCounts(line: string, cut?: Cut): WordCounts {
  const counts = new Map<string, number>();
  let total = 0;
  for (const token of tokenize(line, cut)) {
    if (token.trim() === '') continue;
    counts.set(token, (counts.get(token) ?? 0) + token.length);
    total += token.length;
  }
  return { counts, total };
}

/**
 * For each line of `a` with each line of `b`, 0 to 1: the share of their characters that are in words they have in common.
 * Every word is looked up once for all the lines of `b`. Where many lines have changed together, looking it up in one line
 * after the other would take most of the time, above all without spaces, where a line has about as many words as letters.
 * Two lines that both look empty are just alike enough.
 */
function similarities(a: WordCounts[], b: WordCounts[]): Float64Array {
  const places = new Map<string, { line: number; length: number }[]>();
  b.forEach(({ counts }, line) => counts.forEach((length, word) => {
    const found = places.get(word);
    if (found) found.push({ line, length });
    else places.set(word, [{ line, length }]);
  }));
  const shared = new Float64Array(a.length * b.length);
  a.forEach(({ counts }, line) => counts.forEach((length, word) => {
    for (const place of places.get(word) ?? []) shared[line * b.length + place.line]! += Math.min(length, place.length);
  }));
  return shared.map((length, index) => {
    const total = a[Math.floor(index / b.length)]!.total + b[index % b.length]!.total;
    return total === 0 ? SIMILAR : (2 * length) / total;
  });
}

const WORD = String.raw`[\p{L}\p{M}\p{N}_\u200D]+`;
/** All that belongs to the character before it: the next part of an emoji, accents, vowel signs, a skin tone. */
const ATTACHED = String.raw`(?:\u200D\p{Extended_Pictographic}|[\p{M}\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])*`;
/** Words in any alphabet, runs of spaces, and single other characters. */
const TOKENS = new RegExp([
  // The other joiner divides Persian words, but with a vowel sign after it, it is inside a letter.
  String.raw`${WORD}(?:\u200C(?=\p{M})${WORD})*`,
  // Some that count as spaces have no width. Each of them is a sign of its own, like any that nobody can see.
  String.raw`[^\S\f\v\u2028\u2029\uFEFF]+`,
  String.raw`(?:\p{Regional_Indicator}{2}|[^])${ATTACHED}`,
].join('|'), 'gu');
/** Any single character. The three parts of a Korean one can be characters of their own. Nothing is written on what nobody can see. */
const CHARACTER = new RegExp(
  String.raw`${UNSEEN}|(?:(?:[\u1100-\u1112][\u1161-\u1175]|[\uAC00-\uD7A3])[\u11A8-\u11C2]?|\p{Regional_Indicator}{2}|[^])${ATTACHED}`, 'gu',
);

/**
 * The letters of the languages that put no spaces between words: Chinese, Japanese, Thai, Lao, Khmer and Burmese.
 * Those given by number are Japanese too, though Unicode counts them to no script.
 */
const UNSPACED = String.raw`\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\u3006\u30FC\uFF70\uFF9E\uFF9F\p{sc=Thai}\p{sc=Laoo}\p{sc=Khmr}\p{sc=Mymr}`;
/** Such letters in a row, with everything attached to them. A vowel sign cannot begin it: it stays on what it is written on. */
const RUN = new RegExp(String.raw`((?=\p{L})[${UNSPACED}][${UNSPACED}\p{M}\u200C\u200D]*)`, 'u');

/** Such a letter and the spaces after it, which need not be the end of a word. Two of the Khmer ones cannot be seen, and can stand anywhere. */
const SPACED = new RegExp(String.raw`(?!${UNSEEN})([${UNSPACED}])[\s\u200B]+`, 'gu');

/**
 * Korean has spaces, also around words written with Chinese characters. A line may have only such words in one version
 * and Korean letters in the other, so one Korean line is enough for both to be cut at spaces only. Four of the letters
 * cannot be seen, and people put them into texts in any language.
 */
const KOREAN = new RegExp(String.raw`(?=\p{sc=Hang})(?!${UNSEEN})`, 'u');
/** A text as far as the last character in it that can be seen. */
const UP_TO_SEEN = new RegExp(`^[^]*(?!${UNSEEN})[^]`, 'u');

/** Divides letters that have no spaces between the words. */
type Cut = (run: string) => string[];

/** Cuts a line into words, spaces and other characters. Without `cut`, words end only at the last two. */
function tokenize(line: string, cut?: Cut): string[] {
  // Of the letters for `cut`, the Thai ones come first in Unicode. Most other alphabets come before them, and not
  // splitting their lines saves a sixth of the time.
  if (!cut || !/[\u0E00-\uFFFF]/.test(line)) return line.match(TOKENS) ?? [];
  // Every second part is a run.
  return line.split(RUN).flatMap((part, index) => (index % 2 === 1 ? cut(part) : part.match(TOKENS) ?? []));
}

/** A letter with all that is written around it: vowels before and after it, accents, letters under it. */
const LETTER = /[\u0E40-\u0E44\u0EC0-\u0EC4]*.(?:[\u1039\u17D2]\p{L}|[\p{M}\p{Grapheme_Extend}\u200D\u0E30\u0E32\u0E33\u0E45\u0EB0\u0EB2\u0EB3\u0EBD])*/gu;
const letters = (run: string): string[] => run.match(LETTER) ?? [];
/** Cuts a line into everything that a reader sees as one character. */
const characters = (line: string): string[] =>
  line.split(RUN).flatMap((part, index) => (index % 2 === 1 ? letters(part) : part.match(CHARACTER) ?? []));

/**
 * Every two neighboring letters, to tell how alike two lines are. Single letters are the same in any two texts, and with
 * words from a dictionary the lines would be matched differently in every browser. The spaces are for a run of one letter.
 */
function letterPairs(run: string): string[] {
  const all = [' ', ...letters(run), ' '];
  return all.slice(1).map((letter, index) => all[index]! + letter);
}

/** The language given makes no difference: browsers choose the dictionary by the letters. */
const segmenter = Intl.Segmenter ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;
/** In letters. What comes back longer is no word, but text the browser has no dictionary for. */
const LONGEST_WORD = 12;

function words(run: string, time: Time): string[] {
  const began = performance.now();
  const starts = new Set(Array.from(segmenter!.segment(run), ({ index }) => index));
  const found: string[][] = [];
  let at = 0;
  for (const letter of letters(run)) {
    if (starts.has(at)) found.push([letter]);
    else found.at(-1)!.push(letter);
    at += letter.length;
  }
  time.dictionary -= performance.now() - began;
  return found.flatMap((word) => (word.length > LONGEST_WORD ? word : word.join('')));
}

/** In characters. Firefox takes a third of a second to find the words in so much Thai. */
const LONGEST_LINE = 10_000;

/** A word, a space or a sign of a line, or a single character of these. */
interface Piece extends Part {
  /** The text as it is compared, which is as long. */
  counts: string;
  /** What counts in it. */
  key: string;
  /** What counts in how it looks. Nothing if nobody can see it. */
  look: string;
  /** What is odd in it. */
  named?: Odd[];
  /** Its characters, where they are not all marked alike. */
  letters?: Piece[];
}

function toPieces(text: string, counts: string, cut: (text: string) => string[], options: CompareOptions, { known }: Time): Piece[] {
  const isAsWritten = text === counts;
  let end = 0;
  return cut(counts).map((piece) => {
    let about = known.get(piece);
    if (!about) known.set(piece, (about = { key: normalize(piece, options), look: look(piece, options) }));
    // There can be a million of them. Each field by itself is quicker than `...about`.
    return { text: isAsWritten ? piece : text.slice(end, (end += piece.length)), counts: piece, key: about.key, look: about.look, changed: false };
  });
}

/** A line that is marked from its start to its end. */
const markedWhole = (line: string): Omit<Line, 'number'> =>
  toLine(line, line === '' ? [] : [{ text: line, counts: line, key: line, look: line, changed: true }]);

function compareWords(left: string, right: string, options: CompareOptions, time: Time): [Omit<Line, 'number'>, Omit<Line, 'number'>] {
  if (left.length + right.length > LARGE) return compareMiddle(left, right, options, time);
  if (performance.now() >= time.deadline) return [markedWhole(left), markedWhole(right)];
  // Both lines are cut in the same way, or nothing in them would match.
  const korean = KOREAN.test(left) || KOREAN.test(right);
  const byWords = time.dictionary > 0 && Math.max(left.length, right.length) <= LONGEST_LINE;
  const cut = korean ? undefined : byWords ? (run: string) => words(run, time) : letters;
  const read = (line: string) => toPieces(line, options.ignoreCase ? settleAccents(line) : line, (text) => tokenize(text, cut), options, time);
  const a = read(left);
  const b = read(right);
  // Nothing is left of a space that does not count, and it takes no part.
  const wordsA = a.filter(({ key }) => key !== '');
  const wordsB = b.filter(({ key }) => key !== '');
  // Words that look the same belong together, also if they are not the same. If the spaces before and after a changed sum were
  // told apart here, the wrong ones could be taken for each other.
  const looks = (words: Piece[]) => words.map(({ look, key }) => look || key);
  const sought = (words: Piece[]) => words.map(({ look, key, counts }): Sought => ({ key: look || key, counts }));
  // Long lines with the same words in another order take time that grows with the square of their length.
  const rest = time.deadline - performance.now();
  const alike = rest <= 0 ? undefined : options.ignoreCase
    ? inCommonIf(sought(wordsA), sought(wordsB), time.commonLook, rest, options, time)
    : inCommon(looks(wordsA), looks(wordsB), rest);
  if (!alike) return [markedWhole(left), markedWhole(right)];

  // To a reader the words of such a line are the same, and only the spaces between them are not. A joiner in Persian is like a
  // narrow one, so what nobody can see has to be named here also where it belongs. Most lines have nothing of all that.
  const isSpacing = (ODD.test(left) || ODD.test(right)) && withoutSpaces(left) === withoutSpaces(right);
  let i = 0;
  let j = 0;
  for (const [alikeA, alikeB] of [...alike, [wordsA.length, wordsB.length] as const]) {
    if (alikeA > i || alikeB > j) markBlock(wordsA.slice(i, alikeA), wordsB.slice(j, alikeB), isSpacing, options, time);
    if (alikeA < wordsA.length) markAlike([wordsA[alikeA]!], [wordsB[alikeB]!], options, time);
    i = alikeA + 1;
    j = alikeB + 1;
  }
  return [toLine(left, a), toLine(right, b)];
}

/**
 * Of two huge lines, such as two JSONs as a program writes them, only what is between the first difference and the last one is
 * compared by words: an object for each word of hundreds of megabytes would close the tab. If that is huge too, all of it is marked.
 */
function compareMiddle(left: string, right: string, options: CompareOptions, time: Time): [Omit<Line, 'number'>, Omit<Line, 'number'>] {
  const shorter = Math.min(left.length, right.length);
  let before = 0;
  while (before < shorter && left.charCodeAt(before) === right.charCodeAt(before)) before++;
  let after = 0;
  while (after < shorter - before && left.charCodeAt(left.length - 1 - after) === right.charCodeAt(right.length - 1 - after)) after++;
  // A word stays in one piece, as in any other line, and so does an emoji. Without spaces a word may never end.
  const isInWord = (at: number) => /[\p{L}\p{M}\p{N}_]/u.test(left[at] ?? '');
  for (let most = 1000; most > 0 && before > 0 && isInWord(before - 1); most--) before--;
  for (let most = 1000; most > 0 && after > 0 && isInWord(left.length - after); most--) after--;
  if ((left.charCodeAt(before - 1) & 0xfc00) === 0xd800) before--;
  if (after > 0 && (left.charCodeAt(left.length - after) & 0xfc00) === 0xdc00) after--;

  const [one, other] = [left.slice(before, left.length - after), right.slice(before, right.length - after)];
  // To get here can take all the time there is. A moment for the words is left in any case, because as a rule there are only a few.
  const found = one.length + other.length > LARGE ? [markedWhole(one), markedWhole(other)] as const
    : compareWords(one, other, options, { ...time, deadline: Math.max(time.deadline, performance.now() + 200) });
  const same = (text: string): Part[] => (text === '' ? [] : [{ text, changed: false }]);
  const inLine = (line: string, { parts, ...named }: Omit<Line, 'number'>) =>
    ({ ...named, parts: [...same(line.slice(0, before)), ...parts, ...same(line.slice(line.length - after))] });
  return [inLine(left, found[0]), inLine(right, found[1])];
}

const withoutSpaces = (line: string) => lookOf(line).replace(/\s+/g, '');

/** Marks the words of a changed block. Of the text that looks the same at its start and at its end, only what differs. */
function markBlock(a: Piece[], b: Piece[], isSpacing: boolean, options: CompareOptions, time: Time): void {
  // Where case does not count, two texts can be the same and not look the same: SS and ß.
  if (options.ignoreCase && isSame(a, b, options, time)) return;
  const [startA, startB] = alikeIn(a, b).at(-1) ?? [0, 0];
  const [endA, endB] = alikeIn(a.slice(startA), b.slice(startB), true).at(-1) ?? [0, 0];
  markAlike(a.slice(0, startA), b.slice(0, startB), options, time);
  markAlike(a.slice(a.length - endA), b.slice(b.length - endB), options, time);
  const restA = a.slice(startA, a.length - endA);
  const restB = b.slice(startB, b.length - endB);
  markWhole(restA, restB, isSpacing);
  markWhole(restB, restA, isSpacing);
}

/**
 * How many pieces at the start of both, or at the end, make up texts that look the same: every place where a piece ends in
 * both. The same text can be cut in two ways: where spaces do not count, "1 000" is the same as "1000", there can be something
 * between two letters that nobody sees, and a dictionary goes by the words around, too.
 */
function alikeIn(a: Piece[], b: Piece[], atEnd = false): [number, number][] {
  const next = (pieces: Piece[], taken: number) => pieces.at(atEnd ? -1 - taken : taken)!.look;
  const first = (text: string, length: number) => (atEnd ? text.slice(-length) : text.slice(0, length));
  const rest = (text: string, length: number) => (atEnd ? text.slice(0, -length) : text.slice(length));
  const places: [number, number][] = [];
  let i = 0;
  let j = 0;
  // What is left of the pieces taken so far, without the text that is in both.
  let restA = '';
  let restB = '';
  for (;;) {
    while (restA === '' && i < a.length) restA = next(a, i++);
    while (restB === '' && j < b.length) restB = next(b, j++);
    const length = Math.min(restA.length, restB.length);
    if (length === 0 || first(restA, length) !== first(restB, length)) return places;
    restA = rest(restA, length);
    restB = rest(restB, length);
    // A piece ends in both.
    if (restA === restB) places.push([i, j]);
  }
}

const keyOf = (pieces: Piece[]) => pieces.map(({ key }) => key).join('');

function isSame(a: Piece[], b: Piece[], options: CompareOptions, time: Time): boolean {
  if (keyOf(a) === keyOf(b)) return true;
  return options.ignoreCase && areSame(a.map(({ counts }) => counts), b.map(({ counts }) => counts), options, time);
}

/** Marks what differs in two texts that look the same, character by character. */
function markAlike(a: Piece[], b: Piece[], options: CompareOptions, time: Time): void {
  if (isSame(a, b, options, time)) return;
  const cut = (pieces: Piece[]) => pieces.flatMap((piece) => (piece.letters = toPieces(piece.text, piece.counts, characters, options, time)));
  const [lettersA, lettersB] = [cut(a), cut(b)];
  let i = 0;
  let j = 0;
  // After the last character that can be seen there may be some that cannot.
  for (const [endA, endB] of [...alikeIn(lettersA, lettersB), [lettersA.length, lettersB.length] as const]) {
    // Those that cannot be seen stand before the one that they were found with, and that one may be the same in both.
    for (const isSeen of [true, false]) {
      const here = (letters: Piece[], from: number, to: number) => letters.slice(from, to).filter(({ look }) => (look !== '') === isSeen);
      const [one, other] = [here(lettersA, i, endA), here(lettersB, j, endB)];
      if (isSame(one, other, options, time)) continue;
      for (const [letters, others] of [[one, other], [other, one]] as const) {
        const like = others.map(({ text }) => text).join('');
        const oddLike = remembered((letter) => oddIn(letter, like));
        for (const letter of letters) {
          letter.changed = true;
          letter.named = isSeen ? oddLike(letter.text) : unseenIn(letter.text);
        }
      }
      // Both can have the same in another order, or one of them has it twice.
      const all = [...one, ...other];
      if (!all.some(({ named }) => named!.length > 0)) for (const letter of all) letter.named = unseenIn(letter.text);
    }
    i = endA;
    j = endB;
  }
}

/** Works out each answer once. A line can have the same character a hundred thousand times. */
function remembered<Answer>(answer: (text: string) => Answer): (text: string) => Answer {
  const answers = new Map<string, Answer>();
  return (text) => {
    if (!answers.has(text)) answers.set(text, answer(text));
    return answers.get(text)!;
  };
}

/** The characters that a text is made of, the accents apart from their letters. */
const partsOf = (text: string): string[] =>
  Array.from(composed(text)).flatMap((character) => (character.normalize('NFC') === character ? Array.from(character.normalize('NFD')) : character));

/**
 * What is odd about a character that looks the same as another one. To a reader it is one, but there can be more in it: accents,
 * or something invisible.
 */
function oddIn(letter: string, other: string): Odd[] {
  const others = new Set(partsOf(other));
  const whole = composed(letter);
  const isOne = Array.from(whole).length === 1;
  const odd = Array.from(new Set(partsOf(letter))).flatMap((part): Odd[] => {
    if (others.has(part)) return [];
    // An accent alone would tell a reader less than the letter that has it.
    const character = /\p{M}/u.test(part) && isOne ? whole : part;
    const kind = kindOf(character, other);
    return kind ? [{ character, kind }] : [];
  });
  // Of what can be seen, one is enough to say what the letter is.
  const seen = odd.find(({ kind }) => kind !== 'unseen');
  return odd.filter((one) => one === seen || one.kind === 'unseen');
}

/** All that nobody can see in a text. */
const unseenIn = (text: string): Odd[] =>
  Array.from(text).filter((character) => IS_UNSEEN.test(character)).map((character) => ({ character, kind: 'unseen' }));

/**
 * Marks words that only one of the lines has, and what is odd in them on its own: whoever sees another word looks no further.
 * `isSpacing`: the lines differ only in their spaces, and in what nobody can see.
 */
function markWhole(words: Piece[], others: Piece[], isSpacing: boolean): void {
  for (const word of words) word.changed = true;
  const isMixed = (text: string) => LATIN.test(text) && NOT_LATIN.test(text);
  const strange = words.filter(({ text }) => ODD.test(text) || isMixed(text));
  if (strange.length === 0) return;
  const [own, other] = [words, others].map((pieces) => pieces.map(({ text }) => text).join('')) as [string, string];
  const inOther = new Set(other);
  // A space that came or went together with words is a space like any.
  const isAboutSpaces = isSpacing || lookOf(own).trim() === '' || /\s/.test(lookOf(other));
  const astray = new Set(unseenIn(isSpacing ? own : own.replace(AT_HOME, '')).map(({ character }) => character));
  for (const word of strange) {
    const isAstray = isMixed(word.text) ? strangersIn(word.text) : () => false;
    const oddHere = remembered((letter) => partsOf(letter).flatMap((character): Odd[] => {
      const isOdd = IS_UNSEEN.test(character) ? astray.has(character) : SPACE.test(character) ? isAboutSpaces : isAstray(character);
      const kind = isOdd && !inOther.has(character) ? kindOf(character, '') : null;
      return kind ? [{ character, kind }] : [];
    }));
    word.letters = characters(word.text).map((text) => ({ text, counts: '', key: '', look: '', changed: true, named: oddHere(text) }));
  }
}

const LATIN = /\p{sc=Latn}/u;
const NOT_LATIN = /[\p{sc=Cyrl}\p{sc=Grek}\p{sc=Armn}]/u;
const SPACE = new RegExp(`^[${BLANK}]`, 'u');
const IS_UNSEEN = new RegExp(`^${UNSEEN}`, 'u');
/** What is empty, or has no look. */
const ODD = new RegExp(BLANK_OR_UNSEEN, 'u');

/** Letters that have the same form whatever stands beside them: those of Europe, Korea, China and Japan. */
const APART = String.raw`\p{sc=Latn}\p{sc=Cyrl}\p{sc=Grek}\p{sc=Armn}\p{sc=Hang}\p{sc=Hani}\p{sc=Hira}\p{sc=Kana}`;
/** Characters with something after them that nobody can see and that belongs there. */
const AT_HOME = new RegExp([
  // The flag of England is a black one with letters behind it, and a figure on a key is one with a frame around it.
  String.raw`\u{1F3F4}[\u{E0020}-\u{E007F}]+`, String.raw`[\d#*]\uFE0F\u20E3`,
  // What joins two pictures into one, or the letters of Persian and Hindi, or keeps them from it.
  String.raw`(?![${APART}]|${UNSEEN})[\p{L}\p{Extended_Pictographic}\p{Regional_Indicator}](?:(?!${UNSEEN})[\p{M}\p{Emoji_Modifier}])*\p{VS}?[\u200C\u200D]`,
  // What chooses one form of a picture, of a Chinese character or of a Mongolian letter.
  String.raw`[\p{Extended_Pictographic}\p{sc=Hani}\p{sc=Mong}]\p{VS}`,
].join('|'), 'gu');

/**
 * Tells which letters have got into a word in another alphabet, which has one that looks the same. A word is in the alphabet
 * that most of its letters have.
 */
function strangersIn(word: string): (letter: string) => boolean {
  const alphabets = Array.from(word, alphabetOf).filter((alphabet) => alphabet !== undefined);
  const main = [...new Set(alphabets)].find((one) => 2 * alphabets.filter((alphabet) => alphabet === one).length > alphabets.length);
  return (letter) => ![undefined, main].includes(alphabetOf(letter)) && hasDouble(letter);
}

/** Puts the pieces of a line together. Neighbors that are marked alike become one part. */
function toLine(line: string, words: Piece[]): Omit<Line, 'number'> {
  const parts: Part[] = [];
  const odd = new Map<string, Odd>();
  const pieces = words.flatMap((word) => word.letters ?? word);
  const isNamed = ({ named }: Piece) => named !== undefined && named.length > 0;
  let start = 0;
  let end = 0;
  pieces.forEach((piece, index) => {
    end += piece.text.length;
    for (const one of piece.named ?? []) if (!odd.has(one.character)) odd.set(one.character, one);
    const next = pieces[index + 1];
    if (next && next.changed === piece.changed && isNamed(next) === isNamed(piece)) return;
    const text = line.slice(start, end);
    // Of a mark on nothing but what nobody can see there would be nothing to see. So it always says what is there.
    const unseen = piece.changed && ALL_UNSEEN.test(text) ? unseenIn(text) : [];
    for (const one of unseen) if (!odd.has(one.character)) odd.set(one.character, one);
    parts.push({ text, changed: piece.changed, ...((isNamed(piece) || unseen.length > 0) && { odd: true }) });
    start = end;
  });
  return { parts, ...(odd.size > 0 && { odd: [...odd.values()] }) };
}

const ALL_UNSEEN = new RegExp(`^${UNSEEN}+$`, 'u');

/** Letters in a row, each of them in one piece. After the first piece come accents, or the parts of a Korean letter. */
const IN_ONE = /[^\p{M}\p{Cs}\u1161-\u1175\u11A8-\u11C2]+(?![\p{M}\u1161-\u1175\u11A8-\u11C2])/gu;

/** Finds the lines with a letter that is not marked, and yet is stored differently in the two versions. */
function findPieces(rows: Row[], options: CompareOptions): Comparison['inPieces'] {
  const unmarked = ({ parts }: Line) => parts.reduce((text, part) => (part.changed ? text : text + part.text), '');
  // Where case does not count, letters in one piece can be the same though they are written in another way. Those in several stay,
  // and İ is not one of them: in small letters it is an i with a dot of its own.
  const inOneWay = (text: string) => small(text).replace(/i\u0307+/g, 'i').replace(IN_ONE, (letters) => composed(loose(letters)));
  const pieces = (text: string) => counted(options.ignoreCase ? inOneWay(text) : text, options);
  const lines: number[] = [];
  let letter = '';
  for (const { left, right } of rows) {
    if (!left || !right) continue;
    const [one, other] = [unmarked(left), unmarked(right)];
    if (one === other || counted(one, options) === counted(other, options)) continue;
    if (options.ignoreCase && pieces(one) === pieces(other)) continue;
    lines.push(right.number);
    if (letter) continue;
    const [lettersOfOne, lettersOfOther] = [one, other].map((text) => characters(pieces(text))) as [string[], string[]];
    const place = lettersOfOther.findIndex((letter, index) => letter !== lettersOfOne[index]);
    const [ofOther = '', ofOne = ''] = [lettersOfOther[place], lettersOfOne[place]];
    // The one in several pieces, which has all its accents. What cannot be seen may come from behind a marked word, and has
    // moved up to the letter.
    letter = UP_TO_SEEN.exec(composed(ofOne.length > ofOther.length ? ofOne : ofOther))?.[0] ?? '';
  }
  return lines.length > 0 ? { letter, lines } : null;
}

/** Rows that follow each other: those around a change, unchanged ones that somebody has unfolded, or folded ones. */
export interface Section {
  kind: 'rows' | 'unfolded' | 'folded';
  rows: Row[];
}

const CONTEXT = 3;

/** Folds long unchanged stretches, keeping a few lines around every change, and what somebody has unfolded. */
export function fold(rows: Row[], unfolded?: ReadonlySet<Row>): Section[] {
  const kindOf = (row: Row) => (row.kind !== 'same' ? 'rows' : unfolded?.has(row) ? 'unfolded' : 'folded');
  const sections: Section[] = [];
  let start = 0;
  while (start < rows.length) {
    const kind = kindOf(rows[start]!);
    let end = start;
    while (end < rows.length && kindOf(rows[end]!) === kind) end++;
    const stretch = rows.slice(start, end);
    const head = start > 0 && kindOf(rows[start - 1]!) === 'rows' ? CONTEXT : 0;
    const tail = end < rows.length && kindOf(rows[end]!) === 'rows' ? CONTEXT : 0;
    if (kind !== 'folded') {
      sections.push({ kind, rows: stretch });
    } else if (stretch.length <= head + tail + 2) {
      sections.push({ kind: 'rows', rows: stretch });
    } else {
      if (head) sections.push({ kind: 'rows', rows: stretch.slice(0, head) });
      sections.push({ kind, rows: stretch.slice(head, stretch.length - tail) });
      if (tail) sections.push({ kind: 'rows', rows: stretch.slice(stretch.length - tail) });
    }
    start = end;
  }
  return sections;
}
