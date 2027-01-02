import { deflateSync } from 'node:zlib';
import { rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';

/**
 * PDF files that are damaged, or written against the rules. pdf.js opens every one of them, so people work on them in
 * the tools, and expect to get their work back.
 */

const A4 = '/MediaBox [0 0 595 842]';
const page = (content: number, says = `/Type /Page /Parent 2 0 R ${A4}`) => `<< ${says} /Resources << /Font << /F1 9 0 R >> >> /Contents ${content} 0 R >>`;
const text = (words: string, says?: string) => stream(`BT /F1 18 Tf 60 700 Td (${words}) Tj ET`, says);

type Objects = Parameters<typeof rawPdf>[1];

/** Three pages, with nothing wrong in them. */
const SOUND: Objects = {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',
  3: page(6), 4: page(7), 5: page(8),
  6: text('First'), 7: text('Second'), 8: text('Third'),
  9: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
};

/** The same, but all except the catalog have the numbers that they might have in the middle of a book. */
const fromBook = ((): Objects => {
  const there = (number: string) => (number === '1' ? number : `${156_340 + Number(number)}`);
  return Object.fromEntries(Object.entries(SOUND).map(([number, object]) =>
    [there(number), typeof object === 'string' ? object.replace(/\d+(?= 0 R)/g, there) : object]));
})();

const asText = (file: Uint8Array) => Buffer.from(file).toString('latin1');
const asBytes = (file: string) => new Uint8Array(Buffer.from(file, 'latin1'));
const HEADER = '%PDF-1.7\n';

/** The three pages, with these objects added or put in place of theirs. */
export const written = (changes: Objects = {}, trailer?: string): Uint8Array => rawPdf('damaged.pdf', { ...SOUND, ...changes }, { trailer }).bytes;

/** Adds objects to the end of a file. Also tells where in it an object is. */
function put(before: string, objects: Objects): [file: string, placeOf: (number: string) => number] {
  const [, added] = /^.*\n.*\n([^]*)xref\n0 /.exec(asText(rawPdf('added.pdf', objects).bytes))!;
  const file = before + added;
  return [file, (number) => file.lastIndexOf(`\n${number} 0 obj\n`) + 1];
}
const endOf = (list: number) => `startxref\n${list}\n%%EOF\n`;
/** The list of contents that the file had before. */
const previous = (before: string) => (before === HEADER ? '' : `/Prev ${/startxref\n(\d+)\n%%EOF\n$/.exec(before)![1]}`);

/** A file, and then a change of the second page, saved at its end as many programs do it. */
function changed(before: string, more = ''): string {
  const [file, placeOf] = put(before, { 4: page(10, `/Type /Page /Parent 2 0 R /MediaBox [0 0 300 750] ${more}`), 10: text('Changed') });
  const entries = ['4', '10'].map((number) => `${number} 1\n${String(placeOf(number)).padStart(10, '0')} 00000 n \n`);
  return `${file}xref\n${entries.join('')}trailer\n<< /Size 22 /Root 1 0 R ${previous(before)} >>\n${endOf(file.length)}`;
}

/** Objects the way most programs of today write them: all but the streams are packed into one, and so is the list of contents. */
export function packed(objects: Objects, before = HEADER, more = ''): string {
  const inside = Object.entries(objects).filter((object): object is [string, string] => typeof object[1] === 'string');
  const streams = Object.entries(objects).filter(([, object]) => typeof object !== 'string');
  let content = '';
  const starts = inside.map(([number, object]) => {
    const start = `${number} ${content.length}`;
    content += `${object} `;
    return start;
  });
  const front = `${starts.join(' ')} `;
  const pack = stream(front + content, `/Type /ObjStm /N ${inside.length} /First ${front.length}`);

  const [file, placeOf] = put(before, { ...Object.fromEntries(streams), 20: pack });
  const numbers = [...inside, ...streams, ['20']].map(([number]) => number as string);
  const table = numbers.map((number, index) => {
    if (index < inside.length) return String.fromCharCode(2, 0, 20, index);
    const place = placeOf(number);
    return String.fromCharCode(1, place >> 8, place & 255, 0);
  }).join('');
  const says = `/Type /XRef /Size ${Math.max(21, ...numbers.map(Number)) + 1} /Root 1 0 R /W [1 2 1] /Index [${numbers.map((number) => `${number} 1`).join(' ')}] ${previous(before)}`;
  return `${file}21 0 obj\n<< ${says} ${more} /Length ${table.length} >>\nstream\n${table}\nendstream\nendobj\n${endOf(file.length)}`;
}

/** A packed file whose list of contents has of each number only how far it is from the one before it in its row, as in a TIFF. */
function byDistance(file: string): Uint8Array {
  const at = file.lastIndexOf(' /Length ');
  const [, table] = /stream\n([^]*)\nendstream/.exec(file.slice(at))!;
  const rows = Buffer.from(table!, 'latin1').map((byte, index, all) => byte - (index % 4 ? all[index - 1]! : 0));
  const body = asText(deflateSync(rows));
  return asBytes(`${file.slice(0, at)} /Filter /FlateDecode /DecodeParms << /Predictor 2 /Columns 4 >>${file.slice(at).replace(table!, () => body).replace(/\d+/, String(body.length))}`);
}

/** A file without the "endobj" after this object. Nothing else in it moves. */
function unended(number: number, file: string): string {
  const at = file.indexOf('endobj', file.lastIndexOf(`\n${number} 0 obj\n`));
  return `${file.slice(0, at)}${' '.repeat('endobj'.length)}${file.slice(at + 'endobj'.length)}`;
}

const cutBefore = (whole: string, mark: string) => asBytes(whole.slice(0, whole.lastIndexOf(mark)));

/** In a font that says this, a T is read as "->". */
const ARROW = stream('1 begincodespacerange <00> <ff> endcodespacerange 1 beginbfchar <54> <002d003e> endbfchar');
/** The font of all three pages, which says something odd besides. */
const oddFont = { 9: '<< /Type /Font /Foo Bar /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 10 0 R >>', 10: ARROW };

/** The three pages. The list above them has another font for all, with arrows, and a size and a turn. The last page only says this. */
const below = (says: string): Uint8Array => written({
  2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 /MediaBox [0 0 400 720] /Rotate 90 /Resources << /Font << /F1 10 0 R >> >> >>',
  5: `<< /Type /Page /Parent 2 0 R /Contents 8 0 R ${says} >>`,
  10: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 11 0 R >>', 11: ARROW,
});

/**
 * A later change of the font, packed, and cut off where the next object is said to begin. pdf.js cannot read it and takes
 * another font. With the whole of it no text would be shown, because it does not say what kind of font it is.
 */
const cutFont = packed({ 9: '<< /Type /Font /BaseFont /Helvetica >>', 10: 'null' }, asText(written())).replace('9 0 10 39', '9 0 10 19');

const ODD_PAGE = page(6, `/Type /Page /Parent 2 0 R ${A4} /Foo Bar`);

/** The three pages, with this in place of "endstream" after the content of the second one. */
const endedWith = (word: string) => asBytes(asText(written()).replace(/(\(Second\)[^]*?)endstream/, `$1${word.padEnd(9)}`));

const ALL = ['First', 'Second', 'Third'];

/** The three pages with a form: a field on the first of them, and one with this name on the second. */
const withField = (name: string) => {
  const field = (own: string) => `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T ${own} /Rect [60 600 260 620] >>`;
  return written({
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R 11 0 R] >> >>',
    3: `${page(6).slice(0, -2)}/Annots [10 0 R] >>`, 4: `${page(7).slice(0, -2)}/Annots [11 0 R] >>`, 10: field('(name)'), 11: field(name),
  });
};
/** A file whose list of contents says that this object is a little further on. */
function misplaced(number: number, file: string): Uint8Array {
  const place = (more: number) => `${String(file.indexOf(`\n${number} 0 obj`) + 1 + more).padStart(10, '0')} 00000 n`;
  return asBytes(file.replace(place(0), place(5)));
}

