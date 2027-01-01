import {
  decodePDFRawStream, mergeUint8Arrays, PDFArray, PDFDict, PDFName, PDFNumber, PDFOperatorNames, PDFRawStream, UnsupportedEncodingError,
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
  if (!(stream instanceof PDFRawStream)) throw new Error('This content cannot be read');
  const packing = packingOf(stream.dict);
  if (isPredicted(packing)) throw new Error('This content cannot be read');
  let packed: (ReturnType<typeof decodePDFRawStream> & { buffer?: Uint8Array }) | undefined;
  try {
    packed = decodePDFRawStream(PDFRawStream.of(packing, stream.contents));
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

/** The ways to pack bytes that have a short name too. It is for the small pictures among the commands, but pdf.js takes it for any stream. */
export const LONG = new Map<PDFObject | undefined, PDFName>(Object.entries({
  Fl: 'FlateDecode', LZW: 'LZWDecode', A85: 'ASCII85Decode', AHx: 'ASCIIHexDecode', RL: 'RunLengthDecode',
}).map(([short, long]) => [PDFName.of(short), PDFName.of(long)]));

/**
 * What says how a stream is packed: as pdf.js reads it, and in the words that pdf-lib knows. The entries have short names as
 * well, and pdf.js goes by those first. It takes a name or a list of them. With anything else there the bytes count as they are.
 */
function packingOf(dict: PDFDict): PDFDict {
  const said = (short: string, long: string) => dict.lookup(PDFName.of(dict.get(PDFName.of(short), true) ? short : long));
  const inFull = (way: PDFObject | undefined) => LONG.get(way) ?? way ?? null;
  const way = said('F', 'Filter');
  if (!(way instanceof PDFName || way instanceof PDFArray)) return dict.context.obj({});
  const Filter = way instanceof PDFName ? inFull(way) : way.asArray().map((_, index) => inFull(way.lookup(index)));
  return dict.context.obj({ Filter, DecodeParms: said('DP', 'DecodeParms') });
}

/** Whether each byte is stored as its distance from a guess. pdf-lib does not undo that, and gives out the distances. */
function isPredicted(packing: PDFDict): boolean {
  const parms = packing.lookup(PDFName.of('DecodeParms'));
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

/** Writes something else in some places of a stream, whoever it is that leads to it. */
export function replaceIn(stream: PDFRawStream, places: { from: number; to: number; bytes: Uint8Array }[]): void {
  const content = unpacked(stream);
  const pieces: Uint8Array[] = [];
  let read = 0;
  for (const { from, to, bytes } of places.sort((one, other) => one.from - other.from)) {
    pieces.push(content.subarray(read, from), bytes);
    read = to;
  }
  const { dict } = stream;
  for (const key of ['F', 'DecodeParms', 'DP']) dict.delete(PDFName.of(key));
  dict.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
  stream.updateContents(dict.context.flateStream(mergeUint8Arrays([...pieces, content.subarray(read)])).getContents());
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
  ...['BM', 'BD', 'fa', 'fal', 'fals', 'nu', 'nul', 'null'].map((word) => [codeOf(word), ''] as const),
  ...['true', 'false', ...Object.values(PDFOperatorNames)].map((word) => [codeOf(word), word] as const),
]);
/**
 * How many things each command takes, of the numbers, names, texts and lists that are written before it. Those that are not in
 * here set a color by its parts, and take all there are.
 */
const TAKES: ReadonlyMap<string, number> = new Map(Object.entries({
  0: 'q Q h W W* n S s f F f* B B* b b* BT ET T* EMC BX EX ID',
  1: 'w J j M i ri gs cs CS g G sh Do Tc Tw Tz TL Tr Ts Tj TJ \' BMC MP EI',
  2: 'm l d Tf Td TD BDC DP d0',
  3: 'rg RG "',
  4: 're v y k K',
  6: 'c cm Tm d1',
}).flatMap(([count, words]) => words.split(' ').map((word) => [word, Number(count)] as const)));

/** Something that is written for a command, up to whatever comes after it. */
interface Operand {
  from: number;
  to: number;
  /** If it is one. */
  number?: number;
}

/** The description of a small picture whose data is written in letters (ASCII 85), up to a ~ and a >. */
const IN_LETTERS = /\/(?:F|Filter)\s*\[?\s*\/(?:A85|ASCII85Decode)/;
const latin1 = new TextDecoder('latin1');

/**
 * Reads drawing commands one after the other, as pdf.js does, which shows the pages. The numbers, names, texts and lists
 * that a command needs are written before it. They are only stepped over, with care for what may hold any bytes. Where
 * pdf.js gives up on the page, as at the word `-q`, this steps over the word and goes on, as other readers do.
 *
 * If there is more before a command than it takes, only the last of it is its own. The rest is for the next commands that have
 * too little. pdf.js and Preview do it like this, but Chrome does not.
 */
export class Commands {
  /** The numbers that the command takes, without those in a list. */
  readonly numbers: number[] = [];
  /** Whether there is less than it takes. Then readers pass over it. */
  lacks = false;
  /**
   * Where a word begins right behind another one, as in `TjET` or `0cm`. Some programs save the space there. pdf.js tells
   * the two from each other, but Chrome and Preview take them for one word that means nothing.
   */
  readonly joints: number[] = [];
  /** Where the command begins, with all that is written before it, and where it ends. */
  from = 0;
  to = 0;
  /**
   * Whether there was a word that other readers may take for something else, and whether one of them began like a number: two
   * that stand together, one that is no command, or a number such as `5-3`. Of a command with too little before it they make
   * different things as well.
   */
  hasOdd = false;
  hasOddNumber = false;
  // Where the last name stands. Most are names of fonts, and hardly any is ever asked for.
  private nameFrom = 0;
  private nameTo = 0;
  /** How many things are written before the command, and where its own word begins. */
  private count = 0;
  private wordFrom = 0;
  /** Where each of them begins, if anybody asks. For nearly all commands their number is right, and that is enough. */
  private starts?: number[];
  /** What was too much for the commands so far. */
  private readonly spare: Operand[] = [];
  /** What the command takes, if that is not all that is written before it, and nothing else. */
  private taken?: Operand[];

  constructor(private readonly content: Uint8Array) {}

  /** The last name that the command takes. */
  get name(): string {
    return String.fromCharCode(...this.content.subarray(this.nameFrom, this.nameTo));
  }

  /** Where that stands, from behind its slash. Undefined if there is none. */
  get nameAt(): [from: number, to: number] | undefined {
    return this.nameFrom > 0 ? [this.nameFrom, this.nameTo] : undefined;
  }

  /** The command with what it takes, as it is written in the content. */
  get said(): Uint8Array {
    const { content, taken } = this;
    if (!taken) return content.subarray(this.from, this.to);
    return joined([...taken.map(({ from, to }) => content.subarray(from, to)), content.subarray(this.wordFrom, this.to)]);
  }

  /** Where each of the texts is written that the command takes, also those in a list: from its bracket to behind the one that ends it. */
  get texts(): [from: number, to: number][] {
    const { content } = this;
    const found: [from: number, to: number][] = [];
    for (const { from, to } of this.taken ?? [{ from: this.from, to: this.wordFrom }]) {
      for (let at = from; at < to;) {
        const byte = content[at]!;
        const isNumbers = byte === 0x3c && content[at + 1] !== 0x3c;
        if (byte === 0x28 || isNumbers) {
          const end = isNumbers ? (content.indexOf(0x3e, at) + 1 || to) : afterText(content, at);
          found.push([at, end]);
          at = end;
        } else if (byte === 0x25) {
          while (at < to && content[at] !== 10 && content[at] !== 13) at++;
        } else {
          at = byte === 0x2f ? afterWord(content, at + 1) : at + 1;
        }
      }
    }
    return found;
  }

  /** Whether some of what is written up to here is for no command yet, or was not for the one that it is written before. */
  get hasSpare(): boolean {
    return this.taken !== undefined || this.spare.length > 0;
  }

  /**
   * The next command. Undefined if there is none, and then `from` is where the last one ended:
   * whatever is written after it is for no command. A small picture written among the commands is
   * one command, ID, with all from the BI to the EI. One that never ends is none, and takes all the rest.
   */
  next(): string | undefined {
    this.numbers.length = this.count = this.nameFrom = this.nameTo = 0;
    this.taken = undefined;
    this.lacks = false;
    this.from = this.to;
    let word = this.word();
    let picture: { from: number; count: number } | undefined;
    // Readers step over a word that is no command.
    while (word === '' || word === 'BI') {
      if (word === 'BI') picture ??= { from: this.wordFrom, count: this.count };
      this.hasOdd ||= !picture;
      word = this.word();
    }
    if (word === 'ID' && picture) {
      // What follows is data, not another word.
      if (this.joints.at(-1) === this.to) this.joints.pop();
      const end = this.afterData();
      this.to = end ?? this.content.length;
      if (end === undefined) return undefined;
      // What stands between the two describes the picture, and is for no command.
      this.count = picture.count;
      this.wordFrom = picture.from;
    }
    const takes = word === undefined ? undefined : TAKES.get(word);
    if (takes !== undefined && takes !== this.count) this.take(takes);
    return word;
  }

  /** Gives the command what it takes, if there is more or less than that before it. */
  private take(takes: number): void {
    const { content, numbers, spare, from, wordFrom } = this;
    const again = new Commands(content.subarray(from, wordFrom));
    const starts: number[] = again.starts = [];
    while (again.word() !== undefined);
    const each = again.numbers.values();
    const written = starts.map((start, index): Operand => {
      const first = content[from + start]!;
      const isNumber = first >= 0x2b && first <= 0x39 && first !== 0x2f;
      return { from: from + start, to: from + (starts[index + 1] ?? wordFrom - from), number: isNumber ? each.next().value : undefined };
    });
    const extra = Math.max(0, written.length - takes);
    for (const one of written.slice(0, extra)) spare.push(one);
    const taken = written.slice(extra);
    while (taken.length < takes && spare.length > 0) taken.unshift(spare.pop()!);
    this.taken = taken;
    this.lacks = taken.length < takes;
    if (written.length < takes) this.hasOdd = this.hasOddNumber = true;

    numbers.length = this.nameFrom = this.nameTo = 0;
    for (const { from, number } of taken) {
      if (number !== undefined) numbers.push(number);
      if (content[from] !== 0x2f) continue;
      this.nameFrom = from + 1;
      this.nameTo = afterWord(content, from + 1);
    }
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
        if (lists === 0) this.met(at);
        at = afterText(content, at);
      } else if (byte === 0x3c && content[at + 1] !== 0x3c) { // < starts a text written as hex digits.
        if (lists === 0) this.met(at);
        while (at < end && content[at] !== 0x3e) at++;
        at++;
      } else if (byte === 0x2f) { // / starts a name.
        const from = at + 1;
        at = afterWord(content, from);
        if (lists === 0) {
          this.met(from - 1);
          this.nameFrom = from;
          this.nameTo = at;
        }
      } else if (KIND[byte] === 2) { // [ and << start a list, ] and >> end it.
        if (byte === 0x5b || byte === 0x3c) {
          if (lists === 0) this.met(at);
          lists++;
        } else if (lists > 0 && (byte === 0x5d || byte === 0x3e)) {
          lists--;
        }
        at += (byte === 0x3c || byte === 0x3e) && content[at + 1] === byte ? 2 : 1;
      } else if (lists > 0) {
        at = afterWord(content, at);
      } else if (byte > 0x39 || byte < 0x2b || byte === 0x2c) {
        return this.command(at);
      } else {
        const number = this.number(at);
        if (Number.isNaN(number)) return '';
        numbers.push(number);
        this.met(at);
        at = this.to;
      }
    }
    this.to = end;
    return undefined;
  }

  /** The word that begins here, empty if it is no command. */
  private command(from: number): string {
    const { content } = this;
    this.wordFrom = from;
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
    if (known !== 'true' && known !== 'false') return known ?? '';
    // These are not commands, but something that one takes.
    this.met(from);
    return '';
  }

  /** Something begins here that a command can take. */
  private met(at: number): void {
    this.count++;
    this.starts?.push(at);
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
