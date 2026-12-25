import {
  decodePDFRawStream, mergeUint8Arrays, PDFName, PDFNumber, PDFObjectParser, PDFParser, PDFRawStream,
  type PDFContext, type PDFDict, type PDFRef,
} from '@cantoo/pdf-lib';
import { asBytes, asText, lastPlaceOf } from './bytes.ts';

/**
 * What pdf-lib could not read in a file, in the order in which it stands there: where each object begins, and where the
 * next "endobj" is. pdf-lib keeps the bytes in between but not the place, and looking for them in a large file takes a
 * second for each. If there is no "endobj" any more, it drops the object and says nothing. So its own function is
 * replaced: there the place is still known.
 */
const unread = new WeakMap<PDFContext, { from: number; to: number }[]>();
const files = PDFParser.prototype as unknown as {
  bytes: { offset(): number; length: number }; context: PDFContext; tryToParseInvalidIndirectObject(): PDFRef | undefined;
};
const { tryToParseInvalidIndirectObject } = files;
files.tryToParseInvalidIndirectObject = function () {
  const ref = tryToParseInvalidIndirectObject.call(this);
  const object = this.context.lookup(ref);
  const at = this.bytes.offset();
  const to = object ? at - 'endobj'.length : this.bytes.length;
  const own = unread.get(this.context) ?? [];
  own.push({ from: object ? to - object.sizeInBytes() : at, to });
  unread.set(this.context, own);
  return ref;
};

/**
 * The file, with what pdf-lib could not read in it written so that it can. One odd value, such as `/Rotate 90-`, is
 * enough for pdf-lib to give up on the whole object, and with it on all that are packed after it. It also gives up on a
 * stream if it does not find its end. pdf.js reads what there is and shows the page, so what is written here is what
 * pdf.js takes. Each object stays in its place: it may be older than what the rest of the file says, or newer. If there
 * is nothing to write, it is the same file. Fails if something is lost that cannot be brought back.
 */
export function respellUnread(file: Uint8Array, context: PDFContext, locked: boolean): Uint8Array {
  const parts: Uint8Array[] = [];
  /** How much of the file is in them already. */
  let done = 0;
  for (const { from, to } of unread.get(context) ?? []) {
    // Some other file may be inside a stream that is in them already.
    if (from < done) continue;
    const text = asText(file.subarray(from, to));
    const read = respell(text);
    if (!read) continue;
    let again = [asBytes(read.text)];
    // What comes after it stays in the file. Without an "endobj" of its own, that is the next object.
    let next = from + read.end;
    const [begins] = /^stream\b.*(?:\r\n?|\n)/.exec(text.slice(read.end)) ?? [];
    if (begins && read.text.startsWith('<<')) {
      const start = next + begins.length;
      const said = start + lengthIn(read.text, context);
      const isRight = /^[\0\t\n\f\r ]*endstream/.test(asText(file.subarray(said, said + 80)));
      const end = isRight ? said : nextEnding(file, start);
      if (end === null) continue;
      // Of the two lengths that it then has, the last one counts.
      again = [asBytes(`${read.text.slice(0, -2)}/Length ${end - start} >>\nstream\n`), file.subarray(start, end), asBytes('\nendstream')];
      // If the length is wrong, there may be other objects up to there, and they are still needed.
      next = isRight ? end : Math.min(end, to);
    }
    // pdf-lib itself spoils the packed list of contents of a locked file, and does without it. A second reading of the
    // file would not change that.
    if (locked && read.text.includes('/Type /XRef ')) continue;
    if (read.text.includes('/Type /ObjStm ')) {
      if (locked) throw new Error('What is packed in a locked file only pdf-lib can unlock, and it gave up');
      again = [unpacked(PDFObjectParser.forBytes(mergeUint8Arrays(again), context).parseObject() as PDFRawStream)];
    }
    parts.push(file.subarray(done, from), ...again, asBytes('\nendobj\n'));
    done = next;
  }
  return done > 0 ? mergeUint8Arrays([...parts, file.subarray(done)]) : file;
}

/** How long a stream with this dictionary is, by what it says itself. */
function lengthIn(dictionary: string, context: PDFContext): number {
  const length = (PDFObjectParser.forBytes(asBytes(dictionary), context).parseObject() as PDFDict).lookup(PDFName.of('Length'));
  return length instanceof PDFNumber ? length.asNumber() : 0;
}

/**
 * Where the content of a stream ends if its length is wrong. pdf.js then looks for the word after the content, and
 * knows two common slips in it. pdf-lib looks for it even if the length is right but an object of its own, and loses
 * its way when the content has "stream" in it. Null if there is no such word.
 */
function nextEnding(file: Uint8Array, start: number): number | null {
  for (let at = start; at < file.length; at += 8192) {
    // A little more than one step, for a word that lies across it.
    const found = /end(?:stream|(?:steam|strea)[\t\n\r ])/.exec(asText(file.subarray(at, at + 8200)));
    if (found) return at + found.index;
  }
  return null;
}

