import { alphabetOf, BLANK, composed, hasDouble, kindOf, lookOf, UNSEEN, type Kind } from '@jackofsome/kit';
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
   * Lines with a letter that is one character in one version and several in the other, by their numbers in the new one, and the
   * first such letter. To a reader it is the same letter, so it is not marked, but to a program it is not.
   */
  inPieces: { letter: string; lines: number[] } | null;
}

/**
 * Null when the texts are so large and different that comparing would freeze
 * the page. Time that runs out later costs only detail: the lines that changed
 * are still found, but no longer matched up or compared word by word.
 */
export function compare(left: string, right: string, options: CompareOptions, timeout = 2000): Comparison | null {
  const time: Time = { deadline: performance.now() + timeout, dictionary: segmenter ? timeout / 4 : 0, known: new Map() };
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
  return { rows, added: counts.added, removed: counts.removed, changed: counts.changed, inPieces: findPieces(rows, options) };
}

/** What a comparison may still spend, and what it has worked out already. */
interface Time {
  /** When to stop looking for detail. */
  deadline: number;
  /** Milliseconds left for finding words in the browser's dictionary, which can take a hundred times as long as finding spaces. */
  dictionary: number;
  /** What counts in a word, a sign or a letter. The same ones come again and again. */
  known: Map<string, Pick<Piece, 'key' | 'look'>>;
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
  // Σ becomes ς at the end of a word and σ elsewhere, which can be another letter for the word alone than in its line.
  if (ignoreCase) result = result.toLowerCase().replaceAll('ς', 'σ');
  if (ignoreSpaces) result = result.replace(SPACES, '');
  return result;
}

/**
 * What counts in the look of a text. Texts that are the same have to look the same as well. Where case does not count, all of
 * them are looked at in capitals: В looks like B, but в does not look like b.
 */
function look(text: string, options: CompareOptions): string {
  return counted(lookOf(options.ignoreCase ? counted(text, options).toUpperCase() : text), options);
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
    rows.push({ kind: 'changed', left: { number: startA + i + 1, ...left }, right: { number: startB + j + 1, ...right } });
    i++;
    j++;
  }
}

/** The lines that are edits of each other, in their order. */
function pairUp(a: string[], b: string[], options: CompareOptions, time: Time): [number, number][] {
  const rest = time.deadline - performance.now();
  // None where lines were only added or only removed.
  if (a.length === 0 || b.length === 0 || rest <= 0) return [];
  if (a.length * b.length <= MAX_PAIRS) return bestPairs(a, b, options);

  // So many cannot be compared each with all the others. But the ones that look the same are found as quickly as equal ones,
  // and a whole text can have another kind of space in it. Between them there may be few enough again.
  const looks = (lines: string[]) => lines.map((line) => look(line, options).replace(/\s+/g, ' ').trim());
  const [looksA, looksB] = [looks(a), looks(b)];
  const inBoth = (lines: string[], others: string[]) => {
    const known = new Set(others);
    return Array.from(lines.keys()).filter((index) => known.has(lines[index]!));
  };
  const [placesA, placesB] = [inBoth(looksA, looksB), inBoth(looksB, looksA)];
  const changes = diffArrays(placesA.map((index) => looksA[index]!), placesB.map((index) => looksB[index]!), { timeout: rest }) ?? [];
  const alike: [number, number][] = [];
  let i = 0;
  let j = 0;
  for (const { value, removed, added } of changes) {
    if (!removed && !added) value.forEach((_, index) => alike.push([placesA[i + index]!, placesB[j + index]!]));
    if (!added) i += value.length;
    if (!removed) j += value.length;
  }
  if (alike.length === 0) return [];

  const pairs: [number, number][] = [];
  let fromA = 0;
  let fromB = 0;
  for (const [toA, toB] of [...alike, [a.length, b.length] as const]) {
    for (const [pairA, pairB] of pairUp(a.slice(fromA, toA), b.slice(fromB, toB), options, time)) pairs.push([fromA + pairA, fromB + pairB]);
    if (toA < a.length) pairs.push([toA, toB]);
    fromA = toA + 1;
    fromB = toB + 1;
  }
  return pairs;
}

