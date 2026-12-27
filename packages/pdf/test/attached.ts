import { deflateSync } from 'node:zlib';
import { readPdf } from '../../e2e/src/readPdf.ts';
import { rawPages, rawPdf, stream, type RawOptions, type Stream } from '../../e2e/src/samples/rawPdf.ts';

/** The data of an electronic invoice, or what stands for it. */
export const INVOICE = '<rsm:CrossIndustryInvoice>Total: 1200.00 EUR</rsm:CrossIndustryInvoice>';
const PARAMS = `/Params << /Size ${INVOICE.length} /ModDate (D:20241103101500+01'00') >>`;

/** Rows as a PNG has them: in front of each stands how it was changed, which here is not at all. */
const inRows = (text: string, columns: number) => text.match(new RegExp(`[^]{1,${columns}}`, 'g'))!.map((row) => `\0${row.padEnd(columns)}`).join('');

/** All the ways in which a file can be stored in a PDF, each with what readers call the file and what is in it. */
const WAYS: [how: string, name: string, content: string, spec: string, file: Stream][] = [
  ['packed, as most are', 'factur-x.xml', INVOICE,
    '/F (factur-x.xml) /UF (factur-x.xml) /Desc (Invoice data) /AFRelationship /Alternative', stream(deflateSync(INVOICE), `/Subtype /text#2Fxml ${PARAMS} /Filter /FlateDecode`)],
  ['as it is', 'plain.txt', 'as it is', '/UF (plain.txt)', stream('as it is')],
  ['packed twice', 'twice.txt', 'packed twice', '/UF (twice.txt)', stream(`${deflateSync('packed twice').toString('hex')}>`, '/Filter [/ASCIIHexDecode /FlateDecode] /DecodeParms [null null]')],
  ['packed in rows', 'rows.txt', 'in rows '.repeat(4), '/UF (rows.txt)',
    stream(deflateSync(inRows('in rows '.repeat(4), 8)), '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 8 >>')],
  ['packed, and said so by names for small pictures', 'short.txt', 'by short names '.repeat(3), '/UF (short.txt)',
    stream(deflateSync(inRows('by short names '.repeat(3), 15)), '/F /FlateDecode /DP << /Predictor 12 /Columns 15 >>')],
  ['packed as old programs did', 'runs.txt', 'aaaaaaaab', '/UF (runs.txt)', stream(Uint8Array.of(249, 97, 0, 98, 128), '/Filter /RunLengthDecode')],
  ['with a wrong length', 'length.txt', 'longer than it says', '/UF (length.txt)', stream(deflateSync('longer than it says'), '/Length 3 /Filter /FlateDecode')],
  ['cut off', 'cut.txt', 'c'.repeat(500), '/UF (cut.txt)', stream(deflateSync('c'.repeat(500)).subarray(0, -5), '/Filter /FlateDecode')],
  ['empty', 'empty.txt', '', '/UF (empty.txt)', stream('')],
  ['with a name in the old place only', 'old place.txt', 'old', '/F (old place.txt)', stream('old')],
  ['with a name for Unix only', 'unix.txt', 'unix', '/Unix (unix.txt)', stream('unix')],
  ['with a name in another alphabet', 'Фактура 7.xml', 'Cyrillic', '/F (7.xml) /UF <feff04240430043a044204430440043000200037002e0078006d006c>', stream('Cyrillic')],
  ['with a name written the new way', 'Rechnung für März.txt', 'new', '/UF <efbbbf526563686e756e672066c3bc72204dc3a4727a2e747874>', stream('new')],
  ['with an accent, and in brackets', 'Übersicht (neu).txt', 'accent', '/F (\\334bersicht \\(neu\\).txt)', stream('accent')],
  ['with the folder it lay in', 'offer.txt', 'folder', '/F (C:\\\\Users\\\\Maria\\\\offer.txt) /UF (/Users/maria/offer.txt)', stream('folder')],
];

/** What is attached to `attachedInEveryWay()`, by name. */
export const EVERY_WAY = Object.fromEntries(WAYS.map(([, name, content]) => [name, content]));

/**
 * An invoice of one page. Files are attached to it in all of these ways, and the list of them has several levels. The first
 * of them the document counts as its own.
 */
export function attachedInEveryWay(options?: RawOptions): Uint8Array {
  const numberOf = (index: number) => 100 + 2 * index;
  // Where nothing but these files is locked, pdf.js goes by what each says that it is.
  const type = options?.lock?.onlyFiles ? '/Type /EmbeddedFile ' : '';
  // One entry out of two stands in the list itself, and not in an object of its own.
  const entry = ([, , , spec]: (typeof WAYS)[number], index: number) => `<< /Type /Filespec ${spec} /EF << /F ${numberOf(index) + 1} 0 R >> >>`;
  const pairs = WAYS.map((way, index) => `(${String(index).padStart(2, '0')}) ${index % 2 === 0 ? `${numberOf(index)} 0 R` : entry(way, index)}`);
  return rawPdf('invoice.pdf', {
    ...rawPages(['Invoice']),
    1: '<< /Type /Catalog /Pages 2 0 R /Names 20 0 R /AF [100 0 R] >>',
    20: '<< /EmbeddedFiles 21 0 R >>',
    21: '<< /Kids [22 0 R 23 0 R] >>',
    22: '<< /Kids [24 0 R] /Limits [(00) (04)] >>',
    23: `<< /Names [${pairs.slice(5).join(' ')}] /Limits [(05) (${String(WAYS.length - 1).padStart(2, '0')})] >>`,
    24: `<< /Names [${pairs.slice(0, 5).join(' ')}] /Limits [(00) (04)] >>`,
    ...Object.fromEntries(WAYS.flatMap((way, index) => [[numberOf(index), entry(way, index)], [numberOf(index) + 1, { ...way[4], dictionary: type + way[4].dictionary }]])),
  }, options).bytes;
}

/** The files that readers list, by name, each with one character for a byte. */
export const listedIn = async (bytes: Uint8Array, password?: string): Promise<Record<string, string>> => (await readPdf({ bytes }, { password })).attached;
