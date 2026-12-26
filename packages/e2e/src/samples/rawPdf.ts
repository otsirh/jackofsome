import type { TestFile } from '../files.ts';
import { latin1 } from './bytes.ts';
import { makeLock, type LockOptions } from './lock.ts';

/** A stream and the dictionary in front of it. Its length is filled in, unless the dictionary gives one, right or wrong. */
export interface Stream {
  dictionary: string;
  body: Uint8Array;
}

export function stream(body: string | Uint8Array, dictionary = ''): Stream {
  return { dictionary, body: typeof body === 'string' ? latin1(body) : body };
}

export interface RawOptions {
  /** More of the trailer, such as `/Info 6 0 R`. */
  trailer?: string;
  version?: string;
  /** Encrypts every string and stream, the way the standard security handler does, or only what stands below an `/EF`. */
  lock?: LockOptions;
}

/**
 * A PDF written by hand from its numbered objects, with a table that says rightly where each one is. So a test
 * can say in a few lines what a damaged or an odd file looks like inside:
 *
 *     rawPdf('odd.pdf', {
 *       1: '<< /Type /Catalog /Pages 2 0 R >>',
 *       2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
 *       3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
 *       4: stream('BT /F1 24 Tf 40 100 Td (Hello) Tj ET'),
 *       5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
 *     });
 *
 * Object 1 is the catalog. Every character is one byte. A number that is left out is marked as free.
 */
export function rawPdf(name: string, objects: Record<number, string | Stream>, { trailer = '', version = '1.7', lock }: RawOptions = {}): TestFile {
  const parts: Uint8Array[] = [];
  let length = 0;
  const write = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? latin1(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  const key = lock && makeLock(lock);
  const files = lock?.onlyFiles ? filesIn(objects) : null;
  // These come with the smallest first.
  const numbers = Object.keys(objects).map(Number);
  const size = numbers.at(-1)! + (key ? 2 : 1);
  const startOf = new Map<number, number>();

  // The second line tells programs that move files around that this one is not text.
  write(`%PDF-${version}\n%\xe2\xe3\xcf\xd3\n`);
  for (const number of numbers) {
    startOf.set(number, length);
    const object = objects[number]!;
    const seal = (text: string) => (key && !files ? sealStrings(text, (bytes) => key.seal(number, bytes)) : text);
    write(`${number} 0 obj\n`);
    if (typeof object === 'string') {
      write(seal(object));
    } else {
      const body = key && (!files || files.has(number)) ? key.seal(number, object.body) : object.body;
      const given = /\/Length\b/.test(object.dictionary) ? '' : `/Length ${body.length} `;
      write(`<< ${given}${seal(object.dictionary)} >>\nstream\n`);
      write(body);
      write('\nendstream');
    }
    write('\nendobj\n');
  }
  if (key) {
    startOf.set(size - 1, length);
    write(`${size - 1} 0 obj\n${key.dictionary}\nendobj\n`);
  }

  const start = length;
  const entry = (at: number | undefined) => (at === undefined ? '0000000000 65535 f \n' : `${String(at).padStart(10, '0')} 00000 n \n`);
  write(`xref\n0 ${size}\n${Array.from({ length: size }, (_, number) => entry(startOf.get(number))).join('')}`);
  write(`trailer\n<< /Size ${size} /Root 1 0 R ${key ? `/Encrypt ${size - 1} 0 R ${key.id} ` : ''}${trailer} >>\nstartxref\n${start}\n%%EOF\n`);
  return { name, bytes: new Uint8Array(Buffer.concat(parts)) };
}

/**
 * The objects of an ordinary document, for `rawPdf` to write: an A4 page for each of these texts, or none at all. A text
 * is in Helvetica, 20 points large, and starts 60 points from the left and 100 from the top. `page` goes into the
 * dictionary of every page. Any object can be replaced: 1 is the catalog, 3 the resources of all the pages, 4 the first
 * page and 5 what is drawn on it, 6 and 7 are the same for the second page, and so on.
 *
 *     rawPdf('odd.pdf', rawPages(['First', 'Second'], '/Rotate 45'))
 */
export function rawPages(texts: string[], page = ''): Record<number, string | Stream> {
  const numbers = texts.map((_, index) => 4 + 2 * index);
  return {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: `<< /Type /Pages /Kids [${numbers.map((number) => `${number} 0 R`).join(' ')}] /Count ${texts.length} >>`,
    3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>',
    ...Object.fromEntries(numbers.flatMap((number, index) => [
      [number, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents ${number + 1} 0 R ${page} >>`],
      [number + 1, stream(`BT /F1 20 Tf 60 742 Td (${texts[index]}) Tj ET`)],
    ])),
  };
}

/** The numbers of the files that are attached to the document or to a note. */
const filesIn = (objects: Record<number, string | Stream>): Set<number> => new Set(Object.values(objects)
  .flatMap((object) => (typeof object === 'string' ? object : object.dictionary).match(/\/EF <<[^>]*>>/g) ?? [])
  .flatMap((files) => Array.from(files.matchAll(/(\d+) 0 R/g), ([, number]) => Number(number))));

/** `<<`, which starts a dictionary, a string in hex, or one in round brackets. Those inside it come in pairs, or after a backslash. */
const STRINGS = /<<|<([\da-f\s]*)>|\(((?:\\[^]|[^\\()]|\((?:\\[^]|[^\\()])*\))*)\)/gi;
const ESCAPED: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };

/** Puts every string in an object back encrypted, in round brackets as Acrobat and macOS write them: there a wrong byte can end it. */
function sealStrings(text: string, seal: (bytes: Uint8Array) => Uint8Array): string {
  const meaning = (_: string, code: string) => ESCAPED[code] ?? (/^[0-7]/.test(code) ? String.fromCharCode(parseInt(code, 8)) : code);
  return text.replace(STRINGS, (whole: string, hex?: string, plain?: string) => {
    if (whole === '<<') return whole;
    const content = plain === undefined ? Buffer.from(hex!.replace(/\s/g, ''), 'hex') : latin1(plain.replace(/\\([0-7]{1,3}|[^])/g, meaning));
    return `(${Buffer.from(seal(content)).toString('latin1').replace(/[\\()]/g, '\\$&').replaceAll('\r', '\\r')})`;
  });
}

/**
 * For `rawPdf()`: a font that is not in the file, in three objects from this number on. Which letters its codes stand for,
 * a table of the site says: `<738B4F1F>` is 王伟. It is a Chinese font, unless another collection is asked for.
 */
export const outsideFont = (first: number, { name = 'STSong-Light', ordering = 'GB1', encoding = 'UniGB-UCS2-H', widths = '' } = {}): Record<number, string> => ({
  [first]: `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /${encoding} /DescendantFonts [${first + 1} 0 R] >>`,
  [first + 1]: `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /${name} /DW 1000 ${widths} /CIDSystemInfo << /Registry (Adobe) /Ordering (${ordering}) /Supplement 2 >> /FontDescriptor ${first + 2} 0 R >>`,
  [first + 2]: `<< /Type /FontDescriptor /FontName /${name} /Flags 6 /FontBBox [-25 -254 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 93 >>`,
});
