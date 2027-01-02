import { PDFDict, PDFDocument, PDFName, PDFNumber, type PDFObject } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { readPdf, unpackPdf, type PdfBookmark } from '../../../packages/e2e/src/readPdf.ts';
import { jpeg } from '../../../packages/e2e/src/samples/pictures.ts';
import { rawPages, rawPdf, type RawOptions, type Stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { assemble, type Picture, type SourceData } from '../src/engine/assemble.ts';
import type { Page, Turn } from '../src/engine/pages.ts';

const n = PDFName.of;
const JPEG = jpeg('photo.jpg', 20, 10).bytes;

/** A bookmark of a sample: its text, what else its dictionary says, and what is under it. */
type Sketch = [text: string, says?: string, under?: Sketch[]];

/** The object that a page is in, as `rawPages()` numbers them. */
const pageOf = (number: number) => `${2 + 2 * number} 0 R`;
const to = (page: number, view = '/XYZ 0 842 null') => `/Dest [${pageOf(page)} ${view}]`;

/** The root of the bookmarks. They are the objects after it, each before those that are under it. */
const ROOT = 100;
function treeOf(sketches: Sketch[]): Record<number, string> {
  const objects: Record<number, string> = {};
  let free = ROOT;
  const put = (says: string, under: Sketch[]): number => {
    const own = free++;
    const kids = under.map(([text, says = '', below = []]) => put(`/Title (${text}) ${says}`, below));
    kids.forEach((kid, index) => {
      const beside = [['Prev', kids[index - 1]], ['Next', kids[index + 1]]].map(([way, other]) => (other ? `/${way} ${other} 0 R` : '')).join(' ');
      objects[kid] = `<< ${objects[kid]} /Parent ${own} 0 R ${beside} >>`;
    });
    objects[own] = `${says} ${kids.length > 0 ? `/First ${kids[0]} 0 R /Last ${kids.at(-1)} 0 R` : ''}`;
    return own;
  };
  put('/Type /Outlines', sketches);
  return { ...objects, [ROOT]: `<< ${objects[ROOT]} >>` };
}

interface More extends RawOptions {
  /** What else is in the catalog, and in every page. */
  catalog?: string;
  page?: string;
  /** Objects that are added, or put in the place of others. */
  objects?: Record<number, string | Stream>;
}
const manual = (texts: string[], sketches: Sketch[], { catalog = '', page, objects, ...options }: More = {}): Uint8Array => rawPdf('manual.pdf', {
  ...rawPages(texts, page), 1: `<< /Type /Catalog /Pages 2 0 R /Outlines ${ROOT} 0 R ${catalog} >>`, ...treeOf(sketches), ...objects,
}, options).bytes;

const pdf = (bytes: Uint8Array, password: string | null = null): SourceData => ({ kind: 'pdf', bytes, password });
const chosen = (number: number, turn: Turn = 0, source = 'a'): Page => ({ id: `${source}${number}`, source, index: number - 1, turn });
/** A new file with these pages of another one, each given by its number, or turned too. */
const keep = (file: Uint8Array | SourceData, pages: (number | [number: number, turn: Turn])[], pictures?: Map<string, Picture>): Promise<Uint8Array> =>
  assemble(new Map([['a', 'kind' in file ? file : pdf(file)]]), pages.map((page) => chosen(...([page].flat() as [number, Turn?]))), undefined, pictures);

const bookmarksOf = async (bytes: Uint8Array, password?: string) => (await readPdf({ bytes }, { password })).bookmarks;
/** Whether a text is anywhere in a file, also in what nothing leads to: letter by letter, in two bytes each, or as numbers. */
function holds(bytes: Uint8Array, text: string): boolean {
  const whole = unpackPdf({ bytes }).toUpperCase();
  const forms = [Buffer.from(text), Buffer.from(text, 'utf16le').swap16()];
  return forms.some((form) => [form.toString('latin1'), form.toString('hex')].some((spelling) => whole.includes(spelling.toUpperCase())));
}

/**
 * The texts of the bookmarks and how deep each of them lies. Fails if they do not lead to each other in every way that the
 * standard asks for (ISO 32000-2, 12.3.3). There may be so many levels that nothing here may call itself.
 */
async function linesOf(bytes: Uint8Array): Promise<[text: string, depth: number][]> {
  const { catalog, context } = await PDFDocument.load(bytes);
  const root = catalog.get(n('Outlines'));
  if (!root) return [];
  interface Item { ref: PDFObject; dict: PDFDict; above?: Item; under: Item[]; depth: number }
  const top: Item = { ref: root, dict: context.lookup(root, PDFDict), under: [], depth: -1 };
  const met = new Set([root]);
  const lines: Item[] = [];
  const open = [top];
  for (let item = open.pop(); item; item = open.pop()) {
    lines.push(item);
    let before: PDFObject | undefined;
    for (let ref = item.dict.get(n('First')); ref; ref = item.under.at(-1)!.dict.get(n('Next'))) {
      const dict = context.lookup(ref, PDFDict);
      expect([dict.get(n('Parent')), dict.get(n('Prev'))]).toEqual([item.ref, before]);
      expect(met.has(ref)).toBe(false);
      met.add(ref);
      item.under.push({ ref, dict, above: item, under: [], depth: item.depth + 1 });
      before = ref;
    }
    expect(item.dict.get(n('Last'))).toBe(before);
    for (let index = item.under.length - 1; index >= 0; index--) open.push(item.under[index]!);
  }
  // How many are to be seen under each, once it is open. From the last on, so that those under it are known.
  const seen = new Map<Item, number>();
  for (const item of [...lines].reverse()) {
    const count = item.dict.lookup(n('Count'))?.toString();
    const shown = item.under.reduce((sum, kid) => sum + 1 + (Number(kid.dict.lookup(n('Count')) ?? 0) > 0 ? seen.get(kid)! : 0), 0);
    seen.set(item, shown);
    expect(count === undefined ? 0 : Math.abs(Number(count))).toBe(shown);
  }
  expect(Number(top.dict.lookup(n('Count'), PDFNumber))).toBeGreaterThan(0);
  return lines.slice(1).map(({ dict, depth }) => [dict.lookup(n('Title'))!.toString().slice(1, -1), depth]);
}

test('bookmarks come along with their pages: where they lead, how they look, and which are open', async () => {
  const file = manual(['Cover', 'Assembly', 'Care'], [
    ['Cover', to(1)],
    ['Assembly', `${to(2, '/FitH 700')} /C [1 0 0] /F 2 /Count 2`, [
      ['Tools', to(2, '/XYZ 60 500 1.5')],
      ['Steps', `${to(2, '/FitR 60 200 300 400')} /F 3 /Count -1`, [['Last step', to(3, '/Fit')]]],
    ]],
    ['Care', `${to(3)} /F 1 /C [0 0 0]`],
  ]);
  const bookmarks = (cover: number, assembly: number, care: number): PdfBookmark[] => [
    { text: 'Cover', page: cover, view: ['XYZ', 0, 842, null] },
    { text: 'Assembly', page: assembly, view: ['FitH', 700], color: '#ff0000', bold: true, isOpen: true, under: [
      { text: 'Tools', page: assembly, view: ['XYZ', 60, 500, 1.5] },
      { text: 'Steps', page: assembly, view: ['FitR', 60, 200, 300, 400], bold: true, italic: true, under: [{ text: 'Last step', page: care, view: ['Fit'] }] },
    ] },
    { text: 'Care', page: care, view: ['XYZ', 0, 842, null], italic: true },
  ];
  expect(await bookmarksOf(file)).toEqual(bookmarks(1, 2, 3));
  // They stay in the order of the file that they come from, wherever its pages are now.
  const saved = await keep(file, [3, 1, 2]);
  expect(await bookmarksOf(saved)).toEqual(bookmarks(2, 3, 1));
  expect(await linesOf(saved)).toEqual([['Cover', 0], ['Assembly', 0], ['Tools', 1], ['Steps', 1], ['Last step', 2], ['Care', 0]]);
});

describe('of a deleted page', () => {
  test('no bookmark stays, and what is under it moves up into its place', async () => {
    const file = manual(['Cover', 'Plans', 'Care'], [
      ['Cover', to(1)],
      ['SECRETCHAPTER', `${to(2)} /Count 3`, [
        ['Kept section', to(3)],
        ['SECRETSECTION', to(2), [['Kept detail', to(1)], ['SECRETDETAIL', to(2)]]],
        ['Kept end', to(3)],
      ]],
      // What leads nowhere by itself is there for what is under it.
      ['Part one', '/Count 2', [['SECRETPART', to(2)], ['Kept part', to(3)]]],
      ['SECRETHEADING', '', [['SECRETPART', to(2)], ['SECRETHEADING', '']]],
      ['SECRETALONE'],
      ['Care', to(3)],
    ]);
    expect(holds(file, 'SECRETDETAIL')).toBe(true);
    const saved = await keep(file, [1, 3]);
    const view = ['XYZ', 0, 842, null];
    expect(await bookmarksOf(saved)).toEqual([
      { text: 'Cover', page: 1, view },
      { text: 'Kept section', page: 2, view }, { text: 'Kept detail', page: 1, view }, { text: 'Kept end', page: 2, view },
      { text: 'Part one', isOpen: true, under: [{ text: 'Kept part', page: 2, view }] },
      { text: 'Care', page: 2, view },
    ]);
    expect(await linesOf(saved)).toHaveLength(7);
    expect(holds(saved, 'SECRET')).toBe(false);
  });

  test('no list of bookmarks stays either, if none of them is left', async () => {
    const saved = await keep(manual(['Cover', 'Plans'], [['SECRETHEADING', '', [['SECRETCHAPTER', to(2)]]]]), [1]);
    expect((await PDFDocument.load(saved)).catalog.has(n('Outlines'))).toBe(false);
    expect(holds(saved, 'SECRET')).toBe(false);
  });
});

test.each([
  ['an address', '/A << /S /URI /URI (https://SECRET.example) >>'],
  ['a script, which may lead to any page', '/A << /S /JavaScript /JS (this.pageNum = 1; // SECRET) >>'],
  ['another file', '/A << /S /GoToR /F (SECRET.pdf) /D [0 /Fit] >>'],
  ['a program', '/A << /S /Launch /F (SECRET.exe) >>'],
  ['an attached file', '/A << /S /GoToE /T << /R /C /N (SECRET.pdf) >> /D [0 /Fit] >>'],
  ['a layer', '/A << /S /SetOCGState /State [/Toggle 120 0 R] >>'],
  ['the next page', '/A << /S /Named /N /NextPage >>'],
  ['something that does not say what it is', '/A << /D [4 0 R /Fit] >>'],
  ['something of a later standard', '/A << /S /SECRET /D [4 0 R /Fit] >>'],
  ['what happens when the mouse is let go on it', '/AA << /U << /S /URI /URI (https://SECRET.example) >> >>'],
])('a bookmark for %s does not come along, but what is under it does', async (_, says) => {
  const objects = { 120: '<< /Type /OCG /Name (SECRETLAYER) >>' };
  const saved = await keep(manual(['Cover', 'Care'], [['SECRETTITLE', says, [['Kept', to(2)]]], ['SECRETTITLE', says]], { objects }), [1, 2]);
  expect(await bookmarksOf(saved)).toEqual([{ text: 'Kept', page: 2, view: ['XYZ', 0, 842, null] }]);
  expect(await linesOf(saved)).toEqual([['Kept', 0]]);
  expect(holds(saved, 'SECRET')).toBe(false);
});

describe('it is found where a bookmark leads', () => {
  /** What a bookmark for the page with this number says, and what the document has for it besides. */
  type Way = (page: number) => { says: string; object?: string; name?: string; key?: string };
  const place = (page: number) => `[${pageOf(page)} /XYZ 60 700 0]`;
  const own = (page: number) => 40 + page;
  const wide = (text: string) => `<FEFF${Buffer.from(text, 'utf16le').swap16().toString('hex')}>`;
  const ways: Record<string, Way> = {
    'by a place': (page) => ({ says: `/Dest ${place(page)}` }),
    'by a place in an object of its own': (page) => ({ says: `/Dest ${own(page)} 0 R`, object: place(page) }),
    'by an action': (page) => ({ says: `/A << /S /GoTo /D ${place(page)} >>` }),
    'by an action in an object of its own': (page) => ({ says: `/A ${own(page)} 0 R`, object: `<< /S /GoTo /D ${place(page)} >>` }),
    'by an action where a place should be': (page) => ({ says: `/Dest << /S /GoTo /D ${place(page)} >>` }),
    'by an action and by a place, of which the action counts': (page) => ({ says: `/Dest ${place(5 - page)} /A << /S /GoTo /D ${place(page)} >>` }),
    'by the number of a page': (page) => ({ says: `/Dest [${page - 1} /XYZ 60 700 0]` }),
    'by a name': (page) => ({ says: `/Dest /Place${page}`, name: `/Place${page} ${place(page)}` }),
    'by a name for more than a place': (page) => ({ says: `/Dest /Place${page}`, name: `/Place${page} << /D ${place(page)} >>` }),
    'by a name in the tree of names': (page) => ({ says: `/Dest (Place${page})`, key: `(Place${page}) ${place(page)}` }),
    'by a name in an action': (page) => ({ says: `/A << /S /GoTo /D (Place${page}) >>`, key: `(Place${page}) << /D ${place(page)} >>` }),
    'by a name that is written in another way there': (page) => ({ says: `/Dest ${wide(`Pl\u00e4ce${page}`)}`, key: `(Pl\\344ce${page}) ${place(page)}` }),
    'by a name in another alphabet': (page) => ({ says: `/Dest ${wide(`Глава ${page}`)}`, key: `${wide(`Глава ${page}`)} ${place(page)}` }),
    'by a name in both lists, of which the tree counts': (page) => ({ says: `/Dest (Place${page})`, name: `/Place${page} ${place(5 - page)}`, key: `(Place${page}) ${place(page)}` }),
  };
  test.each(Object.entries(ways))('%s', async (_, way) => {
    const pages = [2, 3].map((page) => ({ page, ...way(page) }));
    const file = manual(['Cover', 'Kept', 'Deleted'], pages.map(({ page, says }) => [page === 2 ? 'Kept' : 'SECRETCHAPTER', says]), {
      catalog: `/Dests << ${pages.map(({ name = '' }) => name).join(' ')} >> /Names << /Dests << /Kids [50 0 R] >> >>`,
      objects: { 50: `<< /Names [${pages.map(({ key = '' }) => key).join(' ')}] /Limits [(A) (z)] >>`, ...Object.fromEntries(pages.flatMap(({ page, object }) => (object ? [[own(page), object]] : []))) },
    });
    // That each of the two leads where it should is for pdf.js to say.
    const view = ['XYZ', 60, 700, 0];
    expect(await bookmarksOf(file)).toEqual([{ text: 'Kept', page: 2, view }, { text: 'SECRETCHAPTER', page: 3, view }]);
    const saved = await keep(file, [2, 1]);
    expect(await bookmarksOf(saved)).toEqual([{ text: 'Kept', page: 1, view }]);
    expect(holds(saved, 'SECRET')).toBe(false);
  });

  /** Parts of the structure for screen readers: a document with a heading on each of the pages 2 and 3, and nothing on the first. */
  const structure = {
    60: '<< /Type /StructTreeRoot /K 61 0 R >>',
    61: '<< /Type /StructElem /S /Document /P 60 0 R /K [62 0 R 63 0 R 64 0 R] >>',
    62: '<< /Type /StructElem /S /Sect /P 61 0 R /K [65 0 R 66 0 R] >>',
    63: '<< /Type /StructElem /S /Sect /P 61 0 R /K 67 0 R >>',
    // It is a part of itself.
    64: '<< /Type /StructElem /S /Sect /P 64 0 R /K [64 0 R] >>',
    65: `<< /Type /StructElem /S /H1 /P 62 0 R /Pg ${pageOf(2)} /K 0 /A << /O /Layout /BBox [60 650 500 700] >> >>`,
    66: '<< /Type /StructElem /S /Lbl /P 65 0 R /K 1 >>',
    67: `<< /Type /StructElem /S /H1 /P 63 0 R /K [<< /Type /MCR /Pg ${pageOf(3)} /MCID 0 >>] >>`,
  };
  test.each([
    ['is on a page', 65, 67], ['has parts, and the first of them is on a page', 62, 63], ['is a part of something on a page', 66, 63],
  ])('by a part of the structure that %s', async (_, kept, deleted) => {
    const file = manual(['Cover', 'Kept', 'Deleted'], [['Kept', `/SE ${kept} 0 R`], ['SECRETCHAPTER', `/SE ${deleted} 0 R`]], { catalog: '/StructTreeRoot 60 0 R', objects: structure });
    // It is known where the first of them lies on its page.
    const view = kept === 65 ? ['XYZ', 60, 700, null] : ['XYZ', null, null, null];
    expect(await bookmarksOf(file)).toEqual([{ text: 'Kept', page: 2, view }, { text: 'SECRETCHAPTER', page: 3, view: ['XYZ', null, null, null] }]);
    const saved = await keep(file, [1, 2]);
    expect(await bookmarksOf(saved)).toEqual([{ text: 'Kept', page: 2, view }]);
    expect(holds(saved, 'SECRET')).toBe(false);
  });

  test('but not if the page cannot be told, or is none', async () => {
    const lost = ['[99 0 R /Fit]', '[null /Fit]', '[5 0 R /Fit]', '[99 /Fit]', '[-1 /Fit]', '[0.5 /Fit]', '[(1) /Fit]', '[]', '(nowhere)', '/nowhere', '(loop)', '7', '99 0 R'];
    const says = [...lost.flatMap((place) => [`/Dest ${place}`, `/A << /S /GoTo /D ${place} >>`]), '/SE 64 0 R', '/SE 99 0 R', '/SE 5 0 R', '/SE 7'];
    // However long one of them leads in a circle, the last one is found.
    const file = manual(['Cover', 'Care'], [...says.map((own): Sketch => ['SECRETTITLE', own, [['Kept', to(2)]]]), ['Kept', '/SE 62 0 R']], {
      catalog: '/Dests << /loop /loop >> /Names << /Dests << /Names [(loop) (loop)] >> >>', objects: structure,
    });
    const saved = await keep(file, [1, 2]);
    expect(await linesOf(saved)).toEqual([...says, 'the last one'].map(() => ['Kept', 0]));
    expect(holds(saved, 'SECRET')).toBe(false);
  });

  test.each<[string, ...unknown[]]>([
    ['/XYZ 60 700 2'], ['/XYZ null null null'], ['/XYZ null 700 0'], ['/XYZ 60 700', 'XYZ', 60, 700, null], ['/Fit'], ['/FitB'], ['/FitH 700'], ['/FitH null'], ['/FitH', 'FitH', null],
    ['/FitBH 700'], ['/FitV 60'], ['/FitBV 60'], ['/FitR 60 500 300 700'],
    // Something is wrong with these. The page is known all the same.
    ['', 'XYZ', null, null, null], ['/Foo 1 2', 'XYZ', null, null, null], ['/FitR 60 500', 'XYZ', null, null, null], ['/XYZ (60) 700 /Large', 'XYZ', null, 700, null],
    ['/Fit 60 700', 'Fit'], ['60 700', 'XYZ', null, null, null],
  ])('and what of the page is shown there, for %j', async (written, ...expected) => {
    const file = manual(['Cover', 'Care'], [['Care', to(2, written)]]);
    const [bookmark] = await bookmarksOf(await keep(file, [2, 1]));
    expect(bookmark).toEqual({ text: 'Care', page: 1, view: expected.length > 0 ? expected : (await bookmarksOf(file))[0]!.view });
  });
});

test.each<[string, string, string]>([
  ['in the letters of the standard', '(\\334bersicht \\(neu\\))', 'Übersicht (neu)'],
  ['with two bytes for each letter', '<FEFF0413043B043004320430>', 'Глава'],
  ['in the new way', '<EFBBBFC39C62657273696368740AE58F96>', 'Übersicht\n取'],
])('a text comes along %s, also out of a locked document', async (_, written, text) => {
  const sketch: Sketch[] = [['?', to(1)]];
  const objects = { 101: `<< /Title ${written} /Parent ${ROOT} 0 R ${to(1)} >>` };
  const expected = [{ text, page: 1, view: ['XYZ', 0, 842, null] }];
  expect(await bookmarksOf(await keep(manual(['Page'], sketch, { objects }), [1]))).toEqual(expected);
  for (const revision of [2, 3, 4, 5] as const) {
    const locked = manual(['Page'], sketch, { objects, lock: { revision, user: 'secret' } });
    expect(await bookmarksOf(await keep(pdf(locked, 'secret'), [1]))).toEqual(expected);
  }
});

test('the bookmarks of several files stand one after the other, in the order in which the files begin in the new one', async () => {
  const first = manual(['A1', 'A2'], [['One', to(1), [['Two', to(2)]]], ['More', to(2)]]);
  const second = manual(['B1', 'B2'], [['Annex', to(1)], ['SECRET', to(2)]]);
  const photo: SourceData = { kind: 'image', width: 20, height: 10, parts: [{ bytes: JPEG, x: 0, y: 0, width: 20, height: 10 }] };
  const without = manual(['C1'], [], { objects: { 1: '<< /Type /Catalog /Pages 2 0 R >>' } });
  const files = new Map([['a', pdf(first)], ['b', pdf(second)], ['photo', photo], ['c', pdf(without)], ['again', pdf(second)]]);
  const saved = await assemble(files, [chosen(1, 0, 'photo'), chosen(1, 0, 'b'), chosen(1, 0, 'c'), chosen(2), chosen(1), chosen(1, 0, 'again')]);
  const view = ['XYZ', 0, 842, null];
  expect(await bookmarksOf(saved)).toEqual([
    { text: 'Annex', page: 2, view },
    { text: 'One', page: 5, view, under: [{ text: 'Two', page: 4, view }] }, { text: 'More', page: 4, view },
    { text: 'Annex', page: 6, view },
  ]);
  expect(await linesOf(saved)).toHaveLength(5);
  expect(holds(saved, 'SECRET')).toBe(false);
});

describe('to a page that is there twice', () => {
  // The file lists its first page in two places.
  const file = manual(['Form', 'Care'], [['Form', to(1)], ['Second copy', '/Dest [1 /Fit]'], ['Care', to(2)]], { objects: { 2: '<< /Type /Pages /Kids [4 0 R 4 0 R 6 0 R] /Count 3 >>' } });
  const pagesIn = async (bytes: Uint8Array) => (await bookmarksOf(bytes)).map(({ text, page }) => [text, page]);

  test('a bookmark leads to the first place of it, unless it names the other one', async () => {
    expect(await pagesIn(await keep(file, [1, 2, 3]))).toEqual([['Form', 1], ['Second copy', 2], ['Care', 3]]);
    expect(await pagesIn(await keep(file, [3, 2, 1]))).toEqual([['Form', 3], ['Second copy', 2], ['Care', 1]]);
  });

  test('and to the place that is left, if the other one was deleted', async () => {
    expect(await pagesIn(await keep(file, [3, 2]))).toEqual([['Form', 2], ['Second copy', 2], ['Care', 1]]);
    expect(await pagesIn(await keep(file, [1, 3]))).toEqual([['Form', 1], ['Second copy', 1], ['Care', 2]]);
    expect(await pagesIn(await keep(file, [3]))).toEqual([['Care', 1]]);
  });
});

describe('what is seen from a bookmark on is still ahead', () => {
  /** Where on the page, as it is shown, the window of a reader begins with the first bookmark. If the place does not say it, that is the corner. */
  async function beginsAt(bytes: Uint8Array): Promise<{ from: number[]; width: number; height: number; zoom: unknown }> {
    const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
    const [bookmark] = await doc.getOutline();
    const [target, { name }, x, y, zoom] = bookmark!.dest as [object: never, kind: { name: string }, x: number | null, y: number | null, zoom: number | null];
    expect(name).toBe('XYZ');
    const page = await doc.getPage((await doc.getPageIndex(target)) + 1);
    const view = page.getViewport({ scale: 1 });
    const [left, bottom, right, top] = page.view as [number, number, number, number];
    const corner = [[left, top], [left, bottom], [right, bottom], [right, top]][page.rotate / 90] as [number, number];
    return { from: view.convertToViewportPoint(x ?? corner[0], y ?? corner[1]).map(Math.round), width: view.width, height: view.height, zoom };
  }
  const box = '/CropBox [20 30 420 730]';
  const places = { 'in the middle of the page': '/XYZ 120 500 2', 'at its beginning': '/XYZ null null null' };
  const [rotations, turns] = [[0, 90, 180, 270], [90, 180, 270] as Turn[]];
  /** Once the page is turned: the nearest place to the end of it, from which all is to the right and below that was so from the old one. */
  const ahead = ([across, down]: number[], turn: Turn) => ({ 0: [across, down], 90: [0, across], 180: [0, 0], 270: [down, 0] })[turn];

  describe.each(Object.entries(places))('%s', (_, view) => {
    test.each(rotations.flatMap((rotation) => turns.map((turn) => [rotation, turn] as const)))('on a page that was shown turned by %i, and is turned by %i more', async (rotation, turn) => {
      const file = manual(['Scan', 'Care'], [['Scan', to(1, view)]], { page: `${box} /Rotate ${rotation}` });
      const before = await beginsAt(file);
      const after = await beginsAt(await keep(file, [2, [1, turn]]));
      expect([after.from, after.zoom]).toEqual([ahead(before.from, turn), before.zoom]);
    });

    test.each(rotations.flatMap((rotation) => [0, ...turns].map((turn) => [rotation, turn as Turn] as const)))('on a page that was shown turned by %i, is a picture now, and turned by %i', async (rotation, turn) => {
      const file = manual(['Scan', 'Care'], [['Scan', to(1, view)]], { page: `${box} /Rotate ${rotation} /UserUnit 2` });
      const { width, height, ...before } = await beginsAt(file);
      const after = await beginsAt(await keep(file, [2, [1, turn]], new Map([['a1', { bytes: JPEG, width, height }]])));
      expect([after.from, after.zoom]).toEqual([ahead(before.from, turn), before.zoom]);
    });
  });

  test('also where the whole page is to be seen, a part of it, or all of its width', async () => {
    const views = ['/Fit', '/FitB', '/FitR 60 500 300 700', '/FitH 500', '/FitBH 500', '/FitV 120', '/FitBV 120'];
    const file = manual(['Scan'], views.map((view) => [view.slice(1), to(1, view)]), { page: `${box} /Rotate 90` });
    const seen = async (turn: Turn, pictures?: Map<string, Picture>) => (await bookmarksOf(await keep(file, [[1, turn]], pictures))).map(({ view }) => view);
    expect(await seen(0)).toEqual([['Fit'], ['FitB'], ['FitR', 60, 500, 300, 700], ['FitH', 500], ['FitBH', 500], ['FitV', 120], ['FitBV', 120]]);
    // Upright now, the page goes on to the right and down from its upper left corner, or from beside or below that.
    const [corner, below] = [['XYZ', 20, 730, null], ['XYZ', 120, 730, null]];
    expect(await seen(270)).toEqual([['Fit'], ['FitB'], ['FitR', 60, 500, 300, 700], corner, corner, below, below]);
    // The picture is as wide as the page was high. What was seen of the page is seen of it.
    const picture = new Map([['a1', { bytes: JPEG, width: 700, height: 400 }]]);
    expect(await seen(0, picture)).toEqual([
      ['Fit'], ['FitB'], ['FitR', 470, 120, 670, 360], ['XYZ', 470, 400, null], ['XYZ', 470, 400, null], ['XYZ', 0, 300, null], ['XYZ', 0, 300, null],
    ]);
  });

  test('and a place above the page is its beginning', async () => {
    const file = manual(['Scan'], [['Scan', to(1, '/XYZ -99 9999 0')]]);
    const picture = { bytes: JPEG, width: 595, height: 842 };
    expect((await beginsAt(await keep(file, [1], new Map([['a1', picture]])))).from).toEqual([0, 0]);
  });
});

describe('a damaged tree gives what can be read of it', () => {
  /** Three chapters, the first of them with two sections. In objects: 101 is under the root 100, 102 and 103 are under 101, and then come 104 and 105. */
  const chapters: Sketch[] = [['One', `${to(1)} /Count 2`, [['One A', to(1)], ['One B', to(2)]]], ['Two', to(2)], ['Three', to(1)]];
  const whole: [string, number][] = [['One', 0], ['One A', 1], ['One B', 1], ['Two', 0], ['Three', 0]];
  const says = (own: string) => `<< ${own} >>`;
  const damages: [what: string, objects: Record<number, string>, expected?: [string, number][]][] = [
    ['the last one leads to the first one again', { 105: says(`/Title (Three) ${to(1)} /Next 101 0 R`) }],
    ['one leads to itself', { 105: says(`/Title (Three) ${to(1)} /Next 105 0 R /First 105 0 R`) }],
    ['one has above it what is under it', { 103: says(`/Title (One B) ${to(2)} /First 100 0 R /Next 101 0 R`) }],
    ['the last section goes on with the next chapter', { 103: says(`/Title (One B) ${to(2)} /Next 104 0 R`) }],
    ['the numbers are wrong', { 100: says('/First 101 0 R /Count -9'), 101: says(`/Title (One) ${to(1)} /First 102 0 R /Next 104 0 R /Count 99`) }],
    ['there are no numbers', { 101: says(`/Title (One) ${to(1)} /First 102 0 R /Next 104 0 R /Count (2)`) }],
    ['none says what comes before it, and what comes last', { 100: says('/First 101 0 R'), 101: says(`/Title (One) ${to(1)} /First 102 0 R /Next 104 0 R`), 104: says(`/Title (Two) ${to(2)} /Next 105 0 R`) }],
    ['it does not say that it is one', { 100: says('/First 101 0 R /Type /Page') }],
    ['the rest is lost', { 104: says(`/Title (Two) ${to(2)} /Next 199 0 R`) }, whole.slice(0, 4)],
    ['something else is where one should be', { 104: '[(Two)]' }, whole.slice(0, 3)],
    ['nothing is where one should be', { 102: 'null' }, [whole[0]!, ...whole.slice(3)]],
    ['one has no text', { 105: says(to(1)) }, [...whole.slice(0, 4), ['', 0]]],
    ['the text of one is none', { 105: says(`/Title 7 ${to(1)}`) }, [...whole.slice(0, 4), ['', 0]]],
    ['one has a look that there is not', { 105: says(`/Title (Three) ${to(1)} /C [1 (0) 0] /F /Bold`) }],
    ['one has too few colours', { 105: says(`/Title (Three) ${to(1)} /C [1 0] /F 0.5`) }],
    ['the tree is lost', { 100: 'null' }, []],
    ['the tree is something else', { 100: '(One)' }, []],
    ['it leads nowhere', { 100: says('/Type /Outlines /Last 101 0 R') }, []],
    ['it leads to something else', { 100: says('/First 7 /Last 101 0 R') }, []],
  ];
  test.each(damages)('%s', async (_, objects, expected = whole) => {
    const saved = await keep(manual(['Cover', 'Care'], chapters, { objects }), [1, 2]);
    expect(await linesOf(saved)).toEqual(expected);
    // Of a wrong look nothing is left.
    for (const { color, bold } of await bookmarksOf(saved)) expect([color, bold]).toEqual([undefined, undefined]);
  });

  const MANY = 10_000;
  /** This many bookmarks, of which every second one leads to a deleted page. */
  const many = (linked: (number: number) => string) => manual(['Kept', 'Deleted'], [], {
    objects: Object.fromEntries([[ROOT, says('/First 101 0 R')], ...Array.from({ length: MANY }, (_, index) => [ROOT + 1 + index, says(`/Title (${index % 2 === 0 ? 'KEPT' : 'SECRET'}${index}) ${to(1 + (index % 2))} ${index + 1 < MANY ? linked(ROOT + 2 + index) : ''}`)])]),
  });
  test.each([
    ['side by side', (next: number) => `/Next ${next} 0 R`, 0],
    ['each under the one before', (next: number) => `/First ${next} 0 R /Count 1`, 1],
  ])('and of ten thousand, %s, the right half', async (_, linked, deeper) => {
    const saved = await keep(many(linked), [1]);
    expect(await linesOf(saved)).toEqual(Array.from({ length: MANY / 2 }, (_, index) => [`KEPT${2 * index}`, deeper * index]));
    expect(holds(saved, 'SECRET')).toBe(false);
  });
});

test('of a tree made at random, whole or damaged, those come along that pdf.js finds there and that lead to a page that stays', async () => {
  const PAGES = 6;
  let seed = 1;
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const upTo = (most: number) => Math.floor(next() * (most + 1));
  const one = <T>(of: T[]): T => of[upTo(of.length - 1)]!;
  let kept = 0;
  let dropped = 0;
  for (let round = 0; round < 60; round++) {
    const count = 1 + upTo(20);
    const isDamaged = round % 2 === 1;
    const refTo = (number: number) => `${ROOT + number} 0 R`;
    const objects: Record<number, string> = {};
    for (let number = 1; number <= count; number++) {
      const page = 1 + upTo(PAGES - 1);
      const leads = one([to(page), to(page), `/Dest [${page - 1} /Fit]`, `/Dest (P${page})`, `/A << /S /GoTo /D /P${page} >>`, '']);
      // In a sound tree each hangs on one that comes before it, and only there. In a damaged one it leads anywhere, or to nothing.
      const ways = isDamaged ? ['First', 'Next'].filter(() => next() < 0.6).map((way) => `/${way} ${refTo(upTo(count + 2))}`) : [];
      objects[ROOT + number] = `/Title (${leads ? 'WORD' : 'HEAD'}${number}D) ${leads} /F ${upTo(3)} /Count ${upTo(2) - 1} ${ways.join(' ')}`;
    }
    const free = new Map([[0, ['First']]]);
    for (let number = 1; number <= count; number++) {
      const above = one([...free.keys()]);
      const way = one(free.get(above)!);
      free.set(above, free.get(above)!.filter((other) => other !== way));
      if (free.get(above)!.length === 0) free.delete(above);
      free.set(number, ['First', 'Next']);
      if (!isDamaged || above === 0) objects[ROOT + above] = `${objects[ROOT + above] ?? ''} /${way} ${refTo(number)}`;
    }
    const texts = Array.from({ length: PAGES }, (_, index) => `Page ${index + 1}`);
    const places = texts.map((_, index) => [`/P${index + 1}`, `[${pageOf(index + 1)} /XYZ 0 ${index} null]`] as const);
    const file = manual(texts, [], {
      catalog: `/Dests << ${places.slice(0, 3).flat().join(' ')} >> /Names << /Dests << /Names [${places.slice(3).map(([name, place]) => `(${name.slice(1)}) ${place}`).join(' ')}] >> >>`,
      objects: Object.fromEntries(Object.entries(objects).map(([number, own]) => [number, `<< ${own} >>`])),
    });

    const some = texts.map((_, index) => index + 1).filter(() => next() < 0.5).sort(() => next() - 0.5);
    const pages = some.length > 0 ? some : [1];
    const [there, gone]: [string[], string[]] = [[], []];
    const expected = (items: PdfBookmark[]): PdfBookmark[] => items.flatMap(({ page, under = [], isOpen, ...own }) => {
      const left = expected(under);
      const place = pages.indexOf(page!) + 1;
      const stays = place > 0 || (own.text.startsWith('HEAD') && left.length > 0);
      (stays ? there : gone).push(own.text);
      return stays ? [{ ...own, ...(place > 0 && { page: place }), ...(left.length > 0 && { under: left, ...(isOpen && { isOpen }) }) }] : left;
    });
    const saved = await keep(file, pages);
    expect(await bookmarksOf(saved), `round ${round}`).toEqual(expected(await bookmarksOf(file)));
    expect((await linesOf(saved)).map(([text]) => text).sort(), `round ${round}`).toEqual([...there].sort());
    // A damaged tree may lead back to its root, which has no text.
    for (const text of gone.filter(Boolean)) expect(holds(saved, text), `round ${round}`).toBe(false);
    kept += there.length;
    dropped += gone.length;
  }
  // Enough of both, or it would say little.
  expect([kept > 100, dropped > 100]).toEqual([true, true]);
});

test('nothing comes along but the bookmarks', async () => {
  // It is black anyway, and there is no such style.
  const more = '/Metadata 120 0 R /SECRETKEY (SECRET) /PieceInfo << /Program (SECRET) >> /C [0 0 0] /F 4';
  const file = manual(['Cover', 'Care'], [['Kept', `/Dest (SECRETPLACE) ${more} /SE 121 0 R`, [['Kept too', `/A << /S /GoTo /D [${pageOf(2)} /Fit] /Next 122 0 R ${more} >>`]]]], {
    catalog: `/Names << /Dests << /Names [(SECRETPLACE) << /D [${pageOf(1)} /Fit] ${more} >> (SECRETOTHER) [${pageOf(2)} /Fit]] >> >> /PageMode /UseOutlines`,
    objects: { 120: '(SECRET)', 121: '<< /Type /StructElem /ActualText (SECRET) >>', 122: '<< /S /JavaScript /JS (SECRET) >>' },
  });
  expect(holds(file, 'SECRETOTHER')).toBe(true);
  const saved = await keep(file, [1, 2]);
  expect(await bookmarksOf(saved)).toEqual([{ text: 'Kept', page: 1, view: ['Fit'], under: [{ text: 'Kept too', page: 2, view: ['Fit'] }] }]);
  expect(holds(saved, 'SECRET')).toBe(false);
  const { catalog } = await PDFDocument.load(saved);
  const list = catalog.lookup(n('Outlines'), PDFDict);
  const first = list.lookup(n('First'), PDFDict);
  expect([catalog, list, first, first.lookup(n('First'), PDFDict)].map((dict) => dict.keys().map((key) => key.decodeText()).sort())).toEqual([
    ['Outlines', 'Pages', 'Type'], ['Count', 'First', 'Last', 'Type'], ['Count', 'Dest', 'First', 'Last', 'Parent', 'Title'], ['Dest', 'Parent', 'Title'],
  ]);
});
