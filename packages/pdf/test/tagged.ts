import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, type PDFObject } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect } from 'vitest';
import { rawPdf, stream, type Stream } from '../../e2e/src/samples/rawPdf.ts';
import { textIn } from '../src/copy/names.ts';
import './ownWorker.ts';

/** Words on a page, by the place of that from 0 on. They are written there, and the element that has them is about them. */
export type Words = [page: number, text: string];
/** An element of the structure: what it is, what else its dictionary has, and what is in it. A text among that is taken as it stands. */
export type Part = [role: string, entries: string, ...inside: (Part | Words | string)[]];

export interface Tagged {
  pages?: number;
  /** More of the root of the structure, the catalog, the trailer and each page. */
  root?: string;
  catalog?: string;
  trailer?: string;
  page?: string[];
  /** More of the list that leads from numbers to elements: that of a note, or of a drawing. */
  numbers?: string;
  /** Other objects, from 10 up to 99. They may also take the place of any that are there. */
  objects?: Record<number, string | Stream>;
  /** Whether the file says that it is tagged. */
  isMarked?: boolean;
}

/** The numbers of the pages, and of their contents. */
export const PAGE = 1000;
const CONTENT = 2000;
const ROOT = 3;
/** The first element has this number, and those after it follow in the order in which they are read. */
export const FIRST = 3001;

