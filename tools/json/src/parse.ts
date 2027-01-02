import { BLANK, BLANK_OR_UNSEEN, breathe, lookOf, UNSEEN } from '@jackofsome/kit';

/**
 * Our own parser instead of JSON.parse, for three reasons: it says where and
 * why a text is broken, it keeps numbers exactly as written (JSON.parse turns
 * 12345678901234567890 into 12345678901234567000), and it notices repeated keys.
 *
 * It goes through a text once and notes only what it has found wrong. What is in an object or an array is looked up in the text
 * when somebody wants to see it. With a string and an object of its own for every value, a text of 100 MB took more memory than
 * a tab gets, and a browser closes such a tab without a word.
 */
export type JsonNode =
  | JsonGroup
  /** `raw` is the source text, quotes included. */
  | { kind: 'string'; raw: string; value: string }
  | { kind: 'number' | 'boolean' | 'null'; raw: string };

/** What is in an object, where its name is a key, or in an array, where it is a number. */
export interface JsonChild {
  name: string | number;
  value: JsonNode;
}

export type ProblemCode =
  | 'empty'
  | 'unexpected-end'
  | 'unexpected'
  | 'trailing-comma'
  | 'missing-comma'
  | 'missing-colon'
  | 'single-quotes'
  | 'unquoted-key'
  | 'comment'
  | 'unclosed-string'
  | 'control-character'
  | 'bad-escape'
  | 'bad-number'
  | 'extra-content'
  | 'too-deep'
  /** Between the parts there is something that nobody can see, or that is only as empty as a space. */
  | 'odd-space'
  /** The same inside a word or a number, where a space would be wrong too. */
  | 'unseen'
  /** What is there only looks like what is needed. */
  | 'look-alike'
  /** The browser has no memory left for it. */
  | 'no-room';

export interface Problem {
  code: ProblemCode;
  offset: number;
  /** One-based. The column counts characters as a person sees them, not as they are stored. */
  line: number;
  column: number;
  /** The character found there, if any. */
  found: string;
  /** What it was taken for, if it only looks like it. */
  needed?: string;
}

export interface ParseSuccess {
  node: JsonNode;
  duplicateKeys: string[];
}

export type ParseResult = ({ ok: true } & ParseSuccess) | { ok: false; problem: Problem };

class ParseFailure extends Error {
  constructor(code: ProblemCode, offset: number, needed?: string) {
    super(code);
    this.code = code;
    this.offset = offset;
    this.needed = needed;
  }
  readonly code: ProblemCode;
  readonly offset: number;
  readonly needed: string | undefined;
}

const MAX_DEPTH = 1000;
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const WORD = /[\p{L}\p{N}_$.+-]+/uy;
/** What is taken for a space too, because it is as empty as one, or cannot be seen at all. */
const ODD_SPACE = new RegExp(`(?![\t\r\n])${BLANK_OR_UNSEEN}`, 'uy');
const EVERY_ODD_SPACE = new RegExp(ODD_SPACE, 'gu');
const ANY_SPACE = new RegExp(`(?:[ ${BLANK}]+|${UNSEEN})*`, 'uy');
/** The rest of a word or a number that only seems to have an end here, because what stands before the rest cannot be seen. */
const GOES_ON = new RegExp(`(?:(?![\t\r\n])${UNSEEN})+[\\p{L}\\p{N}_$.+-]`, 'uy');
/** All up to the next space or sign, as a person sees it. No word is longer, and no number that anybody wrote by hand. */
const STRETCH = new RegExp(`[^ \\n\\r${BLANK},:{}[\\]"，、،：｛｝［］＂]{0,100}`, 'uy');
const WORD_OR_NUMBER = new RegExp(`^(?:true|false|null|${NUMBER.source})$`);
/** What can come after a backslash, apart from a letter by its number. */
const ESCAPES = '"\\/bfnrt';

/*
 * These signs by their numbers. A text has millions of characters, and as numbers they are compared many times faster. The
 * bracket that closes an object or an array comes two after the one that opens it.
 */
