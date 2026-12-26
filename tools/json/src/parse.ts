import { BLANK, lookOf, UNSEEN } from '@jackofsome/kit';

/**
 * Our own parser instead of JSON.parse, for three reasons: it says where and
 * why a text is broken, it keeps numbers exactly as written (JSON.parse turns
 * 12345678901234567890 into 12345678901234567000), and it notices repeated keys.
 */
export type JsonNode =
  | { kind: 'object'; entries: JsonEntry[] }
  | { kind: 'array'; items: JsonNode[] }
  /** `raw` is the source text, quotes included. */
  | { kind: 'string'; raw: string; value: string }
  | { kind: 'number' | 'boolean' | 'null'; raw: string };

export interface JsonEntry {
  key: string;
  raw: string;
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
  | 'look-alike';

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
const SPACE = /[ \t\r\n]*/y;
/** What is taken for a space too, because it is as empty as one, or cannot be seen at all. */
const ODD_SPACE = new RegExp(`(?![\t\r\n])[${BLANK}${UNSEEN}]`, 'uy');
const EVERY_ODD_SPACE = new RegExp(ODD_SPACE, 'gu');
const ANY_SPACE = new RegExp(`[ ${BLANK}${UNSEEN}]*`, 'uy');
/** The rest of a word or a number that only seems to have an end here, because what stands before the rest cannot be seen. */
const GOES_ON = new RegExp(`(?:(?![\t\r\n])[${UNSEEN}])+[\\p{L}\\p{N}_$.+-]`, 'uy');
const PLAIN = /[^"\\\u0000-\u001f]*/y;
/** All up to the next space or sign, as a person sees it. No word is longer, and no number that anybody wrote by hand. */
const STRETCH = new RegExp(`[^ \\n\\r${BLANK},:{}[\\]"，、،：｛｝［］＂]{0,100}`, 'uy');
const WORD_OR_NUMBER = new RegExp(`^(?:true|false|null|${NUMBER.source})$`);
const ESCAPES: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };

export function parseJson(source: string): ParseResult {
  try {
    return { ok: true, ...new Parser(source).run() };
  } catch (error) {
    if (!(error instanceof ParseFailure)) throw error;
    const { code, offset, needed } = error;
    const lines = source.slice(0, offset).split(/\r\n?|\n/);
    // A byte order mark at the start of the text cannot be seen.
    const before = count(lines.at(-1)!.replace(/^\ufeff/, ''));
    const [found = ''] = characters(source.slice(offset, offset + 100));
    return { ok: false, problem: { code, offset, line: lines.length, column: before + 1, found, ...(needed && { needed }) } };
  }
}

/**
 * Makes ordinary spaces of all that stands between the parts and can only be meant as one: the stretch of the text that this
 * changes, and what it becomes. It goes only as far as the next other mistake. After that nobody can tell what is inside
 * quotes, and there every character has to stay as it is.
 */
export function ordinarySpaces(source: string): { start: number; end: number; text: string } | null {
  const parser = new Parser(source, ANY_SPACE);
  try {
    parser.run();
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

/** A text that is parsed when somebody first asks what is in it, and only once. */
export function parseLater(source: string): { source: string; parsed: () => ParseResult } {
  let result: ParseResult | undefined;
  return { source, parsed: () => (result ??= parseJson(source)) };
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
  return text.length - rest.length + characters(rest).length;
}

/** An emoji or a letter with its accent is one character, as it is for the cursor in a text box. */
export function characters(text: string): string[] {
  // Firefox before version 125 has no Segmenter. An emoji made of several counts as several there.
  if (!Intl.Segmenter) return text.match(/.\p{M}*/gsu) ?? [];
  return Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);
}

class Parser {
  private position = 0;
  private duplicates = new Set<string>();
  private readonly source: string;
  private readonly spaces: RegExp;
  /** Where there are others than JSON has: each time from the first of them to the last. Read by its rules, a text has none. */
  readonly oddSpaces: { offset: number; found: string }[] = [];

  constructor(source: string, spaces = SPACE) {
    this.source = source;
    this.spaces = spaces;
  }

  run(): ParseSuccess {
    if (this.source.startsWith('\ufeff')) this.position = 1;
    this.space();
    if (this.position === this.source.length) this.fail('empty');
    const node = this.value(0);
    this.space();
    if (this.position < this.source.length) {
      this.notSeen();
      this.fail('extra-content');
    }
    return { node, duplicateKeys: [...this.duplicates] };
  }

  private value(depth: number): JsonNode {
    if (depth > MAX_DEPTH) this.fail('too-deep');
    const char = this.source[this.position];
    if (char === '{') return this.object(depth);
    if (char === '[') return this.array(depth);
    if (char === '"') return { kind: 'string', ...this.string() };
    if (char !== undefined && /[-\d]/.test(char)) return this.number();
    const start = this.position;
    const word = this.match(WORD);
    if (!this.match(GOES_ON)) {
      if (word === 'true' || word === 'false') return { kind: 'boolean', raw: word };
      if (word === 'null') return { kind: 'null', raw: word };
    }
    this.position = start;
    this.notSeen();
    this.lookAlike(start);
    this.position = start;
    this.unexpected('{[');
  }

  private object(depth: number): JsonNode {
    const entries: JsonEntry[] = [];
    const seen = new Set<string>();
    this.position++;
    this.space();
    if (this.take('}')) return { kind: 'object', entries };
    for (;;) {
      if (this.source[this.position] !== '"') this.notAKey();
      const { raw, value: key } = this.string();
      if (seen.has(key)) this.duplicates.add(key);
      seen.add(key);
      this.space();
      if (!this.take(':')) this.unexpected(':', 'missing-colon');
      this.space();
      entries.push({ key, raw, value: this.value(depth + 1) });
      if (!this.separator('}')) return { kind: 'object', entries };
    }
  }

  private array(depth: number): JsonNode {
    const items: JsonNode[] = [];
    this.position++;
    this.space();
    if (this.take(']')) return { kind: 'array', items };
    for (;;) {
      items.push(this.value(depth + 1));
      if (!this.separator(']')) return { kind: 'array', items };
    }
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

  private string(): { raw: string; value: string } {
    const start = this.position++;
    let value = '';
    for (;;) {
      value += this.match(PLAIN);
      const char = this.source[this.position];
      if (char === '"') {
        this.position++;
        return { raw: this.source.slice(start, this.position), value };
      }
      if (char === undefined || char === '\n' || char === '\r') this.fail('unclosed-string', start);
      if (char !== '\\') this.fail('control-character');
      const escape = this.source[this.position + 1] ?? '';
      if (escape === 'u') {
        const code = this.source.slice(this.position + 2, this.position + 6);
        if (!/^[\da-fA-F]{4}$/.test(code)) this.fail('bad-escape');
        value += String.fromCharCode(parseInt(code, 16));
        this.position += 6;
      } else {
        if (!(escape in ESCAPES)) this.fail('bad-escape');
        value += ESCAPES[escape];
        this.position += 2;
      }
    }
  }

  private number(): JsonNode {
    const start = this.position;
    const raw = this.match(NUMBER);
    const end = this.position;
    // Catches 007, 1. and 12abc, which start like a number but are not one.
    if (raw === '' || this.match(WORD) !== '' || this.match(GOES_ON) !== '') {
      this.lookAlike(start);
      this.fail('bad-number', start);
    }
    this.position = end;
    return { kind: 'number', raw };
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
    const start = this.position;
    const spaces = this.match(this.spaces);
    const odd = this.spaces === SPACE ? null : /[^ \t\r\n](?:.*[^ \t\r\n])?/s.exec(spaces);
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
 * `indent` is the text for one level; empty means everything on one line. To write out a large text takes about as long as to
 * read it, so whoever needs only its beginning says how many characters they want at `most`.
 */
export function printJson(node: JsonNode, indent: string, most = Infinity): string {
  const out: string[] = [];
  const colon = indent ? ': ' : ':';
  const write = (current: JsonNode, level: number): void => {
    if (current.kind !== 'object' && current.kind !== 'array') {
      out.push(current.raw);
      return;
    }
    const [open, close] = current.kind === 'object' ? '{}' : '[]';
    const children = current.kind === 'object' ? current.entries : current.items;
    out.push(open!);
    // Each piece has at least one character, so there is enough after `most` of them.
    for (let index = 0; index < children.length && out.length <= most; index++) {
      const child = children[index]!;
      if (index > 0) out.push(',');
      if (indent) out.push('\n', indent.repeat(level + 1));
      if ('raw' in child && 'value' in child && 'key' in child) {
        out.push(child.raw, colon);
        write(child.value, level + 1);
      } else {
        write(child as JsonNode, level + 1);
      }
    }
    if (indent && children.length > 0) out.push('\n', indent.repeat(level));
    out.push(close!);
  };
  write(node, 0);
  return out.join('').slice(0, most);
}

/** The path to a child, the way it is written in JavaScript. */
export function childPath(parent: string, key: string | number): string {
  if (typeof key === 'number') return `${parent}[${key}]`;
  if (/^[\p{ID_Start}_$][\p{ID_Continue}$]*$/u.test(key)) return parent ? `${parent}.${key}` : key;
  return `${parent}[${JSON.stringify(key)}]`;
}