/** The in-order pairing with the highest total similarity. */
function bestPairs(a: string[], b: string[], options: CompareOptions): [number, number][] {
  const koreanA = a.map((line) => KOREAN.test(line));
  const koreanB = b.map((line) => KOREAN.test(line));
  const compareAll = (cut?: Cut) => {
    const words = (line: string) => {
      // The other spaces are needed here, to tell the words apart.
      const joined = cut && options.ignoreSpaces ? line.replace(SPACED, '$1') : line;
      return wordCounts(look(joined, { ...options, ignoreSpaces: false }), cut);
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
  String.raw`\s+`,
  String.raw`(?:\p{Regional_Indicator}{2}|\S)${ATTACHED}`,
].join('|'), 'gu');
/** Any single character. The three parts of a Korean one can be characters of their own. */
const CHARACTER = new RegExp(
  String.raw`(?:(?:[\u1100-\u1112][\u1161-\u1175]|[\uAC00-\uD7A3])[\u11A8-\u11C2]?|\p{Regional_Indicator}{2}|[^])${ATTACHED}`, 'gu',
);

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
  /** What counts in it. */
  key: string;
  /** What counts in how it looks. Nothing if nobody can see it. */
  look: string;
  named?: Odd;
  /** Its characters, where they are not all marked alike. */
  letters?: Piece[];
}

function toPiece(text: string, options: CompareOptions, { known }: Time): Piece {
  let counts = known.get(text);
  if (!counts) known.set(text, (counts = { key: normalize(text, options), look: look(text, options) }));
  return { text, ...counts, changed: false };
}

function compareWords(left: string, right: string, options: CompareOptions, time: Time): [Omit<Line, 'number'>, Omit<Line, 'number'>] {
  // Both lines are cut in the same way, or nothing in them would match.
  const korean = KOREAN.test(left) || KOREAN.test(right);
  const byWords = time.dictionary > 0 && Math.max(left.length, right.length) <= LONGEST_LINE;
  const cut = korean ? undefined : byWords ? (run: string) => words(run, time) : letters;
  const read = (line: string) => tokenize(line, cut).map((text) => toPiece(text, options, time));
  const a = read(left);
  const b = read(right);
  // Nothing is left of a space that does not count, and it takes no part.
  const wordsA = a.filter(({ key }) => key !== '');
  const wordsB = b.filter(({ key }) => key !== '');
  // Words that look the same belong together, also if they are not the same. If the spaces before and after a changed sum were
  // told apart here, the wrong ones could be taken for each other.
  const looks = (words: Piece[]) => words.map(({ look, key }) => look || key);
  // Long lines with the same words in another order take time that grows with the square of their length.
  const rest = time.deadline - performance.now();
  const changes = rest > 0 ? diffArrays(looks(wordsA), looks(wordsB), { timeout: rest }) : undefined;
  if (!changes) return [{ parts: [{ text: left, changed: true }] }, { parts: [{ text: right, changed: true }] }];

  let i = 0;
  let j = 0;
  let blockA = 0;
  let blockB = 0;
  const closeBlock = () => {
    if (i > blockA || j > blockB) markBlock(wordsA.slice(blockA, i), wordsB.slice(blockB, j), options, time);
  };
  for (const change of changes) {
    const { length } = change.value;
    if (change.removed) i += length;
    else if (change.added) j += length;
    else {
      closeBlock();
      for (const end = i + length; i < end; i++, j++) markAlike([wordsA[i]!], [wordsB[j]!], options, time);
      blockA = i;
      blockB = j;
    }
  }
  closeBlock();
  return [toLine(left, a), toLine(right, b)];
}

