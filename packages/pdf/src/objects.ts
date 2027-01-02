import {
  mergeUint8Arrays, PDFArray, PDFBool, PDFCatalog, PDFDict, PDFHexString, PDFInvalidObject, PDFName, PDFNull, PDFNumber, PDFObject, PDFPageLeaf,
  PDFPageTree, PDFRawStream, PDFRef, PDFString, type PDFContext,
} from '@cantoo/pdf-lib';
import { asBytes, asText, KIND } from './bytes.ts';
import { nameOf } from './content.ts';

/**
 * Something that pdf.js cannot read, so nobody has seen it. Any other kind of error is not about the file: there is no
 * room for something, or nobody can tell what pdf.js makes of it. Such a file is not saved.
 */
export class Unreadable extends Error {}
/** The file ends in the middle of a list or a dictionary. */
export class CutOff extends Unreadable {}
/** The list of contents leads to a place where something else is. For pdf.js that is a reason not to trust the list. */
export class Misplaced extends Unreadable {}

/**
 * Something in a file that is no value: a bracket, a command, or a word that means nothing. Where a value belongs, it is
 * not the same as nothing: with `/Font Foo` pdf.js shows no text on a page, and without a font it takes one of its own.
 * No other reader can do anything with it, and most lose all that is around it. So `true` is written in its place, and
 * of that pdf.js makes the same: something is there, and it is of no use.
 */
export class Word extends PDFObject {
  constructor(readonly text: string) {
    super();
  }

  override clone(): this {
    return this;
  }
  override toString(): string {
    return String(PDFBool.True);
  }
  override sizeInBytes(): number {
    return PDFBool.True.sizeInBytes();
  }
  override copyBytesInto(buffer: Uint8Array, offset: number): number {
    return PDFBool.True.copyBytesInto(buffer, offset);
  }
}

/**
 * An object that cannot be read, for the new file. What is written of it stays there as it is, because nobody can say that
 * there is nothing in it. But something else comes after it there, and a list or a stream that has no end could find one,
 * and show what nobody has seen. So a bracket is put in front that ends nothing, and no reader gets past that.
 */
export const unreadable = (written: Uint8Array = new Uint8Array()): PDFInvalidObject => PDFInvalidObject.of(mergeUint8Arrays([asBytes(') '), written]));

/** After the last piece there is always this one. */
const END = new Word('');
const LIST = new Word('[');
const LIST_END = new Word(']');
const DICTIONARY = new Word('<<');
const DICTIONARY_END = new Word('>>');

/** What can be read at a time. A number stays one until it is known not to be a part of a reference. */
export type Piece = number | PDFObject;

export const isWord = (piece: Piece, text: string): boolean => piece instanceof Word && piece.text === text;
export const isInteger = (piece: Piece): piece is number => typeof piece === 'number' && Number.isInteger(piece);
/** The number in an object, if that is a whole one. */
export const integerIn = (object: PDFObject | undefined): number | undefined => {
  const number = object instanceof PDFNumber ? object.asNumber() : NaN;
  return Number.isInteger(number) ? number : undefined;
};
export const asObject = (piece: Piece): PDFObject => (typeof piece === 'number' ? PDFNumber.of(piece) : piece);

/** What is around the objects of a file. */
export interface Around {
  readonly context: PDFContext;
  /** What a reference leads to. Undefined if there is nothing. */
  look(ref: PDFRef): PDFObject | undefined;
  /** A reference that is written with these numbers, as it counts in this file. */
  refTo(number: number, generation: number): PDFRef;
}

/** The object itself, or the one that it points to. */
export const follow = (object: PDFObject | undefined, around: Around) => (object instanceof PDFRef ? around.look(object) : object);

/** What a dictionary has under the first of these names that is in it at all, even if there it has nothing. */
export function valueIn(dict: PDFDict, around: Around, ...names: PDFName[]): PDFObject | undefined {
  const name = names.find((name) => dict.get(name, true));
  return name && follow(dict.get(name, true), around);
}

