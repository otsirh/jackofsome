/** A document with something of everything that a page can have, in which one value is not what it should be. */
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll } from 'vitest';
import { PDFJS_FOLDER } from '../../e2e/src/readPdf.ts';
import { rawPdf, stream, type Stream } from '../../e2e/src/samples/rawPdf.ts';
import { any, several, type Next } from '../../kit/test/promise.ts';
import { inBrotli } from './inBrotli.ts';

/** What only one of the three pages has to say: in its text, in a field, in a note, on a stamp, in a bookmark. */
export const OWN = [['ALPHAONE', 'FIELDONE', 'TOWNONE'], ['BETATWO', 'NOTETWO', 'TITLETWO'], ['GAMMATHREE', 'STAMPTHREE']];

interface Piece {
  says: string;
  draws?: string;
}

const drawing = (word: string) => `q BT /F1 14 Tf 10 180 Td (${word}) Tj ET Q q 40 0 0 40 10 100 cm /Im1 Do Q q 30 0 0 30 60 105 cm /Im2 Do Q
  q 1 0 0 1 100 110 cm /Fm Do Q /OC /L1 BDC BT /F1 9 Tf 100 140 Td (LAYERON) Tj ET EMC /OC /L2 BDC BT /F1 9 Tf 100 95 Td (LAYEROFF) Tj ET EMC
  q /Pattern cs /P1 scn 100 20 80 12 re f Q q /G1 gs 0 0 1 rg 20 20 40 12 re f Q`;
const look = (width: number, height: number, draws: string): Piece => ({ says: `/Type /XObject /Subtype /Form /BBox [0 0 ${width} ${height}] /Resources << /Font << /F1 10 0 R >> >>`, draws });
const picture = (colors: string, more = ''): Piece => ({ says: `/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace ${colors} /BitsPerComponent 8 ${more}`, draws: 'Az9 pQ~7kLm!'.slice(0, colors === '/DeviceRGB' ? 12 : 4) });
const widget = (page: number, rect: string, more: string) => ({ says: `/Type /Annot /Subtype /Widget /F 4 /P ${page} 0 R /Rect [${rect}] /DA (/F1 10 Tf 0 g) ${more}` });
const [firstHalf, secondHalf] = drawing('BETATWO').split(/(?=q 40 0)/) as [string, string];

