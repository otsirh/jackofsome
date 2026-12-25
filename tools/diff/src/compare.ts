import { diffArrays } from 'diff';

export interface CompareOptions {
  ignoreCase: boolean;
  /** Spaces do not count, not even whether there are any. They still show where a word ends. */
  ignoreSpaces: boolean;
}

export interface Part {
  text: string;
  changed: boolean;
}

export interface Line {
  /** One-based line number. */
  number: number;
  parts: Part[];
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
}

/**
 * Null when the texts are so large and different that comparing would freeze
 * the page. Time that runs out later costs only detail: the lines that changed
 * are still found, but no longer matched up or compared word by word.
 */
export function compare(left: string, right: string, options: CompareOptions, timeout = 2000): Comparison | null {
  const time: Time = { deadline: performance.now() + timeout, dictionary: segmenter ? timeout / 4 : 0 };
  const a = splitLines(left);
  const b = splitLines(right);
  const keys = (lines: string[]) => lines.map((line) => normalize(line, options));
  const changes = diffArrays(keys(a), keys(b), { timeout });
  if (!changes) return null;

  // Rows are added one at a time throughout: a block can have more lines than a call takes arguments.
  const rows: Row[] = [];
  let i = 0;
  let j = 0;
  let blockA = 0;
  let blockB = 0;
  const closeBlock = () => {
    if (i > blockA || j > blockB) alignBlock(rows, a.slice(blockA, i), b.slice(blockB, j), blockA, blockB, options, time);
  };
  for (const change of changes) {
    const { length } = change.value;
    if (change.removed) i += length;
    else if (change.added) j += length;
    else {
      closeBlock();
      for (let index = 0; index < length; index++, i++, j++) {
        rows.push({ kind: 'same', left: plain(a[i]!, i), right: plain(b[j]!, j) });
      }
      blockA = i;
      blockB = j;
    }
  }
  closeBlock();

  const counts = { same: 0, changed: 0, added: 0, removed: 0 };
  for (const row of rows) counts[row.kind]++;
  return { rows, added: counts.added, removed: counts.removed, changed: counts.changed };
}

