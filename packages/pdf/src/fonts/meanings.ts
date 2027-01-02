import { PDFName, PDFRawStream, type PDFContext, type PDFDict, type PDFRef } from '@cantoo/pdf-lib';
import { asText } from '../bytes.ts';
import { unpacked } from '../content.ts';

/** Stands for a letter of which the file does not say what it is. */
export const UNKNOWN = '\ufffd';

/** Which text each code of a font stands for when somebody copies it or looks for it. */
export type Meanings = (code: number) => string | undefined;

/** So many of them may stand in one list, by the rules for these tables. */
const IN_A_LIST = 100;

/** The words of such a table: texts by their numbers, brackets, and whatever else there is. The texts in round brackets are names, and short. */
const WORDS = /%[^\r\n]*|<<|>>|<([\dA-Fa-f\s]*)>|[[\]]|\((?:\\[^]|[^\\)]){0,500}\)|\/?[^\s<>[\]()/%]+|\//g;

/**
 * What a font says of this in the table that it has for it. Undefined if it has none or nothing in it, and then the names of its
 * letters may say it. Throws if there is no making sense of the table.
 */
export function meaningsIn(font: PDFDict): Meanings | undefined {
  const table = font.lookup(PDFName.of('ToUnicode'));
  if (!table) return undefined;
  // The code is the character itself.
  if (table === PDFName.of('Identity-H') || table === PDFName.of('Identity-V')) return (code) => String.fromCharCode(code);
  if (!(table instanceof PDFRawStream)) throw new Error('This table of letters is of another kind');
  const found = new Map<number, string>();
  const words = asText(unpacked(table)).matchAll(WORDS);
  const next = () => words.next().value ?? [];
  /** The bytes of a text, each as a character, or undefined where there is none. */
  const text = ([, digits]: (string | undefined)[]) => digits?.replace(/\s+/g, '').replace(/..?/g, (pair) => String.fromCharCode(parseInt(pair.padEnd(2, '0'), 16)));
  const numberIn = (bytes: string) => Array.from(bytes).reduce((sum, byte) => sum * 256 + byte.charCodeAt(0), 0);

  let before = '';
  for (let word = next(); word[0] !== undefined; word = next()) {
    const [said] = word;
    if (said === 'usecmap') throw new Error(`This table goes on from ${before}`);
    before = said;
    if (said !== 'beginbfchar' && said !== 'beginbfrange') continue;
    for (let from = next(); from[0] !== undefined && from[0] !== 'endbfchar' && from[0] !== 'endbfrange'; from = next()) {
      if (from[0].startsWith('%')) continue;
      const [first, last] = [text(from), said === 'beginbfchar' ? text(from) : text(next())].map((one) => (one === undefined ? NaN : numberIn(one))) as [number, number];
      let to = next();
      const isList = to[0] === '[';
      if (isList) to = next();
      if (Number.isNaN(first + last) || last - first > 0xffff || (text(to) === undefined && to[0] !== ']')) throw new Error('This table of letters is damaged');
      let letters = text(to) ?? '';
      for (let code = first; code <= last; code++) {
        if (isList && to[0] === ']') break;
        found.set(code, inUtf16(letters));
        if (isList) letters = text((to = next())) ?? '';
        else letters = nextOf(letters);
      }
      while (isList && to[0] !== ']' && to[0] !== undefined) to = next();
    }
  }
  return found.size > 0 ? (code) => found.get(code) : undefined;
}

/** Of a row of letters only the first is written, and of the next ones the last byte counts on. */
function nextOf(bytes: string): string {
  const last = bytes.length - 1;
  if (bytes.charCodeAt(last) < 0xff) return bytes.slice(0, last) + String.fromCharCode(bytes.charCodeAt(last) + 1);
  return last > 0 ? `${bytes.slice(0, last - 1)}${String.fromCharCode((bytes.charCodeAt(last - 1) + 1) & 0xff)}\0` : bytes;
}

function inUtf16(bytes: string): string {
  const pairs = bytes.length % 2 === 0 ? bytes : `\0${bytes}`;
  let text = '';
  for (let at = 0; at < pairs.length; at += 2) text += String.fromCharCode(pairs.charCodeAt(at) * 256 + pairs.charCodeAt(at + 1));
  return text;
}

const hex = (value: number, digits: number) => value.toString(16).toUpperCase().padStart(digits, '0');

/** A table that says this of the codes, each of so many bytes. */
export function tableOf(context: PDFContext, meanings: Iterable<readonly [code: number, text: string]>, bytes: 1 | 2): PDFRef {
  const lines = Array.from(meanings, ([code, text]) => `<${hex(code, bytes * 2)}> <${Array.from({ length: text.length }, (_, at) => hex(text.charCodeAt(at), 4)).join('')}>`);
  const lists: string[] = [];
  for (let from = 0; from < lines.length; from += IN_A_LIST) {
    const own = lines.slice(from, from + IN_A_LIST);
    lists.push(`${own.length} beginbfchar`, ...own, 'endbfchar');
  }
  return context.register(context.flateStream([
    '/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def', '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def',
    '1 begincodespacerange', `<${'00'.repeat(bytes)}> <${'FF'.repeat(bytes)}>`, 'endcodespacerange',
    ...lists, 'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end',
  ].join('\n')));
}