const QUOTE = 0x22;
const COMMA = 0x2c;
const COLON = 0x3a;
const BACKSLASH = 0x5c;
const ARRAY = 0x5b;
const OBJECT = 0x7b;

const isSpace = (code: number) => code === 0x20 || code === 0x0a || code === 0x0d || code === 0x09;
/** Whether a word or a number ends before it. After the end of the text there is no number, and that is not even the same as itself. */
const endsWord = (code: number) => isSpace(code) || code === COMMA || code === ARRAY + 2 || code === OBJECT + 2 || code !== code;
const isHex = (code: number) => (code >= 0x30 && code <= 0x39) || ((code | 0x20) >= 0x61 && (code | 0x20) <= 0x66);

function afterSpace(text: string, at: number): number {
  while (isSpace(text.charCodeAt(at))) at++;
  return at;
}

function afterWord(text: string, at: number): number {
  while (!endsWord(text.charCodeAt(at))) at++;
  return at;
}

/** Where a text in quotes ends. This and all that follows is for a text that has been found to be right. */
function afterQuotes(text: string, start: number): number {
  for (let at = start + 1; ; at++) {
    const code = text.charCodeAt(at);
    if (code === QUOTE) return at + 1;
    if (code === BACKSLASH) at++;
  }
}

/** What a text in quotes says. */
const inQuotes = (raw: string): string => (raw.includes('\\') ? (JSON.parse(raw) as string) : raw.slice(1, -1));

/** Where a value ends, and how many others are in it. */
interface Extent {
  end: number;
  count: number;
}

/** A text that is right, and what has been noted of it on the way. */
interface Source {
  text: string;
  /** The extents of long objects and arrays, by where they begin. Nobody has to go through these again to see what comes after them. */
  long: ReadonlyMap<number, Extent>;
  hasRepeatedKeys: boolean;
}

function extentAt({ text, long }: Source, start: number): Extent {
  const first = text.charCodeAt(start);
  if (first === QUOTE) return { end: afterQuotes(text, start), count: 0 };
  if (first !== OBJECT && first !== ARRAY) return { end: afterWord(text, start), count: 0 };
  const known = long.get(start);
  if (known) return known;
  let at = afterSpace(text, start + 1);
  let count = text.charCodeAt(at) === first + 2 ? 0 : 1;
  for (let depth = 1; ; at++) {
    const code = text.charCodeAt(at);
    if (code === QUOTE) at = afterQuotes(text, at) - 1;
    else if (code === COMMA) count += Number(depth === 1);
    else if (code === OBJECT || code === ARRAY) {
      const known = long.get(at);
      if (known) at = known.end - 1;
      else depth++;
    } else if ((code === OBJECT + 2 || code === ARRAY + 2) && --depth === 0) return { end: at + 1, count };
  }
}

function nodeAt(source: Source, start: number, { end, count }: Extent): JsonNode {
  const code = source.text.charCodeAt(start);
  if (code === OBJECT || code === ARRAY) return new JsonGroup(source, start, count);
  const raw = source.text.slice(start, end);
  if (code === QUOTE) return { kind: 'string', raw, value: inQuotes(raw) };
  return { kind: raw === 'null' ? 'null' : raw === 'true' || raw === 'false' ? 'boolean' : 'number', raw };
}

/** An object or an array. */
export class JsonGroup {
  readonly kind: 'object' | 'array';
  /** How many others are in it. */
  readonly count: number;
  readonly source: Source;
  readonly start: number;
  /** Those that have been asked for. They stay the same ones, and a row of the tree is known by its own. */
  private readonly children: JsonChild[] = [];
  /** Where the one after them begins. */
  private next: number;

  constructor(source: Source, start: number, count: number) {
    this.kind = source.text.charCodeAt(start) === OBJECT ? 'object' : 'array';
    this.source = source;
    this.start = start;
    this.count = count;
    this.next = start + 1;
  }

  /** As many as are asked for, from the first on, or all if there are not so many. */
  first(most: number): JsonChild[] {
    const { children, source } = this;
    while (children.length < Math.min(most, this.count)) {
      const { name, nameEnd, value, extent, next } = this.placesAt(this.next);
      children.push({
        name: this.kind === 'object' ? inQuotes(source.text.slice(name, nameEnd)) : children.length, value: nodeAt(source, value, extent),
      });
      this.next = next;
    }
    return children.slice(0, most);
  }