const name = PDFName.of;
const TYPE = name('Type');
const LENGTH = name('Length');
const NAME = name('Name');
const [F, FILTER, DP, PARMS] = [name('F'), name('Filter'), name('DP'), name('DecodeParms')];
const CRYPT = name('Crypt');
/** The name for what is not locked. */
export const IDENTITY = name('Identity');

/** One of the ways in which a stream is packed, and what it needs to know. */
export type Way = [way: PDFName, parms: PDFObject | undefined];

/** In which ways a stream is packed, one on top of the other. */
export function waysOf(dict: PDFDict, around: Around): Way[] {
  const ways = valueIn(dict, around, F, FILTER);
  const parms = valueIn(dict, around, DP, PARMS);
  if (ways instanceof PDFName) return [[ways, parms]];
  if (!(ways instanceof PDFArray)) return [];
  return ways.asArray().map((item, index) => {
    const way = follow(item, around);
    if (!(way instanceof PDFName)) throw new Unreadable('This is no way to pack a stream');
    return [way, parms instanceof PDFArray ? follow(parms.get(index), around) : undefined];
  });
}

/**
 * Says in full how a stream is packed. There are short names for that, for the small pictures among the commands of a page,
 * and pdf.js goes by them in every stream, and first. Nobody else does: not pdf-lib, nor whoever packs the stream in another
 * way and says so by the long names, nor most readers of the new file.
 */
function sayInFull(dict: PDFDict, around: Around): void {
  const way = valueIn(dict, around, F);
  // It may also name a file that has the content. pdf.js then takes what is here as it is, and most others do not mind it.
  if (dict.get(F, true) && !(way instanceof PDFName || way instanceof PDFArray)) return;
  for (const [short, long] of [[F, FILTER], [DP, PARMS]] as const) {
    const value = dict.get(short, true);
    if (!value) continue;
    dict.set(long, value);
    dict.delete(short);
  }
}

/** What a stream has in it without the end of its last line, if the file is wrong about its length. */
const bare = new WeakMap<PDFRawStream, () => Uint8Array>();

/**
 * What is in a stream that is a file of its own. If the length of a stream is said wrong, pdf.js takes the end of the line
 * before its last word for a part of it, and so does the `Reader`: two parts of a page may be held apart by just that. But
 * an attached file would get longer, and out of a locked document by a byte that nobody has written.
 */
export const fileIn = (stream: PDFRawStream): Uint8Array => bare.get(stream)?.() ?? stream.contents;

/** Puts something else into a stream, and says in which ways that is packed. */
export function refill(stream: PDFRawStream, contents: Uint8Array, ways: Way[]): void {
  const { dict } = stream;
  const say = (key: PDFName, values: (PDFObject | undefined)[]) => {
    if (!values.some((value) => value && value !== PDFNull)) dict.delete(key);
    else dict.set(key, values.length === 1 ? values[0]! : dict.context.obj(values.map((value) => value ?? PDFNull)));
  };
  say(FILTER, ways.map(([way]) => way));
  say(PARMS, ways.map(([, parms]) => parms));
  stream.updateContents(contents);
  bare.delete(stream);
}

/** Unlocks what is in one object. A stream may say itself in which way it is locked, and `named` goes by that. */
export interface Key {
  text(locked: Uint8Array): Uint8Array;
  stream(locked: Uint8Array, dict: PDFDict): Uint8Array;
  named(locked: Uint8Array, way: PDFName): Uint8Array;
}

/**
 * Reads the objects in these bytes one after the other, exactly as pdf.js does (its classes Lexer and Parser). pdf.js
 * forgives much, and what it makes of an odd spelling is what the person has seen. pdf-lib has a reader of its own,
 * which gives up on some of them, and takes others in another way.
 */
export class Reader {
  /** Unlocks what is read from here on. */
  key?: Key;
  /** Where the content of the last stream is. */
  content?: { from: number; to: number };

  // The next two pieces. pdf.js always reads that far ahead, and what it cannot read there spoils what comes before it.
  private one: Piece;
  private two: Piece;
  /** Where the bytes go on after those two. */
  private at: number;
  private hasOpenText = false;