/** A document that says what is a heading and what is not. It is written by hand, so that nothing of it depends on what is tested. */
export function tagged(parts: Part[], { pages = 2, root = '', catalog = '', trailer = '', page = [], numbers: others = '', objects = {}, isMarked = true }: Tagged = {}): Uint8Array {
  const contents = Array.from({ length: pages }, () => [] as string[]);
  const parents = contents.map(() => [] as string[]);
  const elements: string[] = [];
  const write = (part: Part, above: string): string => {
    const [role, entries, ...inside] = part;
    const own = `${FIRST + elements.push('') - 1} 0 R`;
    const kids = inside.map((one) => {
      if (typeof one === 'string') return one;
      if (typeof one[0] === 'string') return write(one as Part, own);
      const [at, text] = one as Words;
      const number = contents[at]!.push(text) - 1;
      parents[at]!.push(own);
      return `<< /Type /MCR /Pg ${PAGE + at} 0 R /MCID ${number} >>`;
    });
    elements[Number.parseInt(own) - FIRST] = `<< /Type /StructElem /S /${role} /P ${above} ${kids.length > 0 ? `/K [${kids.join(' ')}]` : ''} ${entries} >>`;
    return own;
  };
  const tops = parts.map((part) => write(part, `${ROOT} 0 R`));
  const numbers = contents.map((_, index) => index);
  return rawPdf('tagged.pdf', {
    1: `<< /Type /Catalog /Pages 2 0 R /StructTreeRoot ${ROOT} 0 R ${isMarked ? '/MarkInfo << /Marked true >>' : ''} ${catalog} >>`,
    2: `<< /Type /Pages /Kids [${numbers.map((index) => `${PAGE + index} 0 R`).join(' ')}] /Count ${pages} >>`,
    [ROOT]: `<< /Type /StructTreeRoot /K [${tops.join(' ')}] /ParentTree << /Nums [${parents.map((own, index) => `${index} [${own.join(' ')}]`).join(' ')} ${others}] >> ${root} >>`,
    4: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...objects,
    ...Object.fromEntries(numbers.flatMap((index) => [
      [PAGE + index, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${CONTENT + index} 0 R /StructParents ${index} /Resources << /Font << /F1 4 0 R >> /XObject << /X 50 0 R >> >> ${page[index] ?? ''} >>`],
      [CONTENT + index, stream(contents[index]!.map((text, number) => marked(number, text, 800 - 14 * (number % 55))).join('\n'))],
    ]).map(([number, object]) => [number, objects[number as number] ?? object])),
    ...Object.fromEntries(elements.map((element, index) => [FIRST + index, objects[FIRST + index] ?? element])),
  }, { trailer }).bytes;
}

/** Words with a number in a content, for an element to find them by that. */
export const marked = (number: number, text: string, y = 700): string => `/P << /MCID ${number} >> BDC BT /F1 10 Tf 40 ${y} Td (${text}) Tj ET EMC`;

/** What a screen reader finds. */
export interface Found {
  /** The whole structure, in the order in which it is read. */
  whole: string;
  /** What pdf.js, and with it Firefox, says of each page. */
  pages: string[];
  isMarked: boolean;
}

interface Node {
  role?: string;
  children?: Node[];
  type?: string;
  id?: string;
  [said: string]: unknown;
}

/**
 * What a screen reader finds in a file, each element as `role{what is said of it}[what is in it]`. All that leads from the structure
 * to the pages, or back, is looked at on the way, and has to be right.
 */
export async function find(bytes: Uint8Array): Promise<Found> {
  const { pages, words } = await seenIn(bytes);
  const doc = await PDFDocument.load(bytes);
  const info = doc.catalog.lookup(n('MarkInfo'));
  return { whole: wholeOf(doc, words), pages, isMarked: info instanceof PDFDict && String(info.lookup(n('Marked'))) === 'true' };
}

/** What pdf.js says of each page of any file, and the words on all of them, by the names that it gives them. */
export async function seenIn(bytes: Uint8Array): Promise<{ pages: string[]; words: ReadonlyMap<string, string> }> {
  const reading = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const pages: string[] = [];
  const words = new Map<string, string>();
  for (let index = 0; index < reading.numPages; index++) {
    const page = await reading.getPage(index + 1);
    const { items } = await page.getTextContent({ includeMarkedContent: true });
    const open: (string | undefined)[] = [];
    for (const item of items) {
      if ('str' in item) {
        const id = open.findLast((one) => one !== undefined);
        if (id) words.set(id, (words.get(id) ?? '') + item.str);
      } else if (item.type === 'endMarkedContent') {
        open.pop();
      } else {
        open.push((item as { id?: string }).id);
      }
    }
    pages.push(inShort((await page.getStructTree()) as Node | null, words));
  }
  return { pages, words };
}

const n = PDFName.of;

/** Without the ids of cells, which are made anew. */
function inShort(node: Node | null, words: ReadonlyMap<string, string>): string {
  if (!node) return '';
  const { role, children = [], type, id, ...said } = node;
  if (type === 'content') return words.get(id!) ?? '?';
  if (type) return `<${type}>`;
  const inside = children.map((one) => inShort(one, words)).join(' ');
  if (role === 'Root') return inside;
  for (const key of ['structId', 'headers']) if (said[key]) said[key] = '…';
  const more = Object.entries(said).sort(([one], [other]) => (one < other ? -1 : 1)).map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`).join(', ');
  return `${role}${more && `{${more}}`}${inside && `[${inside}]`}`;
}

/** What belongs to an element itself, and is not about where it stands. */
const SHOWN = ['T', 'Alt', 'ActualText', 'E', 'Lang'];

function wholeOf(doc: PDFDocument, words: ReadonlyMap<string, string>): string {
  const { catalog, context } = doc;
  const root = catalog.lookup(n('StructTreeRoot'));
  const numbered = context.enumerateIndirectObjects().flatMap(([ref, object]) => {
    const dict = object instanceof PDFRawStream ? object.dict : object;
    if (!(dict instanceof PDFDict)) return [];
    return ['StructParents', 'StructParent'].flatMap((key) => (dict.has(n(key)) ? [{ ref, key, number: dict.lookup(n(key), PDFNumber).asNumber() }] : []));
  });
  if (!(root instanceof PDFDict)) {
    expect(numbered).toEqual([]);
    return '';
  }
  const pages = new Set<PDFObject>(doc.getPages().map(({ ref }) => ref));
  const numbers = (root.lookup(n('ParentTree'), PDFDict).lookup(n('Nums'), PDFArray)).asArray();
  /** What the list of the numbers says: for a page or a drawing a list of elements, and for a note or a picture one. */
  const listed = new Map(numbers.flatMap((key, index) => (index % 2 === 0 ? [[(key as PDFNumber).asNumber(), context.lookup(numbers[index + 1])!]] : [])));
  expect([...listed.keys()]).toEqual(numbered.map(({ number }) => number).sort((one, other) => one - other));
  // Whoever adds something takes this for the next number.
  expect(root.lookup(n('ParentTreeNextKey'), PDFNumber).asNumber()).toBe(Math.max(-1, ...listed.keys()) + 1);
  const numberOf = new Map<PDFObject | undefined, { key: string; number: number }>(numbered.map(({ ref, key, number }) => [ref, { key, number }]));
  const ids = root.lookup(n('IDTree'));
  const names = ids instanceof PDFDict ? ids.lookup(n('Names'), PDFArray).asArray() : [];
  const named = new Map(names.flatMap((id, index) => (index % 2 === 0 ? [[textIn(id)!, names[index + 1]!]] : [])));
  expect([...named.keys()]).toEqual([...named.keys()].sort());
  let places = 0;

  const show = (ref: PDFObject, above: PDFObject): string => {
    expect(ref).toBeInstanceOf(PDFRef);
    const element = context.lookup(ref, PDFDict);
    expect([element.lookup(n('Type')), element.get(n('P'))]).toEqual([n('StructElem'), above]);
    const on = element.get(n('Pg'));
    if (on) expect(pages.has(on)).toBe(true);
    if (element.has(n('ID'))) expect(named.get(textIn(element.lookup(n('ID')))!)).toBe(ref);
    const kids = element.lookup(n('K'));
    const inside = (kids instanceof PDFArray ? kids.asArray() : kids ? [element.get(n('K'))!] : []).map((kid) => {
      const object = context.lookup(kid);
      if (!(object instanceof PDFDict) || ['MCR', 'OBJR'].map(n).includes(object.lookup(n('Type')) as PDFName)) {
        places++;
        const page = object instanceof PDFDict ? object.get(n('Pg')) : on;
        expect(pages.has(page!)).toBe(true);
        if (object instanceof PDFDict && object.has(n('Obj'))) {
          expect(listed.get(numberOf.get(object.get(n('Obj')))!.number)).toBe(element);
          return `<${String(context.lookup(object.get(n('Obj'))) instanceof PDFRawStream ? 'picture' : context.lookup(object.get(n('Obj')), PDFDict).lookup(n('Subtype'))).replace('/', '').toLowerCase()}>`;
        }
        const number = (object instanceof PDFDict ? object.lookup(n('MCID'), PDFNumber) : object as PDFNumber).asNumber();
        const drawing = object instanceof PDFDict ? object.get(n('Stm')) : undefined;
        const { key, number: own } = numberOf.get(drawing ?? page)!;
        expect(key).toBe('StructParents');
        expect((listed.get(own) as PDFArray).lookup(number)).toBe(element);
        return words.get(`p${(page as PDFRef).objectNumber}R_mc${number}`) ?? '?';
      }
      return show(kid, ref);
    });
    const said = SHOWN.flatMap((key) => { const text = textIn(element.lookup(n(key))); return text === undefined ? [] : [`${key}: ${text}`]; });
    return `${(element.lookup(n('S')) as PDFName).decodeText()}${said.length > 0 ? `{${said.join(', ')}}` : ''}${inside.length > 0 ? `[${inside.join(' ')}]` : ''}`;
  };
  const tops = root.lookup(n('K'));
  const ref = catalog.get(n('StructTreeRoot'))!;
  const whole = (tops instanceof PDFArray ? tops.asArray() : [root.get(n('K'))!]).map((top) => show(top, ref)).join(' ');
  // Nothing is in the list of the numbers that the elements do not have.
  const counted = [...listed.values()].map((one) => (one instanceof PDFArray ? one.asArray().filter((part) => part instanceof PDFRef).length : 1)).reduce((sum, many) => sum + many, 0);
  expect(counted).toBe(places);
  return whole;
}