  /** Whether the key of this one comes again further down. */
  isRepeated(index: number): boolean {
    if (this.kind === 'array' || !this.source.hasRepeatedKeys) return false;
    const key = this.first(index + 1)[index]!.name;
    // Not with `first()`: all of a large object would have no room as nodes.
    for (let at = this.start + 1, place = 0; place < this.count; place++) {
      const { name, nameEnd, next } = this.placesAt(at);
      if (place > index && inQuotes(this.source.text.slice(name, nameEnd)) === key) return true;
      at = next;
    }
    return false;
  }

  /** Where the parts of one are: its key, if it has one, its value, and the one after it. */
  private placesAt(start: number) {
    const { text } = this.source;
    const name = afterSpace(text, start);
    const nameEnd = this.kind === 'object' ? afterQuotes(text, name) : name;
    const value = this.kind === 'object' ? afterSpace(text, afterSpace(text, nameEnd) + 1) : name;
    const extent = extentAt(this.source, value);
    return { name, nameEnd, value, extent, next: afterSpace(text, extent.end) + 1 };
  }
}

/** Nothing that is shorter takes anybody long to go through. */
const LONG = 10_000;

/** `long` is only for tests: how long an object or an array is that is noted. */
export function parseJson(source: string, long = LONG): ParseResult {
  return readOn(new Parser(source, false, long), Infinity)!;
}

/** Reads so many characters more. Undefined if that was not all of the text, and there is nothing wrong so far. */
function readOn(parser: Parser, much: number): ParseResult | undefined {
  const { source } = parser;
  try {
    const success = parser.read(much);
    return success && { ok: true, ...success };
  } catch (error) {
    // The browser says that it has no room for another array, or that a Map cannot have more in it.
    if (error instanceof RangeError) return { ok: false, problem: { code: 'no-room', offset: 0, line: 1, column: 1, found: '' } };
    if (!(error instanceof ParseFailure)) throw error;
    const { code, offset, needed } = error;
    // In a function of its own, because a loop inside a `catch` takes Safari thirty times as long.
    const { line, start } = lineAt(source, offset);
    // A byte order mark at the start of the text cannot be seen.
    const before = count(source.slice(start, offset).replace(/^\ufeff/, ''));
    const [found = ''] = characters(source.slice(offset, offset + 100));
    return { ok: false, problem: { code, offset, line, column: before + 1, found, ...(needed && { needed }) } };
  }
}

/** In which line a place is, and where that begins. */
function lineAt(source: string, place: number): { line: number; start: number } {
  const before = source.slice(0, place);
  const end = /\r\n?|\n/g;
  let line = 1;
  let start = 0;
  while (end.test(before)) {
    line++;
    start = end.lastIndex;
  }
  return { line, start };
}

/**
 * Makes ordinary spaces of all that stands between the parts and can only be meant as one: the stretch of the text that this
 * changes, and what it becomes. It goes only as far as the next other mistake. After that nobody can tell what is inside
 * quotes, and there every character has to stay as it is.
 */
export function ordinarySpaces(source: string): { start: number; end: number; text: string } | null {
  const parser = new Parser(source, true);
  try {
    parser.read(Infinity);
  } catch (error) {
    if (!(error instanceof ParseFailure)) throw error;
  }
  const start = parser.oddSpaces[0]?.offset;
  if (start === undefined) return null;
  let text = '';
  let end = start;
  for (const { offset, found } of parser.oddSpaces) {
    text += source.slice(end, offset) + found.replace(EVERY_ODD_SPACE, ' ');
    end = offset + found.length;
  }
  return { start, end, text };
}

/** So many characters are read at a time. Every browser is through with them before anybody notices. */
const SOME = 1_000_000;

/** A text that is read when somebody first asks what is in it, and only once. */
export interface Later {
  source: string;
  parsed: () => ParseResult;
  /** Whether that is known already, or takes no time to find out. */
  isRead: () => boolean;
  /** Reads a large text bit by bit, while the page goes on, for as long as somebody wants to know. */
  read: (isWanted: () => boolean) => Promise<void>;
}