const PIECES: Record<number, Piece> = {
  1: { says: `/Type /Catalog /Pages 2 0 R /Outlines 30 0 R /PageMode /UseNone /AcroForm << /Fields [20 0 R 21 0 R 22 0 R 23 0 R] /DA (/F1 10 Tf 0 g) /DR << /Font << /F1 10 0 R >> >> >>
    /OCProperties << /OCGs [15 0 R 16 0 R] /D << /ON [15 0 R] /OFF [16 0 R] /Order [15 0 R 16 0 R] >> >>` },
  2: { says: '/Type /Pages /Kids [3 0 R 4 0 R] /Count 3 /MediaBox [0 0 200 200] /Resources 17 0 R' },
  3: { says: '/Type /Page /Parent 2 0 R /Contents 7 0 R /Annots [20 0 R 21 0 R 22 0 R 26 0 R]' },
  4: { says: '/Type /Pages /Parent 2 0 R /Kids [5 0 R 6 0 R] /Count 2' },
  5: { says: '/Type /Page /Parent 4 0 R /Contents [8 0 R 18 0 R] /Annots [24 0 R 25 0 R 27 0 R 28 0 R]' },
  6: { says: '/Type /Page /Parent 4 0 R /Contents 9 0 R /Annots [29 0 R] /Rotate 90 /CropBox [0 0 200 200] /Resources 17 0 R' },
  7: { says: '', draws: drawing('ALPHAONE') }, 8: { says: '', draws: firstHalf }, 18: { says: '', draws: secondHalf }, 9: { says: '', draws: drawing('GAMMATHREE') },
  10: { says: '/Type /Font /Subtype /Type1 /BaseFont /Helvetica' },
  11: picture('/DeviceRGB', '/SMask 19 0 R'), 12: picture('[/Indexed /DeviceRGB 3 <ff000000ff000000ff999900>]'), 19: picture('/DeviceGray'),
  13: { says: '/Type /XObject /Subtype /Form /BBox [0 0 60 16] /Matrix [1 0 0 1 0 0] /Resources << /XObject << /In 14 0 R >> >> /Group << /S /Transparency >>', draws: '1 0 0 RG 0 0 60 16 re S 1 0 0 1 2 2 cm /In Do' },
  14: look(50, 12, '0 0.5 0 rg 0 0 10 10 re f BT /F1 8 Tf 12 1 Td (INNER) Tj ET'),
  15: { says: '/Type /OCG /Name (Shown)' }, 16: { says: '/Type /OCG /Name (Not shown)' },
  17: { says: `/Font << /F1 10 0 R >> /XObject << /Im1 11 0 R /Im2 12 0 R /Fm 13 0 R >> /ExtGState << /G1 << /Type /ExtGState /ca 0.5 /CA 0.5 >> >> /Properties << /L1 15 0 R /L2 16 0 R >>
    /Pattern << /P1 << /Type /Pattern /PatternType 2 /Shading << /ShadingType 2 /ColorSpace /DeviceRGB /Coords [100 0 180 0] /Function << /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1 >> >> >> >>` },
  20: widget(3, '10 60 90 74', '/FT /Tx /T (name) /V (FIELDONE) /MK << /BC [0 0 1] /BG [0.9 0.9 1] >> /AP << /N 32 0 R >>'), 32: look(80, 14, '0.9 0.9 1 rg 0 0 80 14 re f BT /F1 10 Tf 0 g 2 4 Td (FIELDONE) Tj ET'),
  21: widget(3, '100 60 112 72', '/FT /Btn /T (ok) /V /Yes /AS /Yes /AP << /N << /Yes 33 0 R /Off 34 0 R >> >>'), 33: look(12, 12, '0 0 12 12 re S 2 2 8 8 re f'), 34: look(12, 12, '0 0 12 12 re S'),
  22: widget(3, '120 60 190 74', '/FT /Ch /Ff 131072 /T (town) /V (TOWNONE) /Opt [(TOWNONE) (Oslo)] /AP << /N 35 0 R >>'), 35: look(70, 14, 'BT /F1 10 Tf 0 g 2 4 Td (TOWNONE) Tj ET'),
  23: { says: '/FT /Btn /Ff 49152 /T (pick) /V /a /Kids [24 0 R 25 0 R]' },
  24: widget(5, '10 40 20 50', '/Parent 23 0 R /AS /a /AP << /N << /a 33 0 R /Off 34 0 R >> >>'), 25: widget(5, '30 40 40 50', '/Parent 23 0 R /AS /Off /AP << /N << /b 33 0 R /Off 34 0 R >> >>'),
  26: { says: '/Type /Annot /Subtype /Link /Rect [10 80 40 90] /Border [0 0 1] /C [0 0 1] /Dest [6 0 R /Fit]' },
  27: { says: '/Type /Annot /Subtype /Highlight /Rect [10 150 80 165] /QuadPoints [10 165 80 165 10 150 80 150] /C [1 1 0] /Contents (NOTETWO) /Popup 28 0 R /P 5 0 R /AP << /N 36 0 R >>' }, 36: look(70, 15, '1 1 0 rg 0 0 70 15 re f'),
  28: { says: '/Type /Annot /Subtype /Popup /Rect [100 100 150 150] /Parent 27 0 R /Open false' },
  29: { says: '/Type /Annot /Subtype /Stamp /Rect [110 150 190 170] /F 4 /P 6 0 R /AP << /N 37 0 R >>' }, 37: look(80, 20, '0.8 0 0 RG 1 1 78 18 re S BT /F1 9 Tf 0.8 0 0 rg 6 6 Td (STAMPTHREE) Tj ET'),
  30: { says: '/Type /Outlines /First 31 0 R /Last 31 0 R /Count 1' }, 31: { says: '/Title (TITLETWO) /Parent 30 0 R /Dest [5 0 R /Fit]' },
};
const NUMBERS = Object.keys(PIECES).map(Number);