  constructor(
    private readonly around: Around,
    readonly bytes: Uint8Array,
    from: number,
    private readonly end = bytes.length,
    /** `noStreams`: of a stream only its dictionary is read. `openEnded`: a list that is cut off is taken as far as it goes. */
    private readonly how: { noStreams?: boolean; openEnded?: boolean } = {},
  ) {
    this.at = from;
    this.one = this.piece();
    this.two = this.piece();
  }

  /** The next value, or a word that is none. */
  next(): Piece {
    const { one } = this;
    this.advance();
    if (one === LIST) return this.list();
    if (one === DICTIONARY) return this.dictionary();
    if (one instanceof Word) {
      // Here pdf.js would read a small picture, as if this were the content of a page.
      if (one.text === 'BI') throw new Error('Nobody can tell what this is');
      return one;
    }
    if (isInteger(one) && isInteger(this.one) && isWord(this.two, 'R')) {
      const generation = this.one;
      this.advance();
      this.advance();
      return this.around.refTo(one, generation);
    }
    const isLocked = this.key && (one instanceof PDFString || one instanceof PDFHexString);
    // In hex no byte means anything. pdf-lib would write a bracket or a backslash as it is, and the text would end there.
    return isLocked ? PDFHexString.fromBytes(this.key!.text(one.asBytes())) : one;
  }

  /** Whether the last value is a text that nothing ends, so that it goes on up to the end. */
  get isOpenText(): boolean {
    return this.hasOpenText && this.one === END;
  }

  private advance(): void {
    this.one = this.two;
    // In the content of a page this word stands before the bytes of a small picture, so nothing is read ahead there.
    this.two = this.one instanceof Word && this.one.text === 'ID' ? PDFNull : this.piece();
  }

  private list(): PDFArray {
    const list = PDFArray.withContext(this.around.context);
    while (this.one !== LIST_END && this.one !== END) list.push(asObject(this.next()));
    this.close();
    return list;
  }

  private dictionary(): PDFDict | PDFRawStream {
    const entries = new Map<PDFName, PDFObject>();
    while (this.one !== DICTIONARY_END && this.one !== END) {
      const key = this.one;
      this.advance();
      // Whatever stands where a name has to be is passed over, piece by piece.
      if (key instanceof PDFName && this.one !== END) entries.set(key, asObject(this.next()));
    }
    const type = entries.get(TYPE);
    const kind = type === name('Catalog') ? PDFCatalog : type === name('Pages') ? PDFPageTree : type === name('Page') ? PDFPageLeaf : PDFDict;
    const dict = kind.fromMapWithContext(entries, this.around.context);
    if (this.one !== END && isWord(this.two, 'stream')) return this.how.noStreams ? dict : this.stream(dict);
    this.close();
    return dict;
  }

  /** Steps over the bracket that ends a list or a dictionary. */
  private close(): void {
    if (this.one !== END) this.advance();
    else if (!this.how.openEnded) throw new CutOff('The file ends before the list does');
  }

  private stream(dict: PDFDict): PDFRawStream {
    const { around, bytes, end } = this;
    // The content begins on the next line.
    let from = this.at;
    while (from < end && bytes[from] !== 10 && bytes[from] !== 13) from++;
    from += bytes[from] === 13 && bytes[from + 1] === 10 ? 2 : 1;
    // Its length is right only if the word for its end comes after that. Otherwise the first one counts that is found.
    let to = from + (integerIn(valueIn(dict, around, LENGTH)) ?? 0);
    const isRight = this.isEnding(to);
    if (!isRight) to = this.nextEnding(from);
    this.at = to;
    this.piece();
    this.advance();
    this.advance();

    this.content = { from, to: Math.max(from, to) };
    sayInFull(dict, around);
    const unlock = this.keyTo(dict);
    const stream = PDFRawStream.of(dict, unlock(bytes.slice(from, this.content.to)));
    if (!isRight) {
      const [ending] = /(?:\r?\n|\r)?$/.exec(asText(bytes.subarray(Math.max(from, to - 2), to)))!;
      bare.set(stream, () => unlock(bytes.slice(from, to - ending.length)));
    }
    return stream;
  }

