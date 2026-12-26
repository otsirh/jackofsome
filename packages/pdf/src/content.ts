import {
  decodePDFRawStream, PDFArray, PDFDict, PDFName, PDFNumber, PDFOperatorNames, PDFRawStream, UnsupportedEncodingError,
  type PDFObject,
} from '@cantoo/pdf-lib';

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

/** The name in the library for one that is written in a content. Any byte of it may stand there as a # and its number. */
export const nameOf = (written: string): PDFName => PDFName.of(written.replace(/#([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))));

/** What a byte is to the reader of drawing commands: 1 for white space, 2 for a mark that ends a word. */
const KIND = new Uint8Array(256);
for (const byte of [0, 9, 10, 12, 13, 32]) KIND[byte] = 1;
for (const mark of '()<>[]{}/%') KIND[mark.charCodeAt(0)] = 2;

/** White space does nothing but keep words apart. */
export const isSpace = (byte: number): boolean => KIND[byte] === 1;

const KNOWN: ReadonlySet<string> = new Set(Object.values(PDFOperatorNames));
/** The description of a small picture whose data is written in letters (ASCII 85), up to a ~ and a >. */
const IN_LETTERS = /\/(?:F|Filter)\s*\[?\s*\/(?:A85|ASCII85Decode)/;
const latin1 = new TextDecoder('latin1');

/**
 * Reads drawing commands one after the other. The numbers, names, texts and lists that a command
 * needs are written before it. They are only stepped over, with care for what may hold any bytes.
 */
export class Commands {
  /** The numbers written for the command. */
  readonly numbers: number[] = [];
  /** Where the command begins, with all that is written for it, and where it ends. */
  from = 0;
  to = 0;
  /** Whether a word came along that is no command, and whether one of them began like a number. Some readers know what was meant. */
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
    while (word !== undefined && (word === 'BI' || !KNOWN.has(word))) {
      isPicture ||= word === 'BI';
      this.hasOdd ||= !isPicture;
      this.hasOddNumber ||= !isPicture && /^[-+.\d]/.test(word);
      word = this.word();
    }
    if (word !== 'ID' || !isPicture) return word;
    const end = this.afterData();
    this.to = end ?? this.content.length;
    return end === undefined ? undefined : word;
  }

  /** The next word that is not a number and stands by itself, not in a text or a list. */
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
        this.nameFrom = ++at;
        while (at < end && !KIND[content[at]!]) at++;
        this.nameTo = at;
      } else if (KIND[byte] === 2) { // [ and << start a list, ] and >> end it.
        if (byte === 0x5b || byte === 0x3c) lists++;
        else if (lists > 0 && (byte === 0x5d || byte === 0x3e)) lists--;
        at += (byte === 0x3c || byte === 0x3e) && content[at + 1] === byte ? 2 : 1;
      } else {
        const from = at;
        while (at < end && !KIND[content[at]!]) at++;
        const number = numberAt(content, from, at);
        if (!Number.isNaN(number)) {
          numbers.push(number);
        } else if (lists === 0) {
          this.to = at;
          // No command has more than three letters, and in a damaged file a word may have a million.
          return String.fromCharCode(...content.subarray(from, Math.min(at, from + 4)));
        }
      }
    }
    this.to = end;
    return undefined;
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
      const ahead = content.subarray(end, end + 80);
      if (ahead.subarray(0, 15).every((byte) => byte < 0x80) && KNOWN.has(new Commands(ahead).word() ?? '')) break;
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

/** The number written in these bytes, or NaN if they are a word. */
function numberAt(content: Uint8Array, from: number, to: number): number {
  let at = from;
  const sign = content[at] === 0x2d ? -1 : 1;
  if (content[at] === 0x2d || content[at] === 0x2b) at++;
  let value = 0;
  let digits = 0;
  let divisor = 0;
  for (; at < to; at++) {
    const byte = content[at]!;
    if (byte === 0x2e && divisor === 0) {
      divisor = 1;
    } else if (byte >= 0x30 && byte <= 0x39) {
      value = value * 10 + byte - 0x30;
      divisor *= 10;
      digits++;
    } else {
      return NaN;
    }
  }
  return digits > 0 ? (sign * value) / (divisor || 1) : NaN;
}
