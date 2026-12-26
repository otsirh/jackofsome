import { deflateSync } from 'node:zlib';
import type { Damaged } from './damaged.ts';

/**
 * PDF files that hold an object more than once, or have one that is not to be found. Which version of it counts is said
 * by the list of contents, and pdf.js, which shows the pages, goes by that. pdf-lib by itself takes the last one that it
 * comes across. What pdf.js does not show says NEVER here: nobody who works on such a file knows that it is in there.
 */
export const NEVER = 'Never shown';

const asBytes = (file: string) => new Uint8Array(Buffer.from(file, 'latin1'));

const object = (number: number, content: string, generation = 0) => `${number} ${generation} obj\n${content}\nendobj\n`;
const stream = (content: string, says = '') => `<< /Length ${content.length} ${says} >>\nstream\n${content}\nendstream`;
const drawing = (words: string, more = '') => stream(`BT /F1 20 Tf 60 742 Td (${words}) Tj ET ${more}`);
const FONTS = '/Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >>';
const form = (words: string) => stream(`BT /F1 20 Tf 60 42 Td (${words}) Tj ET`, `/Type /XObject /Subtype /Form /BBox [0 0 595 842] /Resources << ${FONTS} >>`);
const page = (content: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents ${content} 0 R >>`;
/** Where the forms are. Without it the third page is still there, and has no form. */
const FORMS = '<< /X 11 0 R >>';

/** The objects of three pages. The second one is object 5 and draws 8, and the third one draws a form besides. */
const PAGES = [
  '%PDF-1.7\n',
  object(1, '<< /Type /Catalog /Pages 2 0 R >>'),
  object(2, '<< /Type /Pages /Kids [4 0 R 5 0 R 6 0 R] /Count 3 >>'),
  object(3, `<< ${FONTS} /XObject 10 0 R >>`),
  object(4, page(7)), object(5, page(8)), object(6, page(9)),
  object(7, drawing('First')), object(8, drawing('Second')), object(9, drawing('Third', '/X Do')),
  object(10, FORMS), object(11, form(', and more')),
].join('');
const ALL = ['First', 'Second', 'Third, and more'];
const WITHOUT_FORM = ['First', 'Second', 'Third'];

const LATER = object(8, drawing(NEVER));
const LATER_PAGE = object(12, drawing(NEVER)) + object(5, page(12));

/** Where an object is: its place in the file, or its pack and its place in there. Null if it was freed. */
type Place = number | [pack: number, index: number] | null;
type Places = Record<number, Place>;

/** The places of all objects. Of those that are there more than once, that of the first one, or of the last. */
function places(body: string, which: 'first' | 'last' = 'first'): Places {
  const all = [...body.matchAll(/^(\d+) \d+ obj$/gm)].map(({ 1: number, index }) => [number!, index] as const);
  return Object.fromEntries(which === 'last' ? all : all.reverse());
}

/** A list of contents as it always used to be written: a table. */
function table(places: Places, says = ''): string {
  const entries = Object.entries(places).map(([number, place]) => {
    return `${number} 1\n${String(place ?? 0).padStart(10, '0')} 00000 ${place === null ? 'f' : 'n'} \n`;
  });
  return `xref\n0 1\n0000000000 65535 f \n${entries.join('')}trailer\n<< /Size 40 /Root 1 0 R ${says} >>\n`;
}

/** The same as most programs of today write it: in a stream. As differences, each row is what it has more than the one above. */
function packedList(places: Places, says = '', asDifferences = false): string {
  const rows = Object.values(places).map((place) => {
    return place === null ? [0, 0, 0, 0] : Array.isArray(place) ? [2, 0, ...place] : [1, place >> 8, place & 255, 0];
  });
  const index = Object.keys(places).map((number) => `${number} 1`).join(' ');
  const kind = `/Type /XRef /Size 40 /Root 1 0 R /W [1 2 1] /Index [${index}] ${says}`;
  if (!asDifferences) return object(30, stream(String.fromCharCode(...rows.flat()), kind));
  const differences = rows.flatMap((row, at) => [2, ...row.map((byte, column) => byte - (rows[at - 1]?.[column] ?? 0))]);
  const packed = deflateSync(Uint8Array.from(differences)).toString('latin1');
  return object(30, stream(packed, `${kind} /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 >>`));
}

/** Objects packed into one. In front is the number of each, and where it begins. */
function pack(objects: [number: number, content: string, start?: number][]): string {
  let content = '';
  const list = objects.map(([number, says, start = content.length]) => {
    content += `${says} `;
    return `${number} ${start} `;
  }).join('');
  return stream(list + content, `/Type /ObjStm /N ${objects.length} /First ${list.length}`);
}

/** A file with more objects at its end, and a list of contents after them. */
function saved(before: string, added: string, list: (body: string) => string): string {
  const body = before + added;
  return `${body}${list(body)}startxref\n${body.length}\n%%EOF\n`;
}
/** Leads to the list of contents that a file has at its end. */
const previous = (file: string) => `/Prev ${/startxref\n(\d+)\n%%EOF\n$/.exec(file)![1]}`;
/** The same file, which now leads to a place where there is no list. */
const misled = (file: string) => file.replace(/startxref\n\d+/, 'startxref\n5');

const SOUND = saved(PAGES, '', (body) => table(places(body)));

/** The second page twice, each in a pack of its own. */
const TWICE_PACKED = PAGES + object(20, pack([[5, page(8)]])) + object(12, drawing(NEVER)) + object(21, pack([[5, page(12)]]));

/** A file made to be read from its beginning on. There is a list of contents there, and another one at the end. */
const LINEAR = (() => {
  const rest = PAGES.slice(PAGES.indexOf('1 0 obj')) + LATER;
  const front = (places: Places) => `%PDF-1.7\n${object(15, '<< /Linearized 1 /L 000000 /H [500 50] /O 4 /E 600 /N 3 /T 700 >>')}${table(places)}`;
  // With the list in front of them all objects move, so it is written once more.
  const draft = front(places(front({}) + rest)) + rest;
  const file = saved(front(places(draft)) + rest, '', (body) => table(places(body, 'last')));
  return file.replace('/L 000000', `/L ${String(file.length).padStart(6, '0')}`);
})();

/** As Word writes it: for old readers a table says that the page is not there, and an empty change leads the others to where it is. */
const HYBRID = (() => {
  const old = saved(PAGES, object(20, pack([[5, page(8)]])) + LATER_PAGE, (body) => table({ ...places(body), 5: null }));
  return saved(old, packedList({ 5: [20, 0] }), () => table({}, `/XRefStm ${old.length} ${previous(old)}`));
})();

/** A file whose last line still leads to the list from before its last change, which brought another catalog with it. */
const LEFT_BEHIND = (() => {
  const other = object(13, '<< /Type /Catalog /Pages 14 0 R >>') + object(14, '<< /Type /Pages /Kids [5 0 R] /Count 1 >>');
  const later = saved(SOUND, LATER_PAGE + other, (body) => table(places(body, 'last'), `/Root 13 0 R ${previous(SOUND)}`));
  return later.replace(/startxref\n\d+\n%%EOF\n$/, SOUND.slice(SOUND.indexOf('startxref')));
})();

/** Two changes, each of which says that it came after the other. */
const IN_A_CIRCLE = (() => {
  const file = saved(saved(PAGES, '', (body) => table(places(body), '/Prev 00000')), '', () => '');
  const later = saved(file, LATER, (body) => table({ 8: places(body)[8]! }, `/Prev ${PAGES.length}`));
  return later.replace('/Prev 00000', previous(later).replace(/\d+/, (place) => place.padStart(5, '0')));
})();

const files: [what: string, file: string, shown: string[]][] = [
  // The list leads to the earlier version.
  ['there is a later version of what a page draws, which its list of contents does not lead to', saved(PAGES, LATER, (body) => table(places(body))), ALL],
  ['there is a later version of a page, which its list of contents does not lead to', saved(PAGES, LATER_PAGE, (body) => table(places(body))), ALL],
  ['the same, and the list of contents is packed', saved(PAGES, LATER_PAGE, (body) => packedList(places(body))), ALL],
  ['the same, and the list of contents is packed as differences', saved(PAGES, LATER_PAGE, (body) => packedList(places(body), '', true)), ALL],
  ['the same, and the short names say how the list of contents is packed', saved(PAGES, LATER_PAGE, (body) => packedList(places(body), '', true).replace('/Filter /FlateDecode /DecodeParms', '/F /Fl /DP')), ALL],
  ['the same, and the earlier version of the page is packed', saved(PAGES, object(20, pack([[5, page(8)]])) + LATER_PAGE, (body) => packedList({ ...places(body), 5: [20, 0] })), ALL],
  ['the same, and the pack says that it is packed in a way that nobody knows', saved(PAGES, object(20, pack([[5, page(8)]]).replace('/ObjStm', '/ObjStm /Filter /Odd')) + LATER_PAGE, (body) => packedList({ ...places(body), 5: [20, 0] })), ALL],
  ['the same, and both versions are packed', saved(TWICE_PACKED, '', (body) => packedList({ ...places(body), 5: [20, 0] })), ALL],
  ['the same, and the list of contents says wrong where in its pack the page is', saved(TWICE_PACKED, '', (body) => packedList({ ...places(body), 5: [20, 7] })), ALL],
  ['the same, and something else stands before the beginning of the file', `HTTP/1.1 200 OK\r\n\r\n${saved(PAGES, LATER_PAGE, (body) => table(places(body)))}`, ALL],
  ['a list of contents at its beginning leads to one version of what a page draws, and one at its end to another', LINEAR, ALL],
  ['its last line leads to the list of contents from before its last change', LEFT_BEHIND, ALL],
  ['there is a later version of how long it is what a page draws, and that is wrong', saved(
    PAGES.replace(object(8, drawing('Second')), object(8, drawing('Second, endstream').replace(/Length \d+/, 'Length 13 0 R')) + object(13, String(drawing('Second, endstream').match(/\d+/)))),
    object(13, '7'), (body) => table(places(body)),
  ), ['First', 'Second, endstream', 'Third, and more']],
  // Lists of contents that lead to one another. The last one counts most, whatever it leads to.
  ['its last change leads back to the earlier version of what a page draws', saved(SOUND, LATER, (body) => table({ 8: places(body)[8]! }, previous(SOUND))), ALL],
  ['the same, and its two lists of contents lead to each other', IN_A_CIRCLE, ALL],
  ['a packed list of contents goes on in a table, and leads back to the earlier version of a page', saved(SOUND, LATER_PAGE, (body) => packedList({ 5: places(body)[5]! }, previous(SOUND))), ALL],
  ['it has a list of contents for old readers and one for new ones, and neither leads to the later version of a page', HYBRID, ALL],
  // Something that a page draws is in the file, but not where the list says, or not in the list. No page then has it.
  ['its last change frees something that a page draws', saved(SOUND, '', () => table({ 11: null }, previous(SOUND))), WITHOUT_FORM],
  ['its list of contents leaves out something that a page draws', saved(PAGES, '', (body) => table((({ 11: _, ...others }) => others)(places(body)))), WITHOUT_FORM],
  ['its list of contents leads astray for something that a page draws', saved(PAGES, '', (body) => table({ ...places(body), 11: Number(places(body)[11]) + 4 })), WITHOUT_FORM],
  ['something that a page draws is there in another generation', saved(PAGES.replace('11 0 obj', '11 2 obj'), '', (body) => table(places(body)).replace(/(11 1\n\d+) 00000/, '$1 00002')), WITHOUT_FORM],
  // What a pack holds. pdf.js reads one from its beginning up to the first thing in it that it cannot read.
  ['something in a pack cannot be read, and what a page draws comes after it', saved(PAGES, object(20, pack([[14, '<< /Odd ) >>'], [10, FORMS]])), (body) => packedList({ ...places(body), 14: [20, 0], 10: [20, 1] })), WITHOUT_FORM],
  ['a pack is not in the order in which it says that it is', saved(PAGES, object(20, pack([[10, FORMS, 5], [14, 'null', 0]])), (body) => packedList({ ...places(body), 10: [20, 0], 14: [20, 1] })), WITHOUT_FORM],
  ['another generation is asked of something that is packed', saved(PAGES.replace('/XObject 10 0 R', '/XObject 10 3 R'), object(20, pack([[10, FORMS]])), (body) => packedList({ ...places(body), 10: [20, 0] })), ALL],
  // Where the list leads astray for the first or the last page, or there is none, pdf.js looks through the file by itself.
  ['the "endobj" before what a page draws runs into it', SOUND.replace('endobj\n8 0 obj', 'endobj8 0 obj'), ['First', '', 'Third, and more']],
  ['its list of contents leads astray for a page, and there is a later version of it', saved(
    PAGES.replace('Second', NEVER), object(12, drawing('Second')) + object(5, page(12)), (body) => table({ ...places(body), 5: Number(places(body)[5]) + 4 }),
  ), ALL],
  ['there is no list of contents where it should be, and two versions of what a page draws', misled(saved(PAGES.replace('Second', NEVER), object(8, drawing('Second')), (body) => table(places(body)))), ALL],
  ['the same, and the later one is of another generation', misled(saved(PAGES, object(8, drawing(NEVER), 1), (body) => table(places(body)))), ALL],
  ['the same, and the later one is cut off', `${PAGES}${table(places(PAGES))}8 0 obj\n<< /Length 45 /Odd <<`, ALL],
  ['there is no list of contents where it should be, and a pack holds another version of a page', misled(saved(PAGES, object(12, drawing(NEVER)) + object(20, pack([[5, page(12)]])), () => packedList({ 5: [20, 0] }))), ALL],
];

export const versions: Damaged[] = files.map(([what, file, shown]) => [what, asBytes(file), shown]);