  private isEnding(at: number): boolean {
    this.at = at;
    try {
      return isWord(this.piece(), 'endstream');
    } catch (error) {
      if (error instanceof Unreadable) return false;
      throw error;
    }
  }

  /** Where the word for the end of a stream is found first. pdf.js knows two common slips in it. */
  private nextEnding(from: number): number {
    for (let at = from; at < this.end; at += 8192) {
      // A little more than one step, for a word that lies across it. It counts only if something comes after it.
      const text = asText(this.bytes.subarray(at, Math.min(at + 8201, this.end)));
      const found = /end(?:stream|(?:steam|strea)[\t\n\r ])(?=[^])/.exec(text);
      if (found) return at + found.index;
    }
    throw new Unreadable('The stream has no end');
  }

  /** What unlocks a stream, if it was read from a file that is locked. */
  private keyTo(dict: PDFDict): (content: Uint8Array) => Uint8Array {
    const { around, key } = this;
    // Also if there is no lock: where this fails, pdf.js gives the stream up.
    const ways = waysOf(dict, around);
    if (!key) return (content) => content;
    const own = ways.findIndex(([way]) => way === CRYPT);
    if (own < 0) return (content) => key.stream(content, dict);
    // It says itself how it is locked, or that it is not.
    const parms = ways[own]![1];
    const lock = parms instanceof PDFDict ? valueIn(parms, around, NAME) : undefined;
    const unlock = (content: Uint8Array) => key.named(content, lock instanceof PDFName ? lock : IDENTITY);
    if (own > 0) {
      return (content) => {
        if (unlock(content) !== content) throw new Error('A stream is locked under something else');
        return content;
      };
    }
    // Nothing is locked in the new file, and there a reader would look for that way in vain.
    dict.set(FILTER, around.context.obj(ways.slice(1).map(([way]) => way)));
    dict.set(PARMS, around.context.obj(ways.slice(1).map(([, parms]) => parms ?? PDFNull)));
    return unlock;
  }

  /** Reads up to the end of a value or of a word, without a look at what it is for. */
  private piece(): Piece {
    const { bytes, end } = this;
    // Before the beginning there is something, though it means nothing.
    if (this.at < 0) {
      this.at++;
      return new Word('\0');
    }
    let at = this.at;
    while (at < end && (KIND[bytes[at]!] === 1 || bytes[at] === 0x25)) {
      // A comment goes on up to the end of its line.
      if (bytes[at] === 0x25) while (at < end && bytes[at] !== 10 && bytes[at] !== 13) at++;
      else at++;
    }
    this.at = at;
    if (at >= end) return END;
    const byte = bytes[at]!;
    if ((byte >= 0x30 && byte <= 0x39) || byte === 0x2b || byte === 0x2d || byte === 0x2e) return this.number();
    if (KIND[byte] !== 2) return this.word();
    if (byte === 0x2f) return this.name();
    if (byte === 0x28) return this.text();
    const isDouble = (byte === 0x3c || byte === 0x3e) && at + 1 < end && bytes[at + 1] === byte;
    if (byte === 0x3c && !isDouble) return this.hex();
    this.at += isDouble ? 2 : 1;
    if (byte === 0x5b) return LIST;
    if (byte === 0x5d) return LIST_END;
    if (isDouble) return byte === 0x3c ? DICTIONARY : DICTIONARY_END;
    if (byte === 0x29) throw new Unreadable('A text ends that has not begun');
    return new Word(String.fromCharCode(byte));
  }