/** What is wrong with a file, the file, and what pdf.js shows of it, page by page. */
export type Damaged = [what: string, file: Uint8Array, shown: string[]];

export const damaged: Damaged[] = [
  // The list of pages, which is a tree in a PDF.
  ['nothing says what it is', written({
    1: '<< /Pages 2 0 R >>', 2: '<< /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',
    3: page(6, `/Parent 2 0 R ${A4}`), 4: page(7, `/Parent 2 0 R ${A4}`), 5: page(8, `/Parent 2 0 R ${A4}`),
  }), ALL],
  ['one page does not say that it is one', written({ 4: page(7, `/Parent 2 0 R ${A4}`) }), ALL],
  ['the pages say it in a word of their own', written({
    3: page(6, `/Type /page /Parent 2 0 R ${A4}`), 4: page(7, `/Type /PAGE /Parent 2 0 R ${A4}`), 5: page(8, `/Type /Pages /Parent 2 0 R ${A4}`),
  }), ALL],
  ['a page says it somewhere else', written({ 4: page(7, `/Type 10 0 R /Parent 2 0 R ${A4}`), 10: '/Page' }), ALL],
  ['nothing says it in a word', written({
    1: '<< /Type () /Pages 2 0 R >>', 2: '<< /Type 5 /Kids [3 0 R 10 0 R] /Count 3 >>', 10: '<< /Type [] /Parent 2 0 R /Kids [4 0 R 5 0 R] /Count 2 >>',
    3: page(6, `/Type << >> /Parent 2 0 R ${A4}`), 4: page(7, `/Type 9 0 R /Parent 10 0 R ${A4}`), 5: page(8, `/Type null /Parent 10 0 R ${A4}`),
  }), ALL],
  ['only an old list, which nothing leads to any more, says what it is', written({
    1: '<< /Pages 2 0 R >>', 10: '<< /Type /Catalog /Pages 11 0 R >>',
    11: '<< /Type /Pages /Kids [12 0 R] /Count 1 >>', 12: `<< /Type /Page /Parent 11 0 R ${A4} >>`,
  }), ALL],
  ['fewer pages are counted than there are', written({ 2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 2 >>' }), ['First', 'Second']],
  ['more pages are counted than there are', written({ 2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 5 >>' }), ALL],
  ['the pages are not counted', written({ 2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] >>' }), ALL],
  ['a branch counts fewer pages than it has', written({
    2: '<< /Type /Pages /Kids [10 0 R 5 0 R] /Count 2 >>', 10: '<< /Type /Pages /Parent 2 0 R /Kids [3 0 R 4 0 R] /Count 1 >>',
    3: page(6, `/Type /Page /Parent 10 0 R ${A4}`), 4: page(7, `/Type /Page /Parent 10 0 R ${A4}`),
  }), ['First', 'Third']],
  ['a branch counts more pages than it has', written({
    2: '<< /Type /Pages /Kids [10 0 R 5 0 R] /Count 3 >>', 10: '<< /Type /Pages /Parent 2 0 R /Kids [3 0 R 4 0 R] /Count 7 >>',
    3: page(6, `/Type /Page /Parent 10 0 R ${A4}`), 4: page(7, `/Type /Page /Parent 10 0 R ${A4}`),
  }), ALL],
  ['a page is written into the list itself', written({ 2: `<< /Type /Pages /Kids [3 0 R ${page(7)} 5 0 R] /Count 3 >>` }), ALL],
  ['the pages do not say where they are listed', written({ 3: page(6, `/Type /Page ${A4}`), 4: page(7, `/Type /Page ${A4}`), 5: page(8, `/Type /Page ${A4}`) }), ALL],
  ['a page says neither that it is one nor where it is listed', written({ 4: page(7, `/Type /Pag- ${A4}`) }), ALL],
  ['two pages say that they are listed in each other', written({ 3: page(6, `/Type /Page /Parent 4 0 R ${A4}`), 4: page(7, `/Type /Page /Parent 3 0 R ${A4}`) }), ALL],
  ['the pages say that they are listed in something else', written({
    2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 /MediaBox [0 0 400 720] /Rotate 90 >>',
    3: page(6, '/Type /Page /Parent 6 0 R'), 4: page(7, '/Type /Page /Parent << /MediaBox [0 0 500 800] >>'), 5: page(8, '/Type /Page /Parent null'),
  }), ALL],
  ['a branch does not say what it is, and its pages take their size and their turn from it', written({
    2: '<< /Type /Pages /Kids [10 0 R 5 0 R] /Count 3 >>', 10: '<< /Parent 2 0 R /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 400 720] /Rotate 90 >>',
    3: page(6, '/Type /Page /Parent 10 0 R'), 4: page(7, '/Type /Page /Parent 10 0 R /Rotate 0'),
  }), ALL],
  ['there is a page in place of the list', written({ 1: '<< /Type /Catalog /Pages 4 0 R >>' }), ['Second']],
  ['the list says that it is a page', written({ 2: '<< /Type /Page /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>' }), ALL],
  ['there is nothing in the list, and it does not say so', written({ 2: '<< /Type /Pages >>' }), ['']],
  // Values that pdf-lib cannot read. It then gives up on all that is said with them.
  ['a page is turned by "90-"', written({ 4: page(7, `/Type /Page /Parent 2 0 R ${A4} /Rotate 90-`) }), ALL],
  ['there is a word where a value belongs', written({ 4: page(7, `/Type /Page /Parent 2 0 R ${A4} /Foo Bar`) }), ALL],
  ['there is a number that belongs to nothing', written({ 4: page(7, `/Type /Page 7 /Parent 2 0 R ${A4}`) }), ALL],
  ['the list of pages has a word where a value belongs', written({
    1: '<< /Type /Catalog /Foo Bar /Pages 2 0 R >>', 2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 /Foo Bar >>',
  }), ALL],
  ['what a page draws has one', written({ 7: text('Second', '/Foo Bar') }), ALL],
  ['the font has one', written(oddFont), ['First', 'Second', '->hird']],
  ['the font is cut off, in a pack', asBytes(cutFont), ALL],
  ['a page has one, and all pages are packed together', asBytes(packed({ ...SOUND, 3: ODD_PAGE })), ALL],
  ['a page has one, packed with another page that was changed later', asBytes(changed(packed({ ...SOUND, 3: ODD_PAGE }))), ['First', 'Changed', 'Third']],
  ['a page has one, and so has the later change of another page', asBytes(changed(packed({ ...SOUND, 3: ODD_PAGE }), '/Foo Bar')), ['First', 'Changed', 'Third']],
  ['a page has one, packed with a change of another page', asBytes(packed({ 3: ODD_PAGE, 4: page(10), 10: text('Changed') }, asText(written()))), ['First', 'Changed', 'Third']],
  // Where such an object ends. pdf-lib goes on to the next "endobj", over whatever is in between, and drops it if there is none.
  ['a page has one, and there is no "endobj" after it', asBytes(unended(3, asText(written({ 3: ODD_PAGE })))), ALL],
  ['the later change of a page has one, and there is no "endobj" after it', asBytes(unended(4, unended(10, changed(asText(written()), '/Foo Bar')))), ['First', 'Changed', 'Third']],
  ['its trailer has one', written({}, '/Foo Bar'), ALL],
  ['its trailer has one, and is packed with the list of contents', asBytes(packed({ ...SOUND, 1: '<< /Pages 2 0 R >>' }, HEADER, '/Foo Bar')), ALL],
  // Where the content of a page ends. pdf-lib gives up on it, and the page would lose it once something is written there.
  ['the word after the content of a page is misspelled', endedWith('endsteam'), ALL],
  ['the word after the content of a page is cut short', endedWith('endstrea'), ALL],
  // The content then goes on to the next such word, and the page that has this one is still there.
  ['the word after the content of a page is not there', endedWith(''), ['First', 'SecondThird', 'Third']],
  ['the content of a page says "stream" and "endstream", and its length is an object of its own', written({
    7: stream('BT /F1 18 Tf 60 700 Td (Upstream, midstream, downstream, endstream) Tj ET', '/Length 10 0 R'), 10: '73',
  }), ['First', 'Upstream, midstream, downstream, endstream', 'Third']],
  // Values of another kind than they have to be. pdf-lib fails on them, but only when something is put on the page.
  ['an empty list is written in place of an empty dictionary, and the other way round', written({
    2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 /Resources [] >>',
    3: `<< /Type /Page /Parent 2 0 R ${A4} /Contents 6 0 R >>`,
    4: `<< /Type /Page /Parent 2 0 R ${A4} /Contents 7 0 R /Resources [] >>`,
    5: `${page(8).slice(0, -2)}/Annots << >> >>`,
  }), ALL],
  ['something else stands where the content of a page is listed', written({
    4: `<< /Type /Page /Parent 2 0 R ${A4} /Contents [null 7 0 R] /Resources << /Font << /F1 9 0 R >> >> >>`,
    5: `<< /Type /Page /Parent 2 0 R ${A4} /Contents << >> /Resources << >> >>`,
  }), ['First', 'Second', '']],
  ['there is a word where the fonts of a page are listed', written({ 4: page(7).replace(/<< \/F1 9 0 R >>/, 'Foo') }), ['First', '', 'Third']],
  // What a page takes from above. pdf.js puts all lists of fonts and pictures together, and a null hides what is above it.
  ['a page takes all from above', below(''), ['First', 'Second', '->hird']],
  ['a page lists something to draw with, but the font for it is listed above', below('/Resources << /ProcSet [/PDF /Text] >>'), ['First', 'Second', '->hird']],
  ['a page says null where there is a font, a size and a turn above', below('/Resources null /MediaBox null /Rotate null'), ALL],
  ['a page has an empty list where there is a font above', below('/Resources []'), ALL],
  // pdf-lib leaves such objects out of the new file.
  ['what two pages draw says that it is a list of contents, or a pack of objects', written({ 7: text('Second', '/Type /XRef'), 8: text('Third', '/Type /ObjStm') }), ALL],
  // The short names are for the small pictures among the commands. pdf.js goes by them for any stream, and before the others.
  ['what the pages draw is packed, and it is said by short names how', written({
    6: stream(deflateSync(text('First').body), '/F /FlateDecode'),
    7: stream(`${deflateSync(text('Second').body).toString('hex')}>`, '/F [/AHx /Fl] /Filter /ASCII85Decode'),
    8: stream(deflateSync(text('Third').body), '/Filter /FlateDecode /DP null /DecodeParms << /Predictor 12 /Columns 9 >>'),
  }), ALL],
  // The next new object would get the number of the first one, and the page would be written in whatever that is.
  ['the fonts of two pages are missing', written({
    4: page(7).replace('/F1 9 0 R', '/F1 10 0 R'), 5: page(8).replace('/F1 9 0 R', '/F1 99999999999999999999 0 R'),
  }), ALL],
  // pdf.js reads the whole form before it draws a page with a field on it, and gives up on all such pages if it cannot.
  ['the name of a field is nothing', withField('null'), ALL],
  ['the name of a field is a list', withField('[1]'), ALL],
  ['a field is not where the file says that it is', misplaced(11, asText(withField('(city)'))), ALL],
  // The file around it.
  ['it does not begin as a PDF', asBytes(asText(written()).replace('%PDF', 'XPDF')), ALL],
  ['it does not say which PDF it is', asBytes(asText(written()).replace('%PDF-1.7', '%PDF-???')), ALL],
  ['it begins with something else', asBytes(`HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\n\r\n${asText(written())}`), ALL],
  ['it says wrong where its list of contents is', asBytes(asText(written()).replace(/startxref\n\d+/, 'startxref\n12')), ALL],
  ['its list of contents is packed as hardly any program does it', byDistance(packed(SOUND)), ALL],
  ['its pages were taken out of a book, and have the numbers that they had there', asBytes(packed(fromBook)), ALL],
  ['a page points to something that is not there, and that has the highest number there can be', written({ 4: page(7, `/Type /Page /Parent 2 0 R ${A4} /Missing 8388606 0 R`) }), ALL],
  ['it is cut off in its last line', cutBefore(asText(written()), `\n${asText(written()).lastIndexOf('xref\n0 ')}`), ALL],
  ['it is cut off in its last change', cutBefore(changed(asText(written())), 'trailer'), ALL],
  ['it is cut off in its trailer', cutBefore(asText(written()), ' >>\nstartxref'), ALL],
  // Without its last brackets such an object goes on in the next one, and has what is said there too.
  ['the last brackets of its catalog are missing', written({ 1: '<< /Type /Catalog /Pages 2 0 R' }), ALL],
  ['the last brackets of its list of pages are missing', written({ 2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 /MediaBox [0 0 300 400]' }), ALL],
];

/** Here one object is several pages, so what is written on one of them is on all, unless a tool makes separate pages of it. */
export const repeated: Damaged = ['it has a page in several places, and that page names another list as its parent', written({
  2: '<< /Type /Pages /Kids [10 0 R 5 0 R] /Count 5 >>', 10: '<< /Type /Pages /Parent 2 0 R /Kids [3 0 R 4 0 R 4 0 R 5 0 R] /Count 4 >>',
}), ['First', 'Second', 'Second', 'Third', 'Third']];

const list = (kids: string, count: number): Objects => ({ 2: `<< /Type /Pages /Kids [${kids}] /Count ${count} >>` });
const under = (branch: number, content: number) => page(content, `/Type /Page /Parent ${branch} 0 R ${A4}`);
/** The three pages in two branches. On its way to the last one pdf.js does not come by the second one. */
const inBranches = (second = '4 0 R'): Uint8Array => written({
  ...list('10 0 R 11 0 R', 3),
  10: `<< /Type /Pages /Parent 2 0 R /Kids [3 0 R ${second}] /Count 2 >>`, 11: '<< /Type /Pages /Parent 2 0 R /Kids [5 0 R] /Count 1 >>',
  3: under(10, 6), 4: under(10, 7), 5: under(11, 8),
});
const cutOff = (file: Uint8Array) => cutBefore(asText(file), ' >>\nstartxref');
/** The way a program takes something out that does not write the whole file anew: it is only marked as free. */
function deleted(number: number, file: string): Uint8Array {
  const place = String(file.indexOf(`\n${number} 0 obj`) + 1).padStart(10, '0');
  return asBytes(file.replace(`${place} 00000 n`, '0000000000 00001 f'));
}
/** A download that was broken off: whatever had come by then is in its place, and in the place of the rest are zeros. */
function notArrived(number: number, file: string): Uint8Array {
  const from = file.indexOf(`\n${number} 0 obj`) + 1;
  const to = file.indexOf('endobj', from);
  return asBytes(`${file.slice(0, from)}${'\0'.repeat(to - from)}${file.slice(to)}`);
}

/**
 * A page is not in the file. pdf.js does not get past the place where it should be, so by itself it does not show what comes
 * after that either. Here stand all the pages that are left.
 */
export const lacking: Damaged[] = [
  ['its first page is missing', written(list('77 0 R 4 0 R 5 0 R', 3)), ['Second', 'Third']],
  ['a page in the middle is missing', written(list('3 0 R 77 0 R 5 0 R', 3)), ['First', 'Third']],
  ['its last page is missing', written(list('3 0 R 4 0 R 77 0 R', 3)), ['First', 'Second']],
  ['two pages in a row are missing', written(list('3 0 R 77 0 R 78 0 R 5 0 R', 4)), ['First', 'Third']],
  ['there is nothing where a page is listed', written(list('3 0 R null 5 0 R', 3)), ['First', 'Third']],
  ['something else is listed in place of a page', written(list('3 0 R [200 200 0 0] 5 0 R', 3)), ['First', 'Third']],
  ['a page cannot be read', written({ 4: ')' }), ['First', 'Third']],
  ['a part of it has not arrived, and a page was in that', notArrived(4, asText(written())), ['First', 'Third']],
  // Whoever has taken it out does not want it back.
  ['a page is marked as deleted, and still in it', deleted(4, asText(written())), ['First', 'Third']],
  ['a page in a branch is missing', inBranches('77 0 R'), ['First', 'Third']],
  ['a whole branch is missing', written(list('3 0 R 77 0 R 5 0 R', 4)), ['First', 'Third']],
  ['a page is missing, and nothing says how many there should be', written({ 2: '<< /Type /Pages /Kids [3 0 R 77 0 R 5 0 R] >>' }), ['First', 'Third']],
  // pdf.js looks through such a file by itself, and puts an empty page in the place of the first one.
  ['it is cut off in its trailer, and its first page is missing', cutOff(written(list('77 0 R 4 0 R 5 0 R', 3))), ['Second', 'Third']],
  ['it is cut off in its trailer, and its last page is missing', cutOff(written(list('3 0 R 4 0 R 77 0 R', 3))), ['First', 'Second']],
];

/** Every page is in the file, but pdf.js does not find all of them by itself either. */
export const overlooked: Damaged[] = [
  // It takes the list for one that goes in circles.
  ['its last page is the one before it once more', written(list('3 0 R 4 0 R 4 0 R', 3)), ['First', 'Second', 'Second']],
  ['its last page is an earlier one once more', written(list('3 0 R 4 0 R 5 0 R 4 0 R', 4)), ['First', 'Second', 'Third', 'Second']],
  ['a page in a branch is not where the file says that it is', misplaced(4, asText(inBranches())), ALL],
  // Whoever took it out has counted those that are left, so nobody misses it.
  ['a page that was taken out of it is still listed', written(list('3 0 R null 5 0 R', 2)), ['First', 'Third']],
];

/** pdf.js shows all three pages of it, but there is a small picture where a value belongs, and nobody can tell what is what in that. */
export const turnedDown = written({ 9: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Foo BI /W 1 /H 1 /BPC 8 /CS /G ID x EI >>' });

/** pdf.js shows an empty page in the place of the second one, where there is a font. Nobody can write such a page. */
export const unwritable = written(list('3 0 R 9 0 R 5 0 R', 3));