const VALUES = /\/[A-Za-z]\w*|\d+ 0 R|-?\d+(?:\.\d+)?|\([^()]*\)/g;
const ODD = [
  'null', '0', '1', '-1', '0.5', '3', '45', '90', '450', '2147483647', '-2147483648', 'true', '()', '(x)', '<feff0416>', '[]', '<< >>', '[0 0 0 0]', '[100 100 50 50]', '[0 0 200 200]',
  '/Page', '/Pages', '/Font', '/XObject', '/Form', '/Image', '/Yes', '/Off', '/DeviceRGB', '/DeviceGray', '/Pattern', '/Widget', '/Link', '/FlateDecode', '/Tx', '/Btn', '/Ch', '/Sig', '/Fit', '/F1', '/Im1', '/Fm',
  '/Rotate', '/CropBox', '/Resources', '/Contents', '/Annots', '/Parent', '/Kids', '/Count', '/Type', '/UserUnit', '/AP', '/AS', '/V', '/Ff', '/MaxLen', '/OC', '/StructParents', '/Metadata', '/B', '/AA',
];
const NAMES = ODD.filter((value) => value.startsWith('/'));
// The first two only in what a page draws. In a drawing of its own pdf.js loses count with one too many, and how that looks depends on all that is around it.
const ODD_STEPS = ['q', 'Q', 'BT', 'ET', 'W n', '0 0 0 0 re W n', '/None Do', '/L2 BDC', 'EMC', 'BI /W 1 /H 1 /BPC 8 /CS /G ID a EI', '/F1 0 Tf', '3 Tr', '0 0 0 0 0 0 cm', '/P1 sh', '1e9 0 0 1e9 0 0 cm'];

/** One value, by its place among those of a piece, and what stands there now. */
export interface Change {
  piece: number;
  isDrawn: boolean;
  at: number;
  was: string;
  is: string;
}

/**
 * The name of a field stays. While pdf.js cannot read a form, it draws nothing at all that lies on the pages, so such a file
 * looks better afterwards than before.
 */
const places = (text: string, isDrawn: boolean) => (isDrawn ? [...text.matchAll(/\S+/g)]
  : [...text.matchAll(VALUES)].filter(({ index }) => !text.slice(index).startsWith('/T ') && !text.slice(0, index).endsWith('/T ')));

/** One value that is wrong, or none. With more of them nearly every file is beyond help, and there are too many to try them all. */
export const changes = (next: Next): Change[] => several(next, 1, () => {
  const piece = any(next, NUMBERS);
  const { says, draws } = PIECES[piece]!;
  const isDrawn = !says || (!says.includes('/Image') && draws !== undefined && next(2) === 1);
  const all = places(isDrawn ? draws! : says, isDrawn);
  const at = next(all.length);
  const was = (isDrawn ? draws! : says).slice(Math.max(0, all[at]!.index - 20), all[at]!.index + all[at]![0].length);
  // Outside of a browser pdf.js goes through a picture dot by dot, and one without an end takes for ever.
  const isSize = /\/(Width|Height|BitsPerComponent) \d+$/.test(was);
  const other = `${next(4) === 3 ? 99 : any(next, NUMBERS)} 0 R`;
  // What lies on a page and is listed twice is drawn twice, and its edges come out darker. A second copy of the page has it once.
  const isThere = /^2\d /.test(other) && says.includes(other);
  // With anything else than a name in the place of one, this would be no dictionary any more.
  const odd = all[at]![0].startsWith('/') ? NAMES : isSize ? ODD.slice(0, 7) : ODD;
  return { piece, isDrawn, at, was, is: isDrawn ? any(next, piece < 10 || piece === 18 ? ODD_STEPS : ODD_STEPS.slice(2)) : odd !== NAMES && next(4) === 3 && !isThere ? other : any(next, odd) };
});

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One drawing that all pages have in them, and each of them shows another line of it. The rest is out of sight. */
export const LINES = ['LINEONE', 'LINETWO', 'LINETHREE'];
export const LINE: Area = { x: 130, y: 8, width: 65, height: 16 };
function addLines(pieces: Record<number, Piece>): void {
  pieces[40] = look(65, 60, `BT /F1 9 Tf 0 64 Td ${LINES.map((line) => `0 -20 Td (${line}) Tj`).join(' ')} ET`);
  pieces[17]!.says = pieces[17]!.says.replace('/Fm 13 0 R', '$& /Lines 40 0 R');
  for (const [index, piece] of [7, 18, 9].entries()) pieces[piece]!.draws += ` q ${LINE.x} ${200 - LINE.y - LINE.height} ${LINE.width} ${LINE.height} re W n 1 0 0 1 ${LINE.x} ${136 + 20 * index} cm /Lines Do Q`;
}

/** All its objects, and nothing is packed. */
export function richObjects(wrong: Change[] = [], hasLines = false): Record<number, string | Stream> {
  const pieces = structuredClone(PIECES);
  for (const { piece, isDrawn, at, is } of wrong) {
    const text = (isDrawn ? pieces[piece]!.draws : pieces[piece]!.says)!;
    const place = places(text, isDrawn)[at];
    if (!place) continue;
    pieces[piece]![isDrawn ? 'draws' : 'says'] = text.slice(0, place.index) + is + text.slice(place.index + place[0].length);
  }
  if (hasLines) addLines(pieces);
  return Object.fromEntries(Object.entries(pieces).map(([number, { says, draws }]) => [number, draws === undefined ? `<< ${says} >>` : stream(draws, says)]));
}

