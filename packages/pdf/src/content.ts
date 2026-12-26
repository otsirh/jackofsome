import {
  decodePDFRawStream, PDFArray, PDFDict, PDFName, PDFNumber, PDFOperatorNames, PDFRawStream, UnsupportedEncodingError,
  type PDFObject,
} from '@cantoo/pdf-lib';
import { KIND } from './bytes.ts';

/**
 * So many bytes of a stream are unpacked at most, if all of them have to be there at once. No drawing takes as many. But
 * a few kilobytes may hold gigabytes, and those would take the browser down.
 */
export const AT_ONCE = 2 ** 28;

/** What comes out of a stream first, up to `most` bytes. */
export function firstBytes(packed: ReturnType<typeof decodePDFRawStream>, most = AT_ONCE): Uint8Array {
  // Asked for in steps: the library makes room for as much as it is asked for, and there may be far less in the stream.
  for (let size = 512; ; size *= 2) {
    const bytes = packed.peekBytes(Math.min(size, most)) as Uint8Array;
    if (bytes.length < size) return bytes;
  }
}

/**
 * The drawing commands in a stream, unpacked. Throws if they cannot be had in full. Of a damaged
 * stream readers show all that comes before the damage, and with `upToDamage` that is the answer.
 */
export function unpacked(stream: PDFObject | undefined, { upToDamage = false } = {}): Uint8Array {
  // As in some blank pages: nothing was packed, and is said to be. Readers do not ask how, and see nothing.
  if (stream instanceof PDFRawStream && stream.contents.length === 0) return new Uint8Array();
  if (!(stream instanceof PDFRawStream) || isPredicted(stream)) throw new Error('This content cannot be read');
  let packed: (ReturnType<typeof decodePDFRawStream> & { buffer?: Uint8Array }) | undefined;
  try {
    packed = decodePDFRawStream(stream);
    const bytes = firstBytes(packed);
    if (bytes.length === AT_ONCE && !upToDamage) throw new Error('There is more in this content than there is room for');
    return bytes;
  } catch (error) {
    if (!upToDamage || error instanceof UnsupportedEncodingError) throw error;
    // pdf-lib keeps what it has unpacked so far, but has no way to ask for it. The rest of its buffer is zeros.
    const buffer = packed?.buffer ?? new Uint8Array();
    return buffer.subarray(0, buffer.findLastIndex((byte) => byte !== 0) + 1);
  }
}

/** Whether each byte is stored as its distance from a guess. pdf-lib does not undo that, and gives out the distances. */
function isPredicted({ dict }: PDFRawStream): boolean {
  const parms = dict.lookup(PDFName.of('DecodeParms'));
  const each = parms instanceof PDFArray ? parms.asArray().map((_, index) => parms.lookup(index)) : [parms];
  return each.some((one) => {
    const predictor = one instanceof PDFDict && one.lookup(PDFName.of('Predictor'));
    return predictor instanceof PDFNumber && predictor.asNumber() > 1;
  });
}

/** One after the other, with a line break between: the parts of a page's content may end in the middle of nothing, but not of a word. */
export function joined(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0]!;
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length + 1, 0)).fill(10);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length + 1;
  }
  return whole;
}