export function parseLater(source: string): Later {
  let parser: Parser | undefined;
  let result: ParseResult | undefined;
  const go = (much: number) => (result ??= readOn((parser ??= new Parser(source)), much));
  return {
    source,
    parsed: () => go(Infinity)!,
    isRead: () => result !== undefined || source.length <= SOME,
    read: async (isWanted) => {
      while (isWanted() && !go(SOME)) await breathe();
    },
  };
}

/**
 * Three or more letters that never join each other: Latin, Greek, Cyrillic, Arabic, Chinese, Japanese and Korean.
 * One that is missing here is only slower to count. Hindi is left out, because it has marks at almost every letter.
 */
const LETTERS =
  /[\u0020-\u02ff\u0370-\u0482\u048a-\u052f\u0620-\u064a\u2010-\u2027\u3000-\u3029\u3041-\u3096\u309b-\u9fff\uac00-\ud7a3\uff01-\uff9d]{3,}/g;

/** As many as `characters` finds, but quickly, because a whole file can be one line. */
function count(text: string): number {
  // Only the first and the last of such letters can join something: what is before them, or what comes after.
  const rest = text.replace(LETTERS, (letters) => letters[0]! + letters.at(-1)!);
  // So far to the side nobody counts them, and with each in a string of its own there might be no memory left.
  const found = rest.length > MOST_IN_PIECES ? rest.replace(/[\udc00-\udfff]/g, '').length : characters(rest).length;
  return text.length - rest.length + found;
}

const MOST_IN_PIECES = 1_000_000;

/** An emoji or a letter with its accent is one character, as it is for the cursor in a text box. */
export function characters(text: string): string[] {
  // Firefox before version 125 has no Segmenter. An emoji made of several counts as several there.
  if (!Intl.Segmenter) return text.match(/.\p{M}*/gsu) ?? [];
  return Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);
}

/** An object or an array that has not ended yet. */
interface Open {
  start: number;
  count: number;
  /** How much of it is in others that have been noted as long ones. */
  noted: number;
}

class Parser {
  readonly source: string;
  private position = 0;
  /** Where the value begins that is all of the text. */
  private root = -1;
  private isOver = false;
  private readonly open: Open[] = [];
  private readonly long = new Map<number, Extent>();
  /** What is not longer than this is not noted. */
  private readonly longest: number;
  private readonly keys: Keys;
  private readonly repeated = new Set<string>();
  private readonly takesAnySpace: boolean;
  /** Where there are others than JSON has: each time from the first of them to the last. Read by its rules, a text has none. */
  readonly oddSpaces: { offset: number; found: string }[] = [];

  constructor(source: string, takesAnySpace = false, long = LONG) {
    this.source = source;
    this.takesAnySpace = takesAnySpace;
    this.longest = long;
    this.keys = new Keys(source, this.open);
  }

  /** Reads so many characters more, or a few more than that. Undefined if that was not all. */
  read(much: number): ParseSuccess | undefined {
    const { source } = this;
    const until = this.position + much;
    if (this.root === -1) {
      if (source.startsWith('\ufeff')) this.position = 1;
      this.space();
      if (this.position === source.length) this.fail('empty');
      this.root = this.position;
    }
    while (!this.isOver) {
      if (this.position >= until) return undefined;
      this.value();
    }
    const known: Source = { text: source, long: this.long, hasRepeatedKeys: this.repeated.size > 0 };
    return { node: nodeAt(known, this.root, extentAt(known, this.root)), duplicateKeys: [...this.repeated] };
  }