  private number(): number {
    const { bytes, end } = this;
    const byteAt = (at: number) => (at < end ? bytes[at]! : -1);
    let at = this.at;
    const isNegative = byteAt(at) === 0x2d;
    if (isNegative || byteAt(at) === 0x2b) at++;
    // A second minus is nothing, and the number may even stand on the next line.
    if (isNegative && byteAt(at) === 0x2d) at++;
    while (byteAt(at) === 10 || byteAt(at) === 13) at++;
    let value = 0;
    let divisor = byteAt(at) === 0x2e ? 1 : 0;
    if (divisor > 0) at++;
    if (!isDigit(byteAt(at))) {
      this.at = at;
      // A sign or a point without a number is a zero, if nothing odd comes after it.
      if ([-1, 9, 10, 13, 32, 0x28, 0x3c].includes(byteAt(at))) return 0;
      throw new Unreadable('This is no number');
    }
    let digits = divisor > 0 ? '.' : '';
    for (; ; at++) {
      const byte = byteAt(at);
      if (isDigit(byte)) {
        value = value * 10 + byte - 0x30;
        divisor *= 10;
        digits += String.fromCharCode(byte);
      } else if (byte === 0x2e && divisor === 0) {
        divisor = 1;
        digits += '.';
      } else if (byte !== 0x2d) {
        // A minus further on is nothing.
        break;
      }
    }
    this.at = at;
    // Up to 15 digits this is exact, and faster.
    const number = digits.length <= 15 ? value / (divisor || 1) : Math.min(Number(digits), Number.MAX_VALUE);
    return isNegative ? -number : number;
  }

  private name(): PDFName {
    const { bytes, end } = this;
    const from = ++this.at;
    while (this.at < end && KIND[bytes[this.at]!] === 0) this.at++;
    return nameOf(asText(bytes.subarray(from, this.at)));
  }

  private word(): Piece {
    const { bytes, end } = this;
    const from = this.at++;
    const first = bytes[from]!;
    const next = this.at < end ? bytes[this.at]! : 0;
    // A byte that is no letter is a word by itself, if a letter comes after it.
    const isAlone = (first < 0x20 || first > 0x7f) && next >= 0x20 && next <= 0x7f;
    if (!isAlone) while (this.at < end && KIND[bytes[this.at]!] === 0) this.at++;
    if (this.at - from > 128) throw new Unreadable('No word is that long');
    const text = String.fromCharCode(...bytes.subarray(from, this.at));
    return text === 'true' ? PDFBool.True : text === 'false' ? PDFBool.False : text === 'null' ? PDFNull : new Word(text);
  }

  /** A text in round brackets. Those inside it come in pairs, or after a backslash. */
  private text(): PDFString | PDFHexString {
    const { bytes, end } = this;
    const from = this.at + 1;
    let open = 0;
    let goesOn = false;
    do {
      const byte = bytes[this.at++];
      if (byte === 0x5c) {
        const next = bytes[this.at++];
        goesOn ||= next === 13 && bytes[this.at] === 10;
      } else if (byte === 0x28) open++;
      else if (byte === 0x29) open--;
    } while (open > 0 && this.at < end);
    // After a backslash the end of a line means nothing. Of the two characters that it may have pdf-lib leaves out only the first.
    const upTo = (to: number) => {
      const text = asText(bytes.subarray(from, to));
      return PDFString.of(goesOn ? text.replace(/\\(\r\n|[^])/g, (both, next) => (next === '\r\n' ? '' : both)) : text);
    };
    if (open === 0) return upTo(this.at - 1);
    this.at = end;
    this.hasOpenText = true;
    return PDFHexString.fromBytes(upTo(end).asBytes());
  }

  private hex(): PDFHexString {
    const { bytes, end } = this;
    const from = this.at + 1;
    const found = bytes.indexOf(0x3e, from);
    const to = found < 0 || found >= end ? end : found;
    this.hasOpenText ||= to === end;
    this.at = Math.min(to + 1, end);
    // What is no digit is nothing. pdf-lib knows that only of white space, and would make a zero of the rest.
    return PDFHexString.of(asText(bytes.subarray(from, to)).replace(/[^\da-f\0\t\n\f\r ]/gi, ''));
  }
}

const isDigit = (byte: number): boolean => byte >= 0x30 && byte <= 0x39;