/** Everything that is packed in a stream, written as in a file without packs. In place of the stream there is nothing. */
function unpacked(pack: PDFRawStream): Uint8Array {
  const content = asText(decodePDFRawStream(pack).decode());
  const first = pack.dict.lookup(PDFName.of('First'), PDFNumber).asNumber();
  // In front is the number of each object, and the place where it starts.
  const list = (content.slice(0, first).match(/\d+/g) ?? []).map(Number);
  let objects = 'null';
  for (let index = 0; index + 1 < list.length; index += 2) {
    // Each ends where the next one begins, as in pdf.js. A font that runs into something else is worse than none.
    const next = list[index + 3];
    const read = respell(content.slice(first + list[index + 1]!, next === undefined ? undefined : first + next));
    if (read) objects += `\nendobj\n${list[index]} 0 obj\n${read.text}`;
  }
  return asBytes(objects);
}

const TRAILER = asBytes('trailer');

/** The same for the trailers of a file. An odd value in one of them is enough for pdf-lib to give up on the whole file. */
export function respellTrailers(file: Uint8Array): Uint8Array {
  let rest = file;
  let done: Uint8Array[] = [];
  for (let at = lastPlaceOf(TRAILER, rest); at >= 0; at = lastPlaceOf(TRAILER, rest)) {
    const after = rest.subarray(at + TRAILER.length);
    const read = respell(asText(after.subarray(0, 8192)));
    // Without the word in front of it, the old one is passed over.
    if (read?.text.startsWith('<<')) done = [asBytes(`trailer\n${read.text}\n`), after, ...done];
    else done = [rest.subarray(at), ...done];
    rest = rest.subarray(0, at);
  }
  return mergeUint8Arrays([rest, ...done]);
}

/** White space, and the characters with a meaning of their own. They end a name, a number and a word. */
const END = String.raw`\0\t\n\f\r ()<>[\]{}/%`;
const SPACE = /(?:[\0\t\n\f\r ]|%[^\r\n]*)*/y;
const REFERENCE = new RegExp(String.raw`\d+[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+R(?=[${END}]|$)`, 'y');
const NAME = new RegExp(`/[^${END}]*`, 'y');
/** Two minus signs in front are one, and any further on are nothing. */
const NUMBER = /(?:(-)-?|\+)?[\r\n]*(\.\d[\d-]*|\d[\d-]*\.?[\d-]*)/y;
/** A sign or a point with no number after it. */
const ZERO = /(?:--?|\+)?[\r\n]*\.?(?=[\t\n\r (<]|$)/y;
const WORD = new RegExp(`[^${END}]+`, 'y');

/**
 * An object as pdf.js reads it, in a spelling that pdf-lib reads too, and where in the text it ends. If it is a stream,
 * that is where its content begins. Null if pdf.js cannot read it either.
 */
export function respell(text: string): { text: string; end: number } | null {
  let at = 0;
  const next = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    const found = pattern.exec(text);
    if (found) at += found[0].length;
    return found;
  };

  const value = (): string => {
    next(SPACE);
    if (next(/<</y)) {
      let entries = '';
      while (next(SPACE), !next(/>>/y)) {
        const key = next(NAME);
        // Whatever stands where a name has to be is passed over, piece by piece.
        if (key) entries += `${key[0]} ${value()} `;
        else piece();
      }
      return `<< ${entries}>>`;
    }
    if (next(/\[/y)) {
      let items = '';
      while (next(SPACE), !next(/\]/y)) items += `${value()} `;
      return `[ ${items}]`;
    }
    return piece();
  };

  /** Anything but a whole list. A bracket out of place counts as a word, and a word that means nothing as no value. */
  const piece = (): string => {
    const plain = next(REFERENCE) ?? next(NAME);
    if (plain) return plain[0];
    const number = next(NUMBER);
    if (number) return (number[1] ?? '') + number[2]!.replaceAll('-', '');
    if (/[-+.]/.test(text[at] ?? '') && next(ZERO)) return '0';
    if (text[at] === '(') return string();
    if (next(/<<|>>|[[\]{}>]/y)) return 'null';
    const hex = next(/<[^>]*>/y);
    if (hex) return `<${hex[0].replace(/[^\da-f]/gi, '')}>`;
    const word = !/[-+.]/.test(text[at] ?? '') && next(WORD);
    if (!word) throw new SyntaxError('There is nothing here that can be read');
    return /^(?:true|false|null)$/.test(word[0]) ? word[0] : 'null';
  };

  const string = (): string => {
    const from = at;
    let depth = 0;
    do {
      const part = next(/\\[^]|[()]|[^\\()]+/y)?.[0];
      if (!part) throw new SyntaxError('The string has no end');
      if (part === '(') depth++;
      if (part === ')') depth--;
    } while (depth > 0);
    return text.slice(from, at);
  };

  try {
    const object = value();
    next(SPACE);
    return { text: object, end: at };
  } catch {
    return null;
  }
}