  /** Reads one value, and all that ends with it, up to where the next one begins. */
  private value(): void {
    const { open, source, position: start } = this;
    if (open.length > MAX_DEPTH) this.fail('too-deep');
    const code = source.charCodeAt(start);
    if (code === OBJECT || code === ARRAY) {
      open.push({ start, count: 0, noted: 0 });
      this.position++;
      this.space();
      if (!this.take(code === OBJECT ? '}' : ']')) return this.child();
      this.close();
    } else if (code === QUOTE) this.string();
    else this.word();
    for (let around = open.at(-1); around; around = open.at(-1)) {
      if (this.separator(source.charCodeAt(around.start) === OBJECT ? '}' : ']')) return this.child();
      this.close();
    }
    this.space();
    if (this.position < source.length) {
      this.notSeen();
      this.fail('extra-content');
    }
    this.isOver = true;
  }

  /** What stands before a value in an object or an array. In an object that is its key. */
  private child(): void {
    const around = this.open.at(-1)!;
    around.count++;
    if (this.source.charCodeAt(around.start) === ARRAY) return;
    const start = this.position;
    if (this.source[start] !== '"') this.notAKey();
    this.string();
    if (this.keys.has(around.start, start, this.position)) this.repeated.add(inQuotes(this.source.slice(start, this.position)));
    this.space();
    if (!this.take(':')) this.unexpected(':', 'missing-colon');
    this.space();
  }

  /**
   * The end of an object or an array. It is noted if going through it again would take long, and that is only as long as what is
   * in it that has not been noted itself. So there is never more than one note for every `LONG` characters, however deep they lie.
   */
  private close(): void {
    const { start, count, noted } = this.open.pop()!;
    const length = this.position - start;
    const isLong = length - noted > this.longest;
    if (isLong) this.long.set(start, { end: this.position, count });
    const around = this.open.at(-1);
    if (around) around.noted += isLong ? length : noted;
  }