/** Marks the words of a changed block. Of the text that looks the same at its start and at its end, only what differs. */
function markBlock(a: Piece[], b: Piece[], options: CompareOptions, time: Time): void {
  const [startA, startB] = alikeIn(a, b).at(-1) ?? [0, 0];
  const [endA, endB] = alikeIn(a.slice(startA), b.slice(startB), true).at(-1) ?? [0, 0];
  markAlike(a.slice(0, startA), b.slice(0, startB), options, time);
  markAlike(a.slice(a.length - endA), b.slice(b.length - endB), options, time);
  const restA = a.slice(startA, a.length - endA);
  const restB = b.slice(startB, b.length - endB);
  markWhole(restA, restB);
  markWhole(restB, restA);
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

/** Marks what differs in two texts that look the same, character by character. */
function markAlike(a: Piece[], b: Piece[], options: CompareOptions, time: Time): void {
  if (keyOf(a) === keyOf(b)) return;
  const cut = (pieces: Piece[]) => pieces.flatMap((piece) => (piece.letters = characters(piece.text).map((text) => toPiece(text, options, time))));
  const [lettersA, lettersB] = [cut(a), cut(b)];
  let i = 0;
  let j = 0;
  // After the last character that can be seen there may be some that cannot.
  for (const [endA, endB] of [...alikeIn(lettersA, lettersB), [lettersA.length, lettersB.length] as const]) {
    // Those that cannot be seen stand before the one that they were found with, and that one may be the same in both.
    for (const isSeen of [true, false]) {
      const here = (letters: Piece[], from: number, to: number) => letters.slice(from, to).filter(({ look }) => (look !== '') === isSeen);
      const [one, other] = [here(lettersA, i, endA), here(lettersB, j, endB)];
      if (keyOf(one) === keyOf(other)) continue;
      for (const [letters, others] of [[one, other], [other, one]] as const) {
        const like = others.map(({ text }) => text).join('');
        const oddLike = remembered((letter) => oddIn(letter, like));
        for (const letter of letters) {
          letter.changed = true;
          letter.named = isSeen ? oddLike(letter.text) : { character: letter.text, kind: 'unseen' };
        }
      }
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
function oddIn(letter: string, other: string): Odd | undefined {
  const others = new Set(partsOf(other));
  const whole = composed(letter);
  const isOne = Array.from(whole).length === 1;
  for (const part of new Set(partsOf(letter))) {
    if (others.has(part)) continue;
    // An accent alone would tell a reader less than the letter that has it.
    const character = /\p{M}/u.test(part) && isOne ? whole : part;
    const kind = kindOf(character, other);
    if (kind) return { character, kind };
  }
  return undefined;
}

/** Marks words that only one of the lines has, and what is odd in them on its own: whoever sees another word looks no further. */
function markWhole(words: Piece[], others: Piece[]): void {
  const [own, other] = [words, others].map((pieces) => pieces.map(({ text }) => text).join('')) as [string, string];
  const inOther = new Set(other);
  // A space that came or went together with words is a space like any.
  const isAboutSpaces = lookOf(own).trim() === '' || /\s/.test(lookOf(other));
  for (const word of words) {
    word.changed = true;
    const isMixed = LATIN.test(word.text) && NOT_LATIN.test(word.text);
    if (!isMixed && !ODD.test(word.text)) continue;
    const isAstray = isMixed ? strangersIn(word.text) : () => false;
    const oddHere = remembered((text): Odd | undefined => {
      const [first] = partsOf(text) as [string];
      const isOdd = ODD.test(text) ? isAboutSpaces || !SPACE.test(text) : isAstray(first);
      const kind = isOdd && !inOther.has(first) ? kindOf(first, '') : null;
      return kind ? { character: first, kind } : undefined;
    });
    word.letters = characters(word.text).map((text) => ({ text, key: '', look: '', changed: true, named: oddHere(text) }));
  }
}

const LATIN = /\p{sc=Latn}/u;
const NOT_LATIN = /[\p{sc=Cyrl}\p{sc=Grek}\p{sc=Armn}]/u;
const SPACE = new RegExp(`^[${BLANK}]`, 'u');
/** What is empty, or has no look, and does not belong to the character before it. */
const ODD = new RegExp(`[${BLANK}]|(?![\\p{M}\\u200C\\u200D])[${UNSEEN}]`, 'u');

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
  let start = 0;
  let end = 0;
  pieces.forEach(({ text, changed, named }, index) => {
    end += text.length;
    if (named && !odd.has(named.character)) odd.set(named.character, named);
    const next = pieces[index + 1];
    if (next && next.changed === changed && !next.named === !named) return;
    parts.push({ text: line.slice(start, end), changed, ...(named && { odd: true }) });
    start = end;
  });
  return { parts, ...(odd.size > 0 && { odd: [...odd.values()] }) };
}

/** Finds the lines with a letter that is not marked, and yet is in one piece in one version and in several in the other. */
function findPieces(rows: Row[], options: CompareOptions): Comparison['inPieces'] {
  const unmarked = ({ parts }: Line) => parts.reduce((text, part) => (part.changed ? text : text + part.text), '');
  const lines: number[] = [];
  let letter = '';
  for (const { left, right } of rows) {
    if (!left || !right) continue;
    const [one, other] = [unmarked(left), unmarked(right)];
    if (one === other || counted(one, options) === counted(other, options)) continue;
    lines.push(right.number);
    if (letter) continue;
    const [lettersOfOne, lettersOfOther] = [one, other].map((text) => characters(counted(text, options))) as [string[], string[]];
    letter = composed(lettersOfOther.find((letter, index) => letter !== lettersOfOne[index]) ?? '');
  }
  return lines.length > 0 ? { letter, lines } : null;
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