/** The name in the library for one that is written in a file or in a content. Any byte of it may stand there as a # and its number. */
export function nameOf(written: string): PDFName {
  if (!written.includes('#')) return PDFName.of(written);
  // Without a number after it a # is one, and what comes next is taken together with it, as in pdf.js.
  const read = written.replace(/#(?:([\da-f]{2})|[\da-f]?[^]?)/gi, (all, hex?: string) => (hex ? String.fromCharCode(parseInt(hex, 16)) : all));
  // The library reads a # once more by itself.
  return PDFName.of(read.replaceAll('#', '#23'));
}

/** White space does nothing but keep words apart. */
export const isSpace = (byte: number): boolean => KIND[byte] === 1;

/** The letters of a word as one number. */
const codeOf = (word: string) => Array.from(word).reduce((code, letter) => code * 256 + letter.charCodeAt(0), 0);
/**
 * Where pdf.js ends a word without a space behind it: once it has read one of these, it reads on only to a longer one. So
 * whatever lies on the way is in here too, as `BM` between `B` and `BMC`. What is no command stands for nothing.
 */
const KNOWN: ReadonlyMap<number, string> = new Map<number, string>([
  ...['BM', 'BD', 'true', 'fa', 'fal', 'fals', 'false', 'nu', 'nul', 'null'].map((word) => [codeOf(word), ''] as const),
  ...Object.values(PDFOperatorNames).map((word) => [codeOf(word), word] as const),
]);
/** The description of a small picture whose data is written in letters (ASCII 85), up to a ~ and a >. */
const IN_LETTERS = /\/(?:F|Filter)\s*\[?\s*\/(?:A85|ASCII85Decode)/;
const latin1 = new TextDecoder('latin1');

/**
 * Reads drawing commands one after the other, as pdf.js does, which shows the pages. The numbers, names, texts and lists
 * that a command needs are written before it. They are only stepped over, with care for what may hold any bytes. Where
 * pdf.js gives up on the page, as at the word `-q`, this steps over the word and goes on, as other readers do.
 */
export class Commands {
  /** The numbers written for the command, without those in a list. */
  readonly numbers: number[] = [];
  /**
   * Where a word begins right behind another one, as in `TjET` or `0cm`. Some programs save the space there. pdf.js tells
   * the two from each other, but Chrome and Preview take them for one word that means nothing.
   */
  readonly joints: number[] = [];
  /** Where the command begins, with all that is written for it, and where it ends. */
  from = 0;
  to = 0;
  /**
   * Whether there was a word that other readers may take for something else, and whether one of them began like a number: two
   * that stand together, one that is no command, or a number such as `5-3`.
   */
  hasOdd = false;
  hasOddNumber = false;
  // Where the last name stands. Most are names of fonts, and hardly any is ever asked for.
  private nameFrom = 0;
  private nameTo = 0;

  constructor(private readonly content: Uint8Array) {}

  /** The last name written for the command. */
  get name(): string {
    return String.fromCharCode(...this.content.subarray(this.nameFrom, this.nameTo));
  }

  /**
   * The next command. Undefined if there is none, and then `from` is where the last one ended:
   * whatever is written after it is for no command. A small picture written among the commands is
   * one command, ID, with all from the BI to the EI. One that never ends is none, and takes all the rest.
   */
  next(): string | undefined {
    this.numbers.length = 0;
    this.from = this.to;
    let word = this.word();
    let isPicture = false;
    // Readers step over a word that is no command.
    while (word === '' || word === 'BI') {
      isPicture ||= word === 'BI';
      this.hasOdd ||= !isPicture;
      word = this.word();
    }
    if (word !== 'ID' || !isPicture) return word;
    // What follows is data, not another word.
    if (this.joints.at(-1) === this.to) this.joints.pop();
    const end = this.afterData();
    this.to = end ?? this.content.length;
    return end === undefined ? undefined : word;
  }

  /** The next word that stands by itself, not in a text or a list, and is no number. It is empty if it is no command. */
  private word(): string | undefined {
    const { content, numbers } = this;
    const end = content.length;
    let lists = 0;
    let at = this.to;
    while (at < end) {
      const byte = content[at]!;
      if (isSpace(byte)) {
        at++;
      } else if (byte === 0x25) { // % starts a comment, up to the end of the line.
        while (at < end && content[at] !== 10 && content[at] !== 13) at++;
      } else if (byte === 0x28) { // ( starts a text.
        at = afterText(content, at);
      } else if (byte === 0x3c && content[at + 1] !== 0x3c) { // < starts a text written as hex digits.
        while (at < end && content[at] !== 0x3e) at++;
        at++;
      } else if (byte === 0x2f) { // / starts a name.
        this.nameFrom = at + 1;
        this.nameTo = at = afterWord(content, at + 1);
      } else if (KIND[byte] === 2) { // [ and << start a list, ] and >> end it.
        if (byte === 0x5b || byte === 0x3c) lists++;
        else if (lists > 0 && (byte === 0x5d || byte === 0x3e)) lists--;
        at += (byte === 0x3c || byte === 0x3e) && content[at + 1] === byte ? 2 : 1;
      } else if (lists > 0) {
        at = afterWord(content, at);
      } else if (byte > 0x39 || byte < 0x2b || byte === 0x2c) {
        return this.command(at);
      } else {
        const number = this.number(at);
        if (Number.isNaN(number)) return '';
        numbers.push(number);
        at = this.to;
      }
    }
    this.to = end;
    return undefined;
  }

  /** The word that begins here, empty if it is no command. */
  private command(from: number): string {
    const { content } = this;
    let code = content[from]!;
    let known = KNOWN.get(code);
    let at = from + 1;
    // One stray byte before a word is not a part of it.
    if (at < content.length && isStray(code) && !isStray(content[at]!)) {
      this.stopAt(at);
      return '';
    }
    for (; at < content.length && !KIND[content[at]!]; at++) {
      code = code * 256 + content[at]!;
      const longer = KNOWN.get(code);
      if (known !== undefined && longer === undefined) break;
      known = longer;
    }
    this.stopAt(at);
    return known ?? '';
  }

  /** The number that begins here. NaN if there is none, and then the whole word is stepped over. */
  private number(from: number): number {
    const { content } = this;
    const sign = content[from] === 0x2d ? -1 : 1;
    const start = content[from] === 0x2d || content[from] === 0x2b ? from + 1 : from;
    let at = start;
    // A second minus is passed over, and so is a line break before the digits.
    if (sign < 0 && content[at] === 0x2d) at++;
    while (content[at] === 10 || content[at] === 13) at++;
    let isOdd = at > start;
    let divisor = 0;
    if (content[at] === 0x2e) {
      divisor = 1;
      at++;
    }
    if (!isDigit(content[at])) {
      this.hasOdd = this.hasOddNumber = true;
      // A sign or a point alone is a zero.
      const isAlone = at >= content.length || KIND[content[at]!] !== 0;
      this.to = isAlone ? at : afterWord(content, from);
      return isAlone ? 0 : NaN;
    }
    let value = 0;
    for (; ; at++) {
      const byte = content[at]!;
      if (isDigit(byte)) {
        value = value * 10 + byte - 0x30;
        divisor *= 10;
      } else if (byte === 0x2e && divisor === 0) {
        divisor = 1;
      } else if (byte === 0x2d) { // So is a minus in the middle.
        isOdd = true;
      } else {
        break;
      }
    }
    if (this.stopAt(at) || isOdd) this.hasOdd = this.hasOddNumber = true;
    return (sign * value) / (divisor || 1);
  }

  /** A word or a number has ended here. Whether another one begins right behind it. */
  private stopAt(at: number): boolean {
    this.to = at;
    if (at >= this.content.length || KIND[this.content[at]!]) return false;
    this.joints.push(at);
    this.hasOdd = true;
    return true;
  }

  /**
   * Where a small picture ends, if it does. Its data may hold any bytes, the two letters that end it
   * as well, so the ones that count have a space or a line break after them, and then a command. If
   * none do, the last ones count.
   */
  private afterData(): number | undefined {
    const { content } = this;
    // Letters spell EI now and then, and a command after it.
    const inLetters = IN_LETTERS.test(latin1.decode(content.subarray(this.from, this.to)));
    const start = inLetters ? Math.max(content.indexOf(0x7e, this.to), this.to) : this.to;
    let end: number | undefined;
    for (let at = content.indexOf(0x45, start); at >= 0; at = content.indexOf(0x45, at + 1)) {
      const after = content[at + 2] ?? 32;
      if (content[at + 1] !== 0x49 || !KIND[after]) continue;
      end = at + 2;
      if (after !== 32 && after !== 10 && after !== 13) continue;
      if (content.subarray(end, end + 15).some((byte) => isStray(byte) && !isSpace(byte))) continue;
      const ahead = new Commands(content.subarray(end, end + 80));
      let word = ahead.word();
      // The data of one dark green is the two letters and a space, over and over.
      if (word === 'EI') continue;
      // Many a word begins like a command. So if others stand right behind it, they have to be known as well.
      while (word && ahead.joints.at(-1) === ahead.to) word = ahead.word() ?? word;
      if (word) break;
    }
    return end;
  }
}

/** Where a text in brackets ends. Brackets inside it come in pairs, or after a backslash. */
function afterText(content: Uint8Array, start: number): number {
  let open = 0;
  for (let at = start; at < content.length; at++) {
    const byte = content[at];
    if (byte === 0x5c) at++;
    else if (byte === 0x28) open++;
    else if (byte === 0x29 && --open === 0) return at + 1;
  }
  return content.length;
}

/** Where a name ends, and any other word at the latest: at white space or a mark. */
function afterWord(content: Uint8Array, start: number): number {
  let at = start;
  while (at < content.length && !KIND[content[at]!]) at++;
  return at;
}

const isDigit = (byte: number | undefined): boolean => byte !== undefined && byte >= 0x30 && byte <= 0x39;
/** Whether a byte is no letter, no digit and no sign. */
const isStray = (byte: number): boolean => byte < 0x20 || byte > 0x7f;