  /** True if another element follows, false if the container was closed. */
  private separator(close: string): boolean {
    this.space();
    if (this.take(close)) return false;
    const comma = this.position;
    if (!this.take(',')) {
      const char = this.source[this.position];
      this.unexpected(`,${close}`, char !== undefined && /["{[\p{L}\p{N}-]/u.test(char) ? 'missing-comma' : undefined);
    }
    this.space();
    if (this.source[this.position] === close) this.fail('trailing-comma', comma);
    return true;
  }

  private string(): void {
    const { source, position: start } = this;
    let at = start + 1;
    for (let code = source.charCodeAt(at); code !== QUOTE; code = source.charCodeAt(++at)) {
      // That is also so after the end of the text, where there is no number.
      if (!(code >= 0x20)) {
        if (at >= source.length || code === 0x0a || code === 0x0d) this.fail('unclosed-string', start);
        this.fail('control-character', at);
      }
      if (code !== BACKSLASH) continue;
      if (source[at + 1] === 'u') {
        for (let digit = at + 2; digit < at + 6; digit++) if (!isHex(source.charCodeAt(digit))) this.fail('bad-escape', at);
        at += 5;
      } else {
        if (!ESCAPES.includes(source[at + 1] ?? ' ')) this.fail('bad-escape', at);
        at++;
      }
    }
    this.position = at + 1;
  }

  /** A number, or one of the three words. */
  private word(): void {
    const { source, position: start } = this;
    const end = afterWord(source, start);
    if (WORD_OR_NUMBER.test(source.slice(start, end))) {
      this.position = end;
      return;
    }
    // Something is wrong with it, or with what comes right after it.
    if (/[-\d]/.test(source[start] ?? '')) return this.number();
    const word = this.match(WORD);
    if (!this.match(GOES_ON) && /^(?:true|false|null)$/.test(word)) return;
    this.position = start;
    this.notSeen();
    this.lookAlike(start);
    this.position = start;
    this.unexpected('{[');
  }

  private number(): void {
    const start = this.position;
    const raw = this.match(NUMBER);
    const end = this.position;
    // Catches 007, 1. and 12abc, which start like a number but are not one.
    if (raw === '' || this.match(WORD) !== '' || this.match(GOES_ON) !== '') {
      this.lookAlike(start);
      this.fail('bad-number', start);
    }
    this.position = end;
  }

  private notAKey(): never {
    const char = this.source[this.position];
    this.unexpected('}', char !== undefined && /[\p{L}\p{N}_$]/u.test(char) ? 'unquoted-key' : undefined);
  }

  /** Names the common mistakes; `needed` are the signs that can be here, and `code` is what to say about anything else. */
  private unexpected(needed: string, code: ProblemCode = 'unexpected'): never {
    this.notSeen();
    const [char, next] = this.source.slice(this.position, this.position + 2);
    if (char === undefined) this.fail('unexpected-end');
    if (char === '/' && (next === '/' || next === '*')) this.fail('comment');
    if (/['‘’“”„`＂＇]/.test(char)) this.fail('single-quotes');
    // The commas of a Japanese and of an Arabic keyboard do not look like this one, but they are meant as it.
    const plain = /[、،]/.test(char) ? ',' : lookOf(char);
    if (plain !== char && needed.includes(plain)) this.fail('look-alike', this.position, plain);
    this.fail(code);
  }

  /** Fails if there is something here that nobody can see. */
  private notSeen(): void {
    const start = this.position;
    if (this.match(ODD_SPACE)) this.fail('odd-space', start);
  }

  /**
   * Fails inside the word or the number that begins at `start` if it only looks right. Its first letter is as it should be,
   * and nobody would find the mistake there.
   */
  private lookAlike(start: number): void {
    this.position = start;
    const text = this.match(STRETCH);
    if (!WORD_OR_NUMBER.test(lookOf(text))) return;
    let offset = start;
    for (const char of text) {
      const plain = lookOf(char);
      if (plain !== char) this.fail(plain === '' ? 'unseen' : 'look-alike', offset, plain);
      offset += char.length;
    }
  }

  private take(char: string): boolean {
    if (this.source[this.position] !== char) return false;
    this.position++;
    return true;
  }

  private space(): void {
    if (!this.takesAnySpace) {
      this.position = afterSpace(this.source, this.position);
      return;
    }
    const start = this.position;
    const odd = /[^ \t\r\n](?:.*[^ \t\r\n])?/s.exec(this.match(ANY_SPACE));
    if (odd) this.oddSpaces.push({ offset: start + odd.index, found: odd[0] });
  }

  private match(pattern: RegExp): string {
    pattern.lastIndex = this.position;
    const found = pattern.exec(this.source)?.[0] ?? '';
    this.position += found.length;
    return found;
  }

  private fail(code: ProblemCode, offset = this.position, needed?: string): never {
    throw new ParseFailure(code, offset, needed);
  }
}

/**
 * The keys of the objects that have not ended yet, to notice one that comes again. They are known by their places in the text, in a
 * table of plain numbers. As strings in a Set, those of a large object would fill the memory of the tab, and then the browser
 * closes it. That there is no room for an array it only says.
 */
class Keys {
  private readonly source: string;
  private readonly open: readonly Open[];
  /** Two numbers for each key: where its object begins, and where it stands itself. No key is at 0, so that is a free place. */
  private table = new Int32Array(512);
  private used = 0;

  constructor(source: string, open: readonly Open[]) {
    this.source = source;
    this.open = open;
  }

  /** Whether the object has the key from `start` to `end` already. If not, it has it from now on. */
  has(object: number, start: number, end: number): boolean {
    if (this.used * 8 >= this.table.length * 3) this.makeRoom();
    const { table } = this;
    for (let at = this.placeOf(object, start, end); ; at = (at + 2) & (table.length - 1)) {
      if (table[at + 1] === 0) {
        table[at] = object;
        table[at + 1] = start;
        this.used++;
        return false;
      }
      if (table[at] === object && this.areSame(table[at + 1]!, start)) return true;
    }
  }

  /** Where to begin to look for it. All that are written in another way and are the same begin at the same place. */
  private placeOf(object: number, start: number, end: number): number {
    const { source } = this;
    let sum = SEED ^ object;
    for (let at = start + 1; at < end - 1; at++) {
      const code = source.charCodeAt(at);
      if (code === BACKSLASH) {
        const key = inQuotes(source.slice(start, end));
        sum = SEED ^ object;
        for (let at = 0; at < key.length; at++) sum = Math.imul(sum ^ key.charCodeAt(at), 0x01000193);
        break;
      }
      sum = Math.imul(sum ^ code, 0x01000193);
    }
    return ((sum ^ (sum >>> 15)) * 2) & (this.table.length - 1);
  }

  private areSame(one: number, other: number): boolean {
    const { source } = this;
    for (let at = 1; ; at++) {
      const code = source.charCodeAt(one + at);
      const beside = source.charCodeAt(other + at);
      if (code === BACKSLASH || beside === BACKSLASH) break;
      if (code !== beside) return false;
      if (code === QUOTE) return true;
    }
    const [key, its] = [one, other].map((start) => inQuotes(source.slice(start, afterQuotes(source, start))));
    return key === its;
  }

  /** Nobody asks any more for the keys of an object that has ended. If there are still too many, they get twice as much room. */
  private makeRoom(): void {
    const before = this.table;
    const open = new Set(this.open.map(({ start }) => start));
    let left = 0;
    for (let at = 0; at < before.length; at += 2) if (before[at + 1] !== 0 && open.has(before[at]!)) left++;
    this.table = new Int32Array(left * 4 > before.length ? before.length * 2 : before.length);
    this.used = left;
    for (let at = 0; at < before.length; at += 2) {
      const [object, start] = [before[at]!, before[at + 1]!];
      if (start === 0 || !open.has(object)) continue;
      let to = this.placeOf(object, start, afterQuotes(this.source, start));
      while (this.table[to + 1] !== 0) to = (to + 2) & (this.table.length - 1);
      this.table[to] = object;
      this.table[to + 1] = start;
    }
  }
}

/** Another one on every visit. Nobody can write a file whose keys all begin at the same place, which would take hours to read. */
const SEED = Math.trunc(Math.random() * 2 ** 32) | 0;

/** About so many characters are written out at a time. */
const PIECE = 100_000;

/**
 * Writes out a value, piece by piece as somebody asks for more: all of a large text in one is more than some browsers take.
 * `indent` is the text for one level; empty means everything on one line.
 */
export function* printed(node: JsonNode, indent: string): Generator<string, void> {
  if (!(node instanceof JsonGroup)) {
    yield node.raw;
    return;
  }
  const { text } = node.source;
  const rows: string[] = [];
  /** What begins another row, if there is more than one. */
  const nextRow = (level: number) => (rows[level] ??= indent && `\n${indent.repeat(level)}`);
  let out: string[] = [];
  let length = 0;
  let level = 0;
  // What is right as it is, is taken in one piece. It begins here.
  let from = node.start;
  const take = (to: number, more = '') => {
    if (to > from) out.push(text.slice(from, to));
    if (more) out.push(more);
    length += to - from + more.length;
    from = to;
  };
  for (let at = from; ; at++) {
    const code = text.charCodeAt(at);
    if (code === QUOTE) at = afterQuotes(text, at) - 1;
    else if (isSpace(code)) {
      take(at);
      from = afterSpace(text, at);
      at = from - 1;
    } else if (code === OBJECT || code === ARRAY) {
      const next = afterSpace(text, at + 1);
      const isEmpty = text.charCodeAt(next) === code + 2;
      if (!isEmpty) level++;
      if (next > at + 1 || (indent && !isEmpty)) {
        take(at + 1, isEmpty ? '' : nextRow(level));
        from = next;
      }
      at = isEmpty ? next : next - 1;
    } else if (code === OBJECT + 2 || code === ARRAY + 2) {
      level--;
      if (indent) take(at, nextRow(level));
    } else if (indent && code === COMMA) take(at + 1, nextRow(level));
    else if (indent && code === COLON) take(at + 1, ' ');
    if (level === 0 || length + at - from >= PIECE) {
      take(at + 1);
      yield out.join('');
      if (level === 0) return;
      out = [];
      length = 0;
    }
  }
}

/** All of it in one, or its beginning: whoever needs only that says how many characters they want at `most`. */
export function printJson(node: JsonNode, indent: string, most = Infinity): string {
  const pieces: string[] = [];
  let length = 0;
  for (const piece of printed(node, indent)) {
    pieces.push(piece);
    length += piece.length;
    if (length >= most) break;
  }
  return pieces.join('').slice(0, most);
}