/** What a comparison may still spend. */
interface Time {
  /** When to stop looking for detail. */
  deadline: number;
  /** Milliseconds left for finding words in the browser's dictionary, which can take a hundred times as long as finding spaces. */
  dictionary: number;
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
function normalize(text: string, { ignoreCase, ignoreSpaces }: CompareOptions): string {
  let result = text;
  // Σ becomes ς at the end of a word and σ elsewhere, which can be another letter for the word alone than in its line.
  if (ignoreCase) result = result.toLowerCase().replaceAll('ς', 'σ');
  if (ignoreSpaces) result = result.replace(SPACES, '');
  return result;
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
  // None where lines were only added or only removed.
  const possible = a.length * b.length;
  const pairs = possible > 0 && possible <= MAX_PAIRS && performance.now() < time.deadline ? bestPairs(a, b, options) : [];
  let i = 0;
  let j = 0;
  for (const [pairA, pairB] of [...pairs, [a.length, b.length] as const]) {
    for (; i < pairA; i++) rows.push({ kind: 'removed', left: plain(a[i]!, startA + i), right: null });
    for (; j < pairB; j++) rows.push({ kind: 'added', left: null, right: plain(b[j]!, startB + j) });
    if (i === a.length && j === b.length) break;
    const [left, right] = compareWords(a[i]!, b[j]!, options, time);
    rows.push({
      kind: 'changed',
      left: { number: startA + i + 1, parts: left },
      right: { number: startB + j + 1, parts: right },
    });
    i++;
    j++;
  }
}

/** The in-order pairing with the highest total similarity. */
function bestPairs(a: string[], b: string[], options: CompareOptions): [number, number][] {
  const koreanA = a.map((line) => KOREAN.test(line));
  const koreanB = b.map((line) => KOREAN.test(line));
  const compareAll = (cut?: Cut) => {
    const words = (line: string) => {
      // The other spaces are needed here, to tell the words apart.
      const joined = cut && options.ignoreSpaces ? line.replace(SPACED, '$1') : line;
      return wordCounts(normalize(joined, { ...options, ignoreSpaces: false }), cut);
    };
    return similarities(a.map(words), b.map(words));
  };
  // Where one of two lines is Korean, both are cut at spaces, and where neither is, into pairs of letters. Only a text in
  // several languages needs both ways.
  const spaced = koreanA.includes(true) || koreanB.includes(true) ? compareAll() : null;
  const unspaced = koreanA.includes(false) && koreanB.includes(false) ? compareAll(letterPairs) : null;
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
  return shared.map((length, index) => (2 * length) / (a[Math.floor(index / b.length)]!.total + b[index % b.length]!.total || 1));
}

const WORD = String.raw`[\p{L}\p{M}\p{N}_\u200D]+`;
/** Words in any alphabet, runs of spaces, and single other characters. */
const TOKENS = new RegExp([
  // The other joiner divides Persian words, but with a vowel sign after it, it is inside a letter.
  String.raw`${WORD}(?:\u200C(?=\p{M})${WORD})*`,
  String.raw`\s+`,
  // With all that belongs to the character: the next part of an emoji, accents, vowel signs, a skin tone.
  String.raw`(?:\p{Regional_Indicator}{2}|\S)(?:\u200D\p{Extended_Pictographic}|[\p{M}\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])*`,
].join('|'), 'gu');

/**
 * The letters of the languages that put no spaces between words: Chinese, Japanese, Thai, Lao, Khmer and Burmese.
 * Those given by number are Japanese too, though Unicode counts them to no script.
 */
const UNSPACED = String.raw`\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\u3006\u30FC\uFF70\uFF9E\uFF9F\p{sc=Thai}\p{sc=Laoo}\p{sc=Khmr}\p{sc=Mymr}`;
/** Such letters in a row, with everything attached to them. A vowel sign cannot begin it: it stays on what it is written on. */
const RUN = new RegExp(String.raw`((?=\p{L})[${UNSPACED}][${UNSPACED}\p{M}\u200C\u200D]*)`, 'u');

/** Such a letter and the spaces after it, which need not be the end of a word. */
const SPACED = new RegExp(String.raw`([${UNSPACED}])[\s\u200B]+`, 'gu');

/**
 * Korean has spaces, also around words written with Chinese characters. A line may have only such words in one version
 * and Korean letters in the other, so one Korean line is enough for both to be cut at spaces only.
 */
const KOREAN = /\p{sc=Hang}/u;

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

function compareWords(left: string, right: string, options: CompareOptions, time: Time): [Part[], Part[]] {
  // Both lines are cut in the same way, or nothing in them would match.
  const korean = KOREAN.test(left) || KOREAN.test(right);
  const byWords = time.dictionary > 0 && Math.max(left.length, right.length) <= LONGEST_LINE;
  const cut = korean ? undefined : byWords ? (run: string) => words(run, time) : letters;
  const read = (line: string): Word[] => tokenize(line, cut).map((text) => ({ text, key: normalize(text, options), changed: false }));
  const a = read(left);
  const b = read(right);
  // Nothing is left of a space that does not count, and it takes no part.
  const wordsA = a.filter(({ key }) => key !== '');
  const wordsB = b.filter(({ key }) => key !== '');
  const keys = (words: Word[]) => words.map(({ key }) => key);
  // Long lines with the same words in another order take time that grows with the square of their length.
  const rest = time.deadline - performance.now();
  const changes = rest > 0 ? diffArrays(keys(wordsA), keys(wordsB), { timeout: rest }) : undefined;
  if (!changes) return [[{ text: left, changed: true }], [{ text: right, changed: true }]];

  let i = 0;
  let j = 0;
  let blockA = 0;
  let blockB = 0;
  const closeBlock = () => {
    if (i > blockA || j > blockB) markBlock(wordsA.slice(blockA, i), wordsB.slice(blockB, j));
  };
  for (const change of changes) {
    const { length } = change.value;
    if (change.removed) i += length;
    else if (change.added) j += length;
    else {
      closeBlock();
      i += length;
      j += length;
      blockA = i;
      blockB = j;
    }
  }
  closeBlock();
  return [toParts(left, a), toParts(right, b)];
}

interface Word extends Part {
  /** What counts in it. */
  key: string;
}

/** Marks the words of a changed block, without those that make up the same text at its start and at its end. */
function markBlock(a: Word[], b: Word[]): void {
  const [startA, startB] = sameWords(a, b);
  const [endA, endB] = sameWords(a.slice(startA), b.slice(startB), true);
  for (const word of a.slice(startA, a.length - endA)) word.changed = true;
  for (const word of b.slice(startB, b.length - endB)) word.changed = true;
}

/**
 * How many words at the start of both, or at the end, make up the same text. It can be cut into words in two ways: where
 * spaces do not count, "1 000" is the same as "1000", and a dictionary goes by the words around, too.
 */
function sameWords(a: Word[], b: Word[], atEnd = false): [number, number] {
  const next = (words: Word[], taken: number) => words.at(atEnd ? -1 - taken : taken)?.key ?? '';
  const first = (text: string, length: number) => (atEnd ? text.slice(-length) : text.slice(0, length));
  const rest = (text: string, length: number) => (atEnd ? text.slice(0, -length) : text.slice(length));
  let same: [number, number] = [0, 0];
  let i = 0;
  let j = 0;
  // What is left of the words taken so far, without the text that is in both.
  let restA = '';
  let restB = '';
  for (;;) {
    restA ||= next(a, i++);
    restB ||= next(b, j++);
    const length = Math.min(restA.length, restB.length);
    if (length === 0 || first(restA, length) !== first(restB, length)) return same;
    restA = rest(restA, length);
    restB = rest(restB, length);
    // A word ends in both.
    if (restA === restB) same = [i, j];
  }
}

/** Neighbors that are marked alike become one part. */
function toParts(line: string, words: Word[]): Part[] {
  const parts: Part[] = [];
  let start = 0;
  let end = 0;
  words.forEach(({ text, changed }, index) => {
    end += text.length;
    if (words[index + 1]?.changed === changed) return;
    parts.push({ text: line.slice(start, end), changed });
    start = end;
  });
  return parts;
}

export type Section = { kind: 'rows'; rows: Row[] } | { kind: 'folded'; rows: Row[] };

const CONTEXT = 3;

/** Folds long unchanged stretches, keeping a few lines around every change. */
export function fold(rows: Row[]): Section[] {
  const sections: Section[] = [];
  let start = 0;
  while (start < rows.length) {
    const same = rows[start]!.kind === 'same';
    let end = start;
    while (end < rows.length && (rows[end]!.kind === 'same') === same) end++;
    const stretch = rows.slice(start, end);
    const head = start === 0 ? 0 : CONTEXT;
    const tail = end === rows.length ? 0 : CONTEXT;
    if (!same || stretch.length <= head + tail + 2) {
      sections.push({ kind: 'rows', rows: stretch });
    } else {
      if (head) sections.push({ kind: 'rows', rows: stretch.slice(0, head) });
      sections.push({ kind: 'folded', rows: stretch.slice(head, stretch.length - tail) });
      if (tail) sections.push({ kind: 'rows', rows: stretch.slice(stretch.length - tail) });
    }
    start = end;
  }
  return sections;
}
