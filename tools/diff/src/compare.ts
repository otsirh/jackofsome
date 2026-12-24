import { diffArrays } from 'diff';

export interface CompareOptions {
  ignoreCase: boolean;
  /** Treats any run of spaces as one, and none at the ends of a line. */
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
  const deadline = performance.now() + timeout;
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
    if (i > blockA || j > blockB) alignBlock(rows, a.slice(blockA, i), b.slice(blockB, j), blockA, blockB, options, deadline);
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

function splitLines(text: string): string[] {
  const lines = text.split(/\r\n|\r|\n/);
  // A final line break ends the last line; it does not start another.
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

function normalize(text: string, { ignoreCase, ignoreSpaces }: CompareOptions): string {
  let result = text;
  if (ignoreSpaces) result = result.replace(/\s+/g, ' ').trim();
  if (ignoreCase) result = result.toLowerCase();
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
  rows: Row[], a: string[], b: string[], startA: number, startB: number, options: CompareOptions, deadline: number,
): void {
  const pairs = a.length * b.length <= MAX_PAIRS && performance.now() < deadline ? bestPairs(a, b, options) : [];
  let i = 0;
  let j = 0;
  for (const [pairA, pairB] of [...pairs, [a.length, b.length] as const]) {
    for (; i < pairA; i++) rows.push({ kind: 'removed', left: plain(a[i]!, startA + i), right: null });
    for (; j < pairB; j++) rows.push({ kind: 'added', left: null, right: plain(b[j]!, startB + j) });
    if (i === a.length && j === b.length) break;
    const [left, right] = compareWords(a[i]!, b[j]!, options, deadline);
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
  const wordsA = a.map((line) => wordCounts(normalize(line, options)));
  const wordsB = b.map((line) => wordCounts(normalize(line, options)));
  const width = b.length + 1;
  const score = new Float64Array((a.length + 1) * width);
  const similar = new Float64Array(a.length * b.length);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const likeness = similarity(wordsA[i]!, wordsB[j]!);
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

function wordCounts(line: string): WordCounts {
  const counts = new Map<string, number>();
  let total = 0;
  for (const token of tokenize(line)) {
    if (token.trim() === '') continue;
    counts.set(token, (counts.get(token) ?? 0) + token.length);
    total += token.length;
  }
  return { counts, total };
}

/** 0 to 1: the share of the two lines' characters that are in words they have in common. */
function similarity(a: WordCounts, b: WordCounts): number {
  if (a.total + b.total === 0) return 0;
  let shared = 0;
  for (const [word, length] of a.counts) shared += Math.min(length, b.counts.get(word) ?? 0);
  return (2 * shared) / (a.total + b.total);
}

/** Words in any alphabet, runs of spaces, and single other characters. */
function tokenize(line: string): string[] {
  return line.match(/[\p{L}\p{M}\p{N}_]+|\s+|[^\p{L}\p{M}\p{N}_\s]/gu) ?? [];
}

function compareWords(left: string, right: string, options: CompareOptions, deadline: number): [Part[], Part[]] {
  const a = tokenize(left);
  const b = tokenize(right);
  const key = (token: string) => {
    if (options.ignoreSpaces && token.trim() === '') return ' ';
    return options.ignoreCase ? token.toLowerCase() : token;
  };
  // Long lines with the same words in another order take time that grows with the square of their length.
  const time = deadline - performance.now();
  const changes = time > 0 ? diffArrays(a.map(key), b.map(key), { timeout: time }) : undefined;
  if (!changes) return [[{ text: left, changed: true }], [{ text: right, changed: true }]];
  const partsA: Part[] = [];
  const partsB: Part[] = [];
  const push = (parts: Part[], text: string, changed: boolean) => {
    const marked = changed && !(options.ignoreSpaces && text.trim() === '');
    const last = parts.at(-1);
    if (last && last.changed === marked) last.text += text;
    else parts.push({ text, changed: marked });
  };
  let i = 0;
  let j = 0;
  for (const change of changes) {
    const { length } = change.value;
    if (!change.added) {
      push(partsA, a.slice(i, i + length).join(''), change.removed);
      i += length;
    }
    if (!change.removed) {
      push(partsB, b.slice(j, j + length).join(''), change.added);
      j += length;
    }
  }
  return [partsA, partsB];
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