/** Of these no other tool could make anything if they stayed in Brotli: a part of what a page draws, a picture, a drawing, a mask. */
const IN_BROTLI = new Set([8, 12, 13, 19]);

export function rich(wrong: Change[], hasLines = false): Uint8Array {
  const objects = Object.entries(richObjects(wrong, hasLines));
  return rawPdf('', Object.fromEntries(objects.map(([number, object]) => [number, typeof object !== 'string' && IN_BROTLI.has(Number(number)) ? inBrotli(object) : object]))).bytes;
}

// ------------------------------------------------------- what is seen of it

interface Seen {
  text: string;
  width: number;
  height: number;
  dots: Uint8ClampedArray;
}
export interface Shown {
  /** Null for a page that cannot be shown. */
  pages: (Seen | null)[];
  refs: { num: number; gen: number }[];
}

export const openIt = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), verbosity: 0, standardFontDataUrl: `${PDFJS_FOLDER}/standard_fonts/` });

/** What pdf.js shows of a file, or null if it cannot open it. Each page can be turned back by as much as somebody has turned it. */
export async function show(bytes: Uint8Array, turns: number[] = []): Promise<Shown | null> {
  const task = openIt(bytes);
  try {
    const doc = await task.promise;
    const shown: Shown = { pages: [], refs: [] };
    for (let number = 1; number <= Math.min(doc.numPages, 8); number++) {
      try {
        const page = await doc.getPage(number);
        shown.refs.push(page.ref!);
        const { items } = await page.getTextContent();
        const viewport = page.getViewport({ scale: 1, rotation: page.rotate - (turns[number - 1] ?? 0) });
        const [width, height] = [Math.round(viewport.width), Math.round(viewport.height)];
        const seen = { text: items.map((item) => ('str' in item ? item.str : '')).join('|'), width, height, dots: new Uint8ClampedArray() };
        // A page can say that it is a mile wide.
        if (width > 0 && height > 0 && width < 900 && height < 900) {
          const { canvas } = (doc.canvasFactory as { create: (width: number, height: number) => { canvas: HTMLCanvasElement } }).create(width, height);
          await page.render({ canvas, viewport }).promise;
          seen.dots = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
        }
        shown.pages.push(seen);
      } catch {
        shown.pages.push(null);
      }
    }
    return shown;
  } catch {
    return null;
  } finally {
    await task.destroy();
  }
}

/** How many dots of a page have clearly changed, apart from those in one part of it. */
export function changedDots(before: Seen, after: Seen, except?: Area): number {
  if (before.dots.length !== after.dots.length) return Infinity;
  let count = 0;
  for (let at = 0; at < before.dots.length; at += 4) {
    const [x, y] = [(at / 4) % before.width, Math.floor(at / 4 / before.width)];
    if (except && x >= except.x && x < except.x + except.width && y >= except.y && y < except.y + except.height) continue;
    if (Math.abs(before.dots[at]! - after.dots[at]!) + Math.abs(before.dots[at + 1]! - after.dots[at + 1]!) + Math.abs(before.dots[at + 2]! - after.dots[at + 2]!) > 60) count++;
  }
  return count;
}
/** A few dots at the edge of a letter can come out otherwise. */
export const FEW = 12;

/**
 * For an engine that turns a file down: it says so, and no file is made that could be wrong. That is no answer to a file
 * with nothing wrong in it, and what the code itself stumbles over is none to any file.
 */
export const turnedDown = (wrong: Change[]) => (error: unknown): null => {
  if (wrong.length === 0 || !(error instanceof Error) || [TypeError, RangeError, ReferenceError].some((kind) => error instanceof kind)) throw error;
  return null;
};

/** pdf.js reads several pages ahead, and nobody waits for an error in one that is not needed in the end. Here it would count as one of the tests. */
export function letErrorsGo(): void {
  const listeners = process.listeners('unhandledRejection');
  beforeAll(() => void process.removeAllListeners('unhandledRejection').on('unhandledRejection', () => {}));
  afterAll(async () => {
    await new Promise((resolve) => setTimeout(resolve));
    process.removeAllListeners('unhandledRejection');
    for (const listener of listeners) process.on('unhandledRejection', listener);
  });
}
