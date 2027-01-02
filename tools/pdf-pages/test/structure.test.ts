import { PDFDict, PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { jpeg } from '../../../packages/e2e/src/samples/pictures.ts';
import { rawPages, rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { unpackPdf } from '../../../packages/e2e/src/readPdf.ts';
import { any, promise, several } from '../../../packages/kit/test/promise.ts';
import { textIn } from '../../../packages/pdf/src/copy/names.ts';
import { everyObject, partsOf } from '../../../packages/pdf/src/write.ts';
import { find, FIRST, marked, PAGE, seenIn, tagged, type Part, type Words } from '../../../packages/pdf/test/tagged.ts';
import { assemble, type SourceData } from '../src/engine/assemble.ts';
import { put } from './put.ts';

/** A heading, a picture and a paragraph that goes on to the second page, where a part begins that goes on to the third one. */
const GUIDE: Part[] = [['Document', '/T (Care guide)',
  ['H1', '', [0, 'Care']],
  ['Figure', '/Alt (A brush)', [0, 'brush']],
  ['P', '/ActualText (Clean it daily)', [0, 'Clean it'], [1, 'daily']],
  ['Sect', '/T (Repair)', ['H2', '', [1, 'Repair']], ['P', '/Lang (de) /E (Call us)', [2, 'Ruf an']]],
]];
const guide = tagged(GUIDE, { pages: 3 });
/** The pages of one file with these numbers, from 0 on. */
const from = (file: Uint8Array, ...pages: number[]) => put({ a: file }, pages.map((page) => ['a', page]));
/** What a screen reader finds in a new file with these pages. */
const after = async (file: Uint8Array, ...pages: number[]) => (await find(await from(file, ...pages))).whole;

describe('what screen readers go by', () => {
  test('is there as before if all pages are, also turned', async () => {
    const made = await find(await from(guide, 0, 1, 2));
    expect(made.whole).toBe('Document{T: Care guide}[H1[Care] Figure{Alt: A brush}[brush] P{ActualText: Clean it daily}[Clean it daily] '
      + 'Sect{T: Repair}[H2[Repair] P{E: Call us, Lang: de}[Ruf an]]]');
    expect(made.pages).toEqual((await seenIn(guide)).pages);
    expect(made.isMarked).toBe(true);
    const turned = await assemble(new Map([['a', { kind: 'pdf', bytes: guide, password: null }]]), [0, 1, 2].map((index) => ({ id: `${index}`, source: 'a', index, turn: 90 })));
    expect(await find(turned)).toEqual(made);
  });

  test('comes along with each page, and what goes on to a page that does not has no words for both', async () => {
    expect(await after(guide, 0)).toBe('Document[H1[Care] Figure{Alt: A brush}[brush] P[Clean it]]');
    expect(await after(guide, 1)).toBe('Document[P[daily] Sect[H2[Repair]]]');
    expect(await after(guide, 0, 2)).toBe('Document[H1[Care] Figure{Alt: A brush}[brush] P[Clean it] Sect[P{E: Call us, Lang: de}[Ruf an]]]');
  });

  test('is in the order of the pages, and what is apart there is so here', async () => {
    expect(await after(guide, 2, 0, 1)).toBe('Document{T: Care guide}[Sect[P{E: Call us, Lang: de}[Ruf an]] H1[Care] Figure{Alt: A brush}[brush] '
      + 'P{ActualText: Clean it daily}[Clean it daily] Sect[H2[Repair]]]');
    // The two parts of the paragraph are not next to each other any more.
    expect(await after(guide, 1, 0)).toBe('Document[P[daily] Sect[H2[Repair]] H1[Care] Figure{Alt: A brush}[brush] P[Clean it]]');
  });

  test('is there for each copy of a page', async () => {
    const page = 'Document[H1[Care] Figure{Alt: A brush}[brush] P[Clean it]]';
    expect(await after(guide, 0, 0)).toBe(`${page} ${page}`);
    expect(await after(guide, 0, 1, 2, 0)).toBe(`${await after(guide, 0, 1, 2)} ${page}`);
    // The file may list one page in two places.
    const twice = tagged(GUIDE, { pages: 3, objects: { 2: `<< /Type /Pages /Kids [${PAGE} 0 R ${PAGE + 1} 0 R ${PAGE} 0 R] /Count 3 >>` } });
    expect(await after(twice, 0, 2)).toBe(`${page} ${page}`);
  });

  test('has the order of the file where that is not the one of its pages', async () => {
    // A box at the side of the second page is to be read before the first one.
    const file = tagged([['Document', '', ['P', '', [1, 'Box']], ['P', '', [0, 'One']], ['P', '', [1, 'Two']]]]);
    expect(await after(file, 0, 1)).toBe('Document[P[Box] P[One] P[Two]]');
  });
});

describe('the structure of several files', () => {
  test('is one after the other, and what one means by a name does not count for the next', async () => {
    const file = (word: string, as: string, wide: number) => tagged(
      [['Absatz', '', [0, word]], ['Table', '', ['TR', '', ['TH', '/ID (a)', [0, `Head ${word}`]], ['TD', '/C /wide /A << /O /Table /Headers [(a)] >>', [0, `Cell ${word}`]]]], ['own', '/NS 70 0 R', [0, `Own ${word}`]]],
      {
        pages: 1, root: `/RoleMap << /Absatz /Body /Body /${as} >> /ClassMap << /wide << /O /Table /ColSpan ${wide} >> >> /IDTree << /Names [(a) ${FIRST + 3} 0 R] >> /Namespaces [70 0 R]`,
        objects: { 70: `<< /Type /Namespace /NS (http://example.org/own) /RoleMapNS << /own [/${as} 71 0 R] >> >>`, 71: '<< /Type /Namespace /NS (http://iso.org/pdf/ssn) >>' },
      },
    );
    const made = await put({ a: file('One', 'H1', 2), b: file('Two', 'P', 3) }, [['a', 0], ['b', 0]]);
    const { whole, pages } = await find(made);
    expect(whole).toBe('H1[One] Table[TR[TH[Head One] TD[Cell One]]] H1[Own One] P[Two] Table[TR[TH[Head Two] TD[Cell Two]]] P[Own Two]');
    expect(pages).toEqual([['H1', 'One', 2], ['P', 'Two', 3]].map(([as, word, wide]) =>
      `${as}[${word}] Table[TR[TH{structId: …}[Head ${word}] TD{colSpan: ${wide}, headers: …}[Cell ${word}]]] ${as}[Own ${word}]`));
    // Each cell leads to the head of its own table.
    const ids = (await elementsIn(made)).flatMap((element) => textIn(element.lookup(n('ID'))) ?? []);
    expect(new Set(ids).size).toBe(2);
  });

  test('says in which language each of them is', async () => {
    const [english, german] = [['en-GB', 'Care'], ['de', 'Pflege']].map(([language, word]) => tagged([['P', '', [0, word!]], ['P', '/Lang (fr)', [0, 'Soin']]], { pages: 1, catalog: `/Lang (${language})` }));
    const { whole } = await find(await put({ a: english!, b: german! }, [['a', 0], ['b', 0]]));
    expect(whole).toBe('P{Lang: en-GB}[Care] P{Lang: fr}[Soin] P{Lang: de}[Pflege] P{Lang: fr}[Soin]');
    // If the whole file is in it, that is enough.
    expect(await after(english!, 0)).toBe('P[Care] P{Lang: fr}[Soin]');
  });

  test('is said to be all only if every page is from a file that says so', async () => {
    const bare = rawPdf('bare.pdf', rawPages(['Bare'])).bytes;
    const photo: SourceData = { kind: 'image', width: 20, height: 10, parts: [{ bytes: jpeg('photo.jpg', 20, 10).bytes, x: 0, y: 0, width: 20, height: 10 }] };
    const all: Record<string, SourceData> = { photo, ...Object.fromEntries(Object.entries({ guide, bare, unsure: tagged(GUIDE, { pages: 3, isMarked: false }) }).map(([name, bytes]) => [name, { kind: 'pdf', bytes, password: null }])) };
    const together = async (...names: string[]) => {
      const pages = names.map((source, index) => ({ id: `${index}`, source, index: source === 'guide' ? Math.min(index, 2) : 0, turn: 0 as const }));
      return find(await assemble(new Map(Object.entries(all)), pages));
    };
    const one = 'Document[H1[Care] Figure{Alt: A brush}[brush] P[Clean it]]';
    expect(await together('guide')).toMatchObject({ whole: one, isMarked: true });
    for (const other of ['photo', 'bare']) expect(await together('guide', other)).toMatchObject({ whole: one, isMarked: false });
    expect(await together('unsure')).toMatchObject({ whole: one, isMarked: false });
    expect(await together('bare', 'photo')).toMatchObject({ whole: '', isMarked: false });
    // What goes on from one page to the next does so across a photo.
    expect((await together('guide', 'photo', 'guide')).whole).toBe('Document[H1[Care] Figure{Alt: A brush}[brush] P[Clean it] Sect[P{E: Call us, Lang: de}[Ruf an]]]');
  });
});

describe('a table that goes on to the next page', () => {
  const table = tagged([['Table', '/A << /O /Table /Summary (All prices) >>',
    ['THead', '', ['TR', '', ['TH', '/ID (name) /A [<< /O /Table /Scope /Column >> << /O /Layout /BBox [1 2 3 4] >>]', [0, 'Name']], ['TH', '/ID (price)', [0, 'Price']]]],
    ['TBody', '',
      ['TR', '', ['TD', '/A << /O /Table /RowSpan 4 /Headers [(name)] >>', [0, 'Soap']], ['TD', '', [0, '2']]],
      ['TR', '', ['TD', '']],
      ['TR', '', ['TD', '/A << /O /Table /ColSpan 1 >>', [0, '3']], ['TD', '']],
      ['TR', '', ['TD', '/A << /O /Table /Headers [(price) (name)] >>', [1, '4']]],
      ['TR', '', ['TD', '']],
      ['TR', '', ['TD', '', [1, 'Brush']], ['TD', '', [1, '5']]],
    ],
  ]]);

  test('is there as before with both of them', async () => {
    const made = await find(await from(table, 0, 1));
    expect(made.pages).toEqual((await seenIn(table)).pages);
    expect(made.whole).toBe('Table[THead[TR[TH[Name] TH[Price]]] TBody[TR[TD[Soap] TD[2]] TR[TD] TR[TD[3] TD] TR[TD[4]] TR[TD] TR[TD[Brush] TD[5]]]]');
  });

  test('has the rows of the one that is there, with the empty cells among them, and no cell reaches beyond', async () => {
    const [first] = (await find(await from(table, 0))).pages;
    expect(first).toBe('Table[THead[TR[TH{bbox: [1,2,3,4], scope: Column, structId: …}[Name] TH[Price]]] TBody[TR[TD{headers: …, rowSpan: 3}[Soap] TD[2]] TR[TD] TR[TD[3] TD]]]');
    const [second] = (await find(await from(table, 1))).pages;
    expect(second).toBe('Table[TBody[TR[TD[4]] TR[TD] TR[TD[Brush] TD[5]]]]');
  });

  test('leads from a cell to its headings also if nothing is in these, and wherever they are', async () => {
    const corner = tagged([['Table', '',
      ['TR', '', ['TH', '/ID (corner)'], ['TH', '', [0, 'Price']]],
      ['TR', '', ['TD', '/A << /O /Table /Headers [(corner) (end)] >>', [0, 'Soap']], ['TD', '', [0, '2']]],
      ['TR', '', ['TH', '/ID (end)'], ['TD', '', [0, '3']]],
    ]]);
    const made = await elementsIn(await from(corner, 0, 1));
    const headings = made.filter((element) => element.has(n('ID')));
    expect(headings.map((element) => `${element.lookup(n('S'))} ${element.has(n('K'))}`)).toEqual(['/TH false', '/TH false']);
    const said = made.map((element) => element.lookup(n('A'))).find((one) => one instanceof PDFDict);
    expect(String(said?.lookup(n('Headers')))).toBe(`[ ${headings.map((element) => element.get(n('ID'))).join(' ')} ]`);
  });
});

describe('a link, a note and a field', () => {
  const widget = (rest: string) => `<< /Type /Annot /Subtype /Widget /FT /Tx /T (town) /Rect [0 0 90 20] ${rest} >>`;
  const notes = (target: string) => tagged(
    [['Document', '', ['P', '', [0, 'See'], ['Link', '/Alt (To the prices)', [0, 'prices'], `<< /Type /OBJR /Obj 60 0 R /Pg ${PAGE} 0 R >>`]],
      ['Form', '/Alt (Your town)', '<< /Type /OBJR /Obj 61 0 R >>'], ['Annot', '', `<< /Type /OBJR /Obj 62 0 R /Pg ${PAGE} 0 R >>`]], ['H1', '', [1, 'Prices']]],
    {
      page: ['/Annots [60 0 R 61 0 R 62 0 R]'], numbers: `60 ${FIRST + 2} 0 R 61 ${FIRST + 3} 0 R 62 ${FIRST + 4} 0 R`, catalog: '/AcroForm << /Fields [61 0 R] >>',
      objects: {
        60: `<< /Type /Annot /Subtype /Link /Rect [0 0 9 9] ${target} /StructParent 60 >>`, 61: widget('/StructParent 61'),
        62: '<< /Type /Annot /Subtype /Text /Contents (Dear) /Rect [0 0 9 9] /StructParent 62 >>',
      },
    },
  );
  const inside = notes(`/Dest [${PAGE + 1} 0 R /Fit]`);
  const outside = notes('/A << /S /URI /URI (https://example.org) >>');

  test('are found where they belong', async () => {
    const made = await find(await from(inside, 0, 1));
    expect(made.whole).toBe('Document[P[See Link{Alt: To the prices}[prices <link>]] Form{Alt: Your town}[<widget>] Annot[<text>]] H1[Prices]');
    // The file does not say on which page the field is, and the new one does.
    expect(made.pages).toEqual((await seenIn(inside)).pages.map((page) => page.replace('Your town}', 'Your town}[<annotation>]')));
    expect(await after(outside, 0)).toBe('Document[P[See Link{Alt: To the prices}[prices <link>]] Form{Alt: Your town}[<widget>] Annot[<text>]]');
  });

  test('are so on each copy of their page', async () => {
    const page = await after(outside, 0);
    expect(await after(outside, 0, 1, 0)).toBe(`${page} H1[Prices] ${page}`);
  });

  test('are found too if only they lead to their elements, and these do not name them', async () => {
    // The first one names a link that is gone. The last one says nothing of its own, so it may also be about what is on another page.
    const file = tagged([['Link', '/Alt (To the prices)', [0, 'prices'], '<< /Type /OBJR /Obj 999 0 R >>'], ['P', '/Alt (Note)', [0, 'Note']], ['Annot', '/Alt (Dear)'], ['P', '', [1, 'Prices']]], {
      page: ['/Annots [60 0 R 61 0 R 62 0 R]'], numbers: `60 ${FIRST} 0 R 61 ${FIRST + 1} 0 R 62 ${FIRST + 2} 0 R`,
      objects: {
        60: '<< /Type /Annot /Subtype /Link /Rect [0 0 9 9] /A << /S /URI /URI (https://example.org) >> /StructParent 60 >>',
        ...Object.fromEntries([61, 62].map((number) => [number, `<< /Type /Annot /Subtype /Text /Contents (Dear) /Rect [0 0 9 9] /StructParent ${number} >>`])),
      },
    });
    expect(await after(file, 0, 1)).toBe('Link{Alt: To the prices}[<link> prices] P{Alt: Note}[<text> Note] Annot{Alt: Dear}[<text>] P[Prices]');
    expect(await after(file, 0)).toBe('Link[<link> prices] P{Alt: Note}[<text> Note] Annot[<text>]');
    expect(await after(file, 1)).toBe('P[Prices]');
  });

  test('a link to a page that is left out is plain text, and does not say where it led', async () => {
    expect(await after(inside, 0)).toBe('Document[P[See Span[prices]] Form{Alt: Your town}[<widget>] Annot[<text>]]');
  });
});

describe('a drawing that says itself what is in it', () => {
  const drawing = stream(`${marked(0, 'Inside')} ${marked(1, 'it', 600)}`, '/Type /XObject /Subtype /Form /BBox [0 0 595 842] /StructParents 50 /Resources << /Font << /F1 4 0 R >> >>');
  const part = (page: number, number: number) => `<< /Type /MCR /Pg ${PAGE + page} 0 R /Stm 50 0 R /MCID ${number} >>`;
  const objects = { 50: drawing, 2000: stream('/X Do') };
  const file = tagged([['P', '/ActualText (Both)', part(0, 0), part(0, 1)], ['P', '', [1, 'Other']]], { numbers: `50 [${FIRST} 0 R ${FIRST} 0 R]`, objects });

  test('is found by that', async () => {
    expect(await after(file, 0, 1)).toBe('P{ActualText: Both}[Inside it] P[Other]');
    expect(await after(file, 0)).toBe('P{ActualText: Both}[Inside it]');
  });

  test('and without its page no number of it is left', async () => {
    expect(await after(file, 1)).toBe('P[Other]');
    // Here it is on both pages, and only what it is on the first one is said.
    const logo = { ...drawing, body: stream(marked(1, 'Logo')).body };
    const shared = tagged([['P', '/Alt (Logo)', part(0, 1)], ['P', '', [1, 'Other']]], { numbers: `50 [null ${FIRST} 0 R]`, objects: { 50: logo, 2000: stream('/X Do'), 2001: stream(`/X Do ${marked(0, 'Other', 300)}`) } });
    expect(await after(shared, 0, 1)).toBe('P{Alt: Logo}[Logo] P[Other]');
    expect(await after(shared, 1)).toBe('P[Other]');
  });

  test('so may a picture, as a whole', async () => {
    const picture = stream('\x00', '/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /StructParent 50');
    const shown = tagged([['Figure', '/Alt (A dot)', `<< /Type /OBJR /Pg ${PAGE} 0 R /Obj 50 0 R >>`], ['P', '', [1, 'Other']]], { numbers: `50 ${FIRST} 0 R`, objects: { 50: picture, 2000: stream('q 9 0 0 9 0 0 cm /X Do Q') } });
    expect(await after(shown, 0, 1)).toBe('Figure{Alt: A dot}[<picture>] P[Other]');
    expect(await after(shown, 1)).toBe('P[Other]');
  });
});

describe('an element', () => {
  const on = (page: number, entries: string, more: Parameters<typeof tagged>[1] = {}) => tagged([['P', entries, [page, 'Words']], ['P', '', [1 - page, 'Other']]], more);
  const entriesOf = async (bytes: Uint8Array) => (await elementsIn(bytes)).map((element) => String(element).replace(/\s+/g, ' ').replace(/\d+ 0 R/g, 'R'));

  test('brings what readers show of it, and nothing that a program wrote for itself', async () => {
    const all = on(0, `/A [<< /O /Layout /Placement /Block /Width 50 /SpaceAfter 1.5 /Color [1 0 0] /Own /Word >> 2 << /O /List /ListNumbering /Decimal >> << /O /UserProperties /P [<< /N (Rate) /V (12) >>] >>]
      /C [/wide 3 /none] /R 7 /Metadata 80 0 R /Info (Word) /Own (Word) /Phoneme (w) /PhoneticAlphabet /ipa /AF [81 0 R]`,
    { root: '/ClassMap << /wide [<< /O /Table /Scope /Row >>] >> /Metadata 80 0 R /Own (Word)', objects: { 80: stream('Word'), 81: '<< /Type /Filespec /F (Word) /EF << /F 80 0 R >> >>' } });
    const made = await from(all, 0);
    expect(await entriesOf(made)).toEqual(['<< /Type /StructElem /S /P /P R /Pg R /K 0 /A [ R R R ] /Phoneme (w) /PhoneticAlphabet /ipa >>']);
    const doc = await PDFDocument.load(made);
    const attributes = [...everyObject(doc)].filter((object) => object instanceof PDFDict && object.has(n('O'))).map((object) => String(object).replace(/\s+/g, ' ')).sort();
    expect(attributes).toEqual([
      '<< /O /Layout /Placement /Block /Color [ 1 0 0 ] /SpaceAfter 1.5 /Width 50 >>', '<< /O /List /ListNumbering /Decimal >>', '<< /O /Table /Scope /Row >>',
    ]);
    expect(unpackPdf({ bytes: made })).not.toMatch(/Word\b|Rate|UserProperties/);
  });

  test('says each thing once, and its own word counts for more than that of a class, and the last class for more than the first', async () => {
    // Some readers go by the first that they find, and others by the last.
    const [layout, table] = ['<< /O /Layout /Placement /Inline /Color [1 0 0] >>', '<< /O /Table /RowSpan 2 /Headers [(one)] >>'];
    const file = tagged([['Table', '', ['TR', '', ['TH', '/ID (one)', [0, 'Name']], ['TH', '/ID (two)', [0, 'Price']]], ['TR', '', ['TD', `/C [/near /far] /A [${layout} ${table}]`, [0, 'Soap']]], ['TR', '', ['TD', '', [0, '2']]]]], {
      pages: 1, root: `/ClassMap << /near << /O /Layout /Placement /Block /TextAlign /Center /SpaceAfter 3 >> /far [<< /O /Layout /SpaceAfter 9 >> << /O /Table /RowSpan 7 /Headers [(two)] /Scope /Row >>] >>`,
    });
    const dicts = [...everyObject(await PDFDocument.load(await from(file, 0)))].filter((object) => object instanceof PDFDict);
    const ids = dicts.filter((dict) => dict.has(n('S'))).flatMap((dict) => dict.get(n('ID')) ?? []);
    expect(ids.length).toBe(1);
    const said = dicts.filter((dict) => dict.has(n('O'))).flatMap((dict) => dict.entries().filter(([key]) => key !== n('O')).map((entry) => entry.join(' ')));
    expect(said.sort()).toEqual(['/Color [ 1 0 0 ]', `/Headers [ ${ids[0]} ]`, '/Placement /Inline', '/RowSpan 2', '/Scope /Row', '/SpaceAfter 9', '/TextAlign /Center']);
  });

  test('says in which language it is, also if a program wrote a zero after that', async () => {
    const file = tagged([['P', '/Lang (DE\\000)', [0, 'Pflege']], ['P', '/Lang (en-US\\000)', [0, 'Care']], ['P', '/Lang (en-US-Secret)', [0, 'Care']], ['P', '/Lang (Secret)', [0, 'Care']]]);
    expect(await after(file, 0)).toBe('P{Lang: DE}[Pflege] P{Lang: en-US}[Care] P{Lang: en-US}[Care] P[Care]');
  });

  test('of a formula brings how it is to be read', async () => {
    const math = '<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math>';
    const file = tagged([['Formula', '/AF 81 0 R', [0, 'x']], ['Formula', '/AF 82 0 R', [1, 'y']]], { objects: {
      80: stream(math, '/Type /EmbeddedFile /Subtype /application#2Fmathml+xml /Params << /ModDate (Word) >>'), 81: '<< /Type /Filespec /AFRelationship /Supplement /F (Word.xml) /UF (Word.xml) /EF << /F 80 0 R >> >>',
      82: '<< /Type /Filespec /AFRelationship /Source /F (Word.tex) /EF << /F 80 0 R >> >>',
    } });
    expect((await seenIn(file)).pages[0]).toContain('mathML: <math');
    const made = await from(file, 0, 1);
    expect((await find(made)).pages).toEqual((await seenIn(file)).pages);
    expect(unpackPdf({ bytes: made })).not.toContain('Word');
  });

  test('that holds nothing comes with its page if it says on which it is', async () => {
    const file = tagged([['P', '/ActualText (All of it)', [0, 'One'], ['Span', `/Pg ${PAGE} 0 R /ActualText ( )`], [0, 'word'], ['Span', `/Pg ${PAGE + 1} 0 R /ActualText (!)`], [1, 'more']]]);
    expect(await after(file, 0)).toBe('P[One Span{ActualText:  } word]');
    expect(await after(file, 1)).toBe('P[Span{ActualText: !} more]');
    // Nobody can tell where these are.
    const nowhere = tagged([['Document', '/T (Both)', ['P', '', [0, 'One']], ['Figure', '/Alt (Secret)'], ['P', '', [1, 'Two']], ['Figure', '/Alt (Last)']]]);
    expect(await after(nowhere, 0, 1)).toBe('Document{T: Both}[P[One] Figure{Alt: Secret} P[Two] Figure{Alt: Last}]');
    for (const [page, words] of ['One', 'Two'].entries()) expect(await after(nowhere, page)).toBe(`Document[P[${words}]]`);
    // So it is if all the rest is on one page. Only a row keeps its cells, and nothing is said of an empty one.
    const aside = tagged([['Document', '/T (Both)', ['P', '', [0, 'One']], ['Figure', '/Alt (Secret)'], ['Table', '', ['TR', '', ['TD', '', [0, 'Two']], ['TD', '/Alt (None)']]]]]);
    expect(await after(aside, 0, 1)).toBe('Document{T: Both}[P[One] Figure{Alt: Secret} Table[TR[TD[Two] TD{Alt: None}]]]');
    expect(await after(aside, 0)).toBe('Document[P[One] Table[TR[TD[Two] TD]]]');
  });

  test('of a kind that nobody knows does not say so any more if a part of it is gone', async () => {
    const file = tagged([['Chapter', '', ['Aside', '', [0, 'One']], ['Brief', '', [1, 'Two']]]]);
    expect(await after(file, 0, 1)).toBe('Chapter[Aside[One] Brief[Two]]');
    expect(await after(file, 1)).toBe('NonStruct[Brief[Two]]');
  });
});

// ------------------------------------------------------------- what is private

describe('of a page that is left out', () => {
  /** In each place where a program can put something there is a word that begins like this. */
  const WORD = 'Geheim';
  let number = 0;
  const word = () => `${WORD}${number++}`;
  /** All that the standard knows of an element, and something that it does not know. `more` is for the elements below it. */
  const telling = (more: string) => `/ID (${word()}) /T (${word()}) /Alt (${word()}) /E (${word()}) /ActualText (${word()}) /Phoneme (${word()}) /PhoneticAlphabet /${word()} /R 12345 /${word()} (${word()}) ${more}
    /C [/${WORD}Class 23456] /A [<< /O /Layout /BBox [34567 1 2 3] /Width 45678 /${word()} /${word()} >> << /O /Table /Summary (${word()}) /Short (${word()}) /RowSpan 56789 /Headers [(${word()})] >>
      << /O /PrintField /Desc (${word()}) >> << /O /UserProperties /P [<< /N (${word()}) /V 67890 /F (${word()}) >>] >> << /O /${word()} /${word()} (${word()}) >> << /O /NSO /NS 70 0 R /${word()} (${word()}) >>]
    /Metadata 71 0 R /Info (${word()}) /AF [72 0 R] /Ref [${FIRST} 0 R]`;
  /** With so many elements on the second page. The first and the last one are on both. */
  const file = (many: number) => tagged([['Document', telling(''),
    ['H1', '', [0, 'Open']],
    // It leads to the other page, and says so.
    ['Link', telling(''), [0, 'Next'], `<< /Type /OBJR /Obj 60 0 R /Pg ${PAGE} 0 R >>`],
    ...Array.from({ length: many }, (_, index): Part => [`${WORD}Role`, `/NS 70 0 R /Lang (x-${WORD}) ${telling('')}`, [1, `${WORD}Words${index}`], ['Figure', telling('')], ['P', telling(`/Pg ${PAGE + 1} 0 R`)]]),
    ['P', telling(''), [0, 'Shared'], [1, `${WORD}Rest`]],
    ['Formula', '/T 73 0 R /Alt 73 0 R /AF 74 0 R', [0, 'Half'], [1, `${WORD}Half`]],
    ['Table', '', ['TR', '', ['TD', '/A << /O /Table /RowSpan 78901 >>', [0, 'Cell']]], ...Array.from({ length: many }, (): Part => ['TR', '', ['TD', '', [1, `${WORD}Cell`]]])],
  ]], {
    page: ['/Annots [60 0 R]', `/Annots [61 0 R]`], numbers: `60 ${FIRST + 2} 0 R 61 ${FIRST} 0 R 89012 [${FIRST} 0 R]`,
    root: `/ParentTreeNextKey 90123 /RoleMap << /${WORD}Role /${WORD}Other /${WORD}Other /P >> /ClassMap << /${WORD}Class << /O /Layout /BBox [1 1 1 98765] /${word()} (${word()}) >> >>
      /IDTree << /Names [(${word()}) ${FIRST} 0 R] >> /Namespaces [70 0 R] /PronunciationLexicon [72 0 R] /AF [72 0 R] /Metadata 71 0 R /${word()} (${word()})`,
    objects: {
      60: `<< /Type /Annot /Subtype /Link /Rect [0 0 9 9] /Dest [${PAGE + 1} 0 R /Fit] /StructParent 60 >>`,
      61: `<< /Type /Annot /Subtype /Text /Contents (${word()}) /Rect [0 0 9 9] /StructParent 61 >>`,
      70: `<< /Type /Namespace /NS (http://example.org/${word()}) /Schema 72 0 R /RoleMapNS << /${WORD}Role /${WORD}Other >> /${word()} (${word()}) >>`,
      71: stream(word()),
      72: `<< /Type /Filespec /F (${word()}) /UF (${word()}) /Desc (${word()}) /AFRelationship /Supplement /EF << /F 71 0 R >> >>`,
      73: `(${word()})`, 74: '<< /Type /Filespec /F (a.xml) /AFRelationship /Supplement /EF << /F 75 0 R >> >>', 75: stream(`<math>${word()}</math>`, '/Type /EmbeddedFile /Subtype /application#2Fmathml+xml'),
    },
  });
  test('nothing is said in the new file, not even how much there was', async () => {
    const made = await from(file(2), 0);
    expect((await find(made)).whole).toBe('Document[H1[Open] Span[Next] P[Shared] Formula[Half] Table[TR[TD[Cell]]]]');
    const said = await saidIn(made);
    expect(said).toContain('Shared');
    expect(said).not.toMatch(new RegExp(WORD, 'i'));
    // Any number in there was written down for the other page.
    for (const count of ['12345', '23456', '34567', '45678', '56789', '67890', '78901', '89012', '90123', '98765']) expect(said).not.toContain(count);
    // All of it is there if the page is, so the words above are where they should be.
    expect(await saidIn(await from(file(2), 0, 1))).toMatch(new RegExp(`${WORD}\\d`));
  });

  test('the new file is the same whatever was on it', async () => {
    // Each says when it was made.
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => void vi.useRealTimers());
    const made = async (many: number) => Buffer.from(await from(file(many), 0)).toString('latin1');
    expect(await made(40)).toBe(await made(1));
  });
});

// ------------------------------------------------------------- damaged files

describe('in a damaged file', () => {
  const both: Part[] = [['Document', '', ['P', '/Alt (First)', [0, 'One']], ['P', '/Alt (Second)', [1, 'Two']]]];
  const [document, one, two] = [FIRST, FIRST + 1, FIRST + 2];
  const element = (entries: string) => `<< /Type /StructElem /S /P ${entries} >>`;
  const whole = 'Document[P{Alt: First}[One] P{Alt: Second}[Two]]';

  test.each<[string, Parameters<typeof tagged>[1], string]>([
    ['one element leads back to the one above', { objects: { [one]: element(`/Alt (First) /P ${document} 0 R /K [<< /Type /MCR /Pg ${PAGE} 0 R /MCID 0 >> ${document} 0 R]`) } }, whole],
    ['an element is its own parent, and its own child', { objects: { [one]: element(`/Alt (First) /P ${one} 0 R /Pg ${PAGE} 0 R /K [0 ${one} 0 R]`) } }, whole],
    ['no element says what is above it', { objects: { [one]: element(`/Alt (First) /Pg ${PAGE} 0 R /K 0`), [two]: element(`/Alt (Second) /Pg ${PAGE + 1} 0 R /K 0`) } }, whole],
    ['the lists are lists of lists', { objects: { [document]: `<< /S /Document /K [[${one} 0 R] [[80 0 R]]] >>`, 80: `[${two} 0 R 80 0 R]` } }, whole],
    ['the list is an element', { objects: { [document]: `<< /S /Document /K 80 0 R >>`, 80: `<< /S /Sect /K [${one} 0 R ${two} 0 R] >>` } }, whole.replace('Document[', 'Document[Sect[') + ']'],
    ['there are numbers, names and nothing where elements should be', { objects: { [document]: `<< /Type /StructElem /S /Document /K [7 ${one} 0 R (Word) /Word null 999 0 R ${two} 0 R ${PAGE} 0 R true] >>` } }, whole],
    ['the same words are twice in an element', { objects: { [one]: element(`/Alt (First) /K [<< /Type /MCR /Pg ${PAGE} 0 R /MCID 0 >> << /Type /MCR /Pg ${PAGE} 0 R /MCID 0 >>]`) } }, whole],
    ['an element is in two places', { objects: { [document]: `<< /Type /StructElem /S /Document /K [${one} 0 R ${one} 0 R ${two} 0 R ${one} 0 R] >>` } }, whole],
    ['some are on a page that is not there', { objects: { [two]: element(`/Alt (Second) /K [<< /Type /MCR /Pg ${PAGE + 1} 0 R /MCID 0 >> << /Type /MCR /Pg 999 0 R /MCID 0 >> << /Type /MCR /MCID 1 >>]`) } }, whole],
    ['a page is only said further up', { objects: { [document]: `<< /Type /StructElem /S /Document /Pg ${PAGE} 0 R /K [${one} 0 R ${two} 0 R] >>`, [one]: element('/Alt (First) /K 0') } }, whole],
    ['nothing leads from the pages back', { objects: { 3: `<< /Type /StructTreeRoot /K ${document} 0 R >>` } }, whole],
    ['all leads from the pages to what is no element', { objects: { 3: `<< /Type /StructTreeRoot /K ${document} 0 R /ParentTree << /Nums [0 [1 0 R] 1 (Word)] >> >>` } }, whole],
    ['the list of what the pages lead to has branches, and one leads back', { objects: { 3: `<< /Type /StructTreeRoot /K ${document} 0 R /ParentTree 80 0 R >>`, 80: `<< /Kids [80 0 R << /Limits [0 0] /Nums [0 [${one} 0 R]] >>] >>` } }, whole],
    ['the root holds nothing', { objects: { 3: '<< /Type /StructTreeRoot >>' } }, ''],
    ['the root is none', { objects: { 3: '(Word)' } }, ''],
    ['a role stands for itself, by way of others', { objects: { 3: `<< /Type /StructTreeRoot /K ${document} 0 R /RoleMap << /P /Q /Q /R /R /Q >> >>` } }, whole],
  ])('%s', async (_, more, expected) => {
    const made = await from(tagged(both, more), 0, 1);
    const { whole: found } = await find(made);
    expect(found).toBe(expected);
    expect((await PDFDocument.load(made)).getPageCount()).toBe(2);
  });

  test('something that two elements have belongs to the one that the page leads to, or else to the first', async () => {
    const claims = (list: string) => tagged(both, { objects: {
      3: `<< /Type /StructTreeRoot /K ${document} 0 R /ParentTree << /Nums [0 [${list}]] >> >>`, [two]: element(`/Alt (Second) /K << /Type /MCR /Pg ${PAGE} 0 R /MCID 0 >>`),
    } });
    expect(await after(claims(`${two} 0 R`), 0)).toBe('Document[P{Alt: Second}[One]]');
    expect(await after(claims(`${one} 0 R`), 0)).toBe('Document[P{Alt: First}[One]]');
    expect(await after(claims(''), 0)).toBe('Document[P{Alt: First}[One]]');
  });

  test('an element that the page does not lead to does not bring its words', async () => {
    // By the list this is on the second page, and a program mixed up the pages.
    const mixed = tagged(both, { objects: { [two]: element(`/Alt (Second) /K << /Type /MCR /Pg ${PAGE} 0 R /MCID 0 >>`) } });
    expect(await after(mixed, 0)).toBe('Document[P{Alt: First}[One]]');
    // So it is if that is only a part of what the element says it has.
    const parts: Part[] = [['P', '', [0, 'One']], ['P', '/Alt (Second)', on(0, 0), [0, 'Two']], ['P', '', [1, 'Three']]];
    // Or if the file has no list for the pages, and only says twice whose it is.
    for (const file of [tagged(parts), tagged(parts, { objects: { 3: `<< /Type /StructTreeRoot /K [${parts.map((_, index) => `${FIRST + index} 0 R`).join(' ')}] >>` } })]) {
      expect(await after(file, 0, 1)).toBe('P[One] P{Alt: Second}[Two] P[Three]');
      expect(await after(file, 0)).toBe('P[One] P[Two]');
    }
  });

  test('if a page does not lead back to what says to be there, that is believed, but may be about another page', async () => {
    // Some programs list the elements one after the other, whatever the numbers of their words are.
    const parts: Part[] = [['P', '/Alt (First)', [0, 'One']], ['P', '/Alt (Second)', [0, 'Two']], ['P', '/Alt (Third)', [0, 'Three']], ['P', '', [1, 'Four']]];
    const listed = (list: number[]) => tagged(parts, { objects: {
      3: `<< /Type /StructTreeRoot /K [${parts.map((_, index) => `${FIRST + index} 0 R`).join(' ')}] /ParentTree << /Nums [0 [${list.map((index) => `${FIRST + index} 0 R`).join(' ')}]] >> >>`,
    } });
    for (const list of [[1, 2, 0], [3, 3, 3, 0, 1, 2]]) {
      expect(await after(listed(list), 0, 1)).toBe('P{Alt: First}[One] P{Alt: Second}[Two] P{Alt: Third}[Three] P[Four]');
      expect(await after(listed(list), 0)).toBe('P[One] P[Two] P[Three]');
    }
    // What is right in it counts.
    expect(await after(listed([0, 2, 1]), 0)).toBe('P{Alt: First}[One] P[Two] P[Three]');
  });

  test('of a page that is gone nothing is left, also if the file went on telling of it', async () => {
    const left = tagged([['Document', '/T (All)', ['P', '', [0, 'One']], ['P', '/Alt (Secret)', '<< /Type /MCR /Pg 999 0 R /MCID 0 >>']], ['Part', '/T (Secret)', '<< /Type /OBJR /Pg 999 0 R /Obj 998 0 R >>']]);
    expect(await after(left, 0, 1)).toBe('Document{T: All}[P[One]]');
    expect(await after(left, 0)).toBe('Document[P[One]]');
    // So it is if an element is on two pages, and if the one above it names a page that is there.
    const torn = tagged([['P', `/Alt (Secret) /Pg ${PAGE} 0 R`, [0, 'One'], '<< /Type /MCR /Pg 999 0 R /MCID 7 >>'], ['Sect', `/Pg ${PAGE} 0 R`, [0, 'Two'], ['P', '/Alt (Secret) /Pg 999 0 R', '7']]]);
    expect(await after(torn, 0)).toBe('P[One] Sect[Two]');
  });

  test('a page that is only said further up counts if it leads back', async () => {
    const above = (list: string) => tagged([['Sect', `/Pg ${PAGE} 0 R`, [0, 'One'], ['P', '/Alt (Second)', '1']]], { objects: {
      2000: stream(`${marked(0, 'One')} ${marked(1, 'Two', 600)}`), 3: `<< /Type /StructTreeRoot /K ${FIRST} 0 R /ParentTree << /Nums [0 [${FIRST} 0 R ${list}]] >> >>`,
    } });
    expect(await after(above(`${FIRST + 1} 0 R`), 0)).toBe('Sect[One P{Alt: Second}[Two]]');
    // It may as well be on the other page.
    expect(await after(above(''), 0)).toBe('Sect[One]');
  });

  /** Without a limit to what is gone through again and again these would take hours. */
  const PATIENCE = 60_000;
  const quickly = async (what: () => Promise<Uint8Array>) => {
    const start = performance.now();
    const made = await what();
    expect(performance.now() - start).toBeLessThan(PATIENCE);
    return made;
  };
  const deep = (many: number, held: (index: number) => string) => Object.fromEntries(Array.from({ length: many }, (_, index) => [FIRST + index, element(`/K [${index + 1 < many ? `${FIRST + index + 1} 0 R` : ''} ${held(index)}]`)]));
  const on = (page: number, number: number) => `<< /Type /MCR /Pg ${PAGE + page} 0 R /MCID ${number} >>`;

  test('a hundred thousand elements are gone through once, and not once for each', { timeout: 2 * PATIENCE }, async () => {
    const many = 50_000;
    const file = tagged([['Table', '', ...Array.from({ length: many }, (_, index): Part => ['TR', '', ['TD', '/A << /O /Table /RowSpan 99999 >>', [index < many / 2 ? 0 : 1, 'a']]])]]);
    expect((await elementsIn(await quickly(() => from(file, 1, 0)))).length).toBe(2 * many + 1);
  });

  test('so are elements 20,000 deep, on whichever pages they are', { timeout: 3 * PATIENCE }, async () => {
    const [many, pages] = [20_000, 5];
    const file = tagged([['P', '']], { pages, objects: deep(many, (index) => on(index % pages, index)) });
    expect((await elementsIn(await quickly(() => from(file, 0, 1)))).length).toBe(many - 3);
    // Each page is read down to the bottom before the next one begins.
    expect((await elementsIn(await quickly(() => from(file, 4, 3, 2, 1, 0)))).length).toBe(99_976);
    expect((await elementsIn(await quickly(() => from(file, 0, 0, 0)))).length).toBe(3 * (many - 4));
  });

  /** Each page has one number, and the list that leads back from it a gap in front of that. */
  const numbered = (pages: number, first: number) => tagged([['P', '']], { pages, objects: {
    [FIRST]: element(`/K [${Array.from({ length: pages }, (_, page) => on(page, first + page)).join(' ')}]`),
    ...Object.fromEntries(Array.from({ length: pages }, (_, page) => [2000 + page, stream(marked(first + page, `${page}`))])),
  } });

  test('the numbers may go on from page to page, and leave long gaps in the lists', { timeout: 2 * PATIENCE }, async () => {
    const pages = Array.from({ length: 12 }, (_, page) => page);
    expect((await find(await quickly(() => from(numbered(12, 99_000), ...pages)))).whole).toBe(`P[${pages.join(' ')}]`);
  });

  test('what would fill the memory stays behind, and the pages do not', { timeout: 2 * PATIENCE }, async () => {
    const far = tagged(both, { objects: { 3: `<< /Type /StructTreeRoot /K ${document} 0 R >>`, [one]: element(`/K [${on(0, 2e9)} ${on(0, -1)} ${on(0, 0.5)}]`) } });
    expect(await find(await quickly(() => from(far, 0, 1)))).toMatchObject({ whole: 'Document[P{Alt: Second}[Two]]' });
    expect(await elementsIn(await quickly(() => from(numbered(12, 999_000), ...Array.from({ length: 12 }, (_, page) => page))))).toEqual([]);
    // Each page needs all the elements down to the bottom anew.
    const pages = 200;
    const made = await quickly(() => from(tagged([['P', '']], { objects: deep(20_000, (index) => (index + 1 < 20_000 ? '' : on(0, 0))) }), ...Array.from({ length: pages }, () => 0)));
    expect((await PDFDocument.load(made)).getPageCount()).toBe(pages);
    expect(await elementsIn(made)).toEqual([]);
  });
});

// ------------------------------------------------------------- made up by chance

/** An element as it should be in the new file, with the words in it and the pages that they are on. */
interface Node {
  part: Part;
  kids: (Node | Words)[];
}
const isWords = (kid: Node | Words): kid is Words => Array.isArray(kid);
/** An element with nothing in it says on which page it is. */
const pageNamed = ([, entries]: Part): number | undefined => (/\/Pg (\d+)/.test(entries) ? Number(RegExp.$1) - PAGE : undefined);

/** What is left of an element on these pages, by the plainest way to find out. */
function only(part: Part, pages: number[]): Node[] {
  const kids = (part.slice(2) as (Part | Words)[]).flatMap((one): (Node | Words)[] => (typeof one[0] === 'string' ? only(one as Part, pages) : pages.includes(one[0]) ? [one as Words] : []));
  return kids.length > 0 || pages.includes(pageNamed(part)!) ? [{ part, kids }] : [];
}
/** An element goes on in the next pages if it is the last one here and the first one there. */
function join<Kid extends Node | Words>(here: Kid[], there: Kid[]): Kid[] {
  const [last, first] = [here.at(-1), there[0]];
  if (!last || !first || isWords(last) || isWords(first) || last.part !== first.part) return [...here, ...there];
  return [...here.slice(0, -1), { part: last.part, kids: join(last.kids, first.kids) } as Kid, ...there.slice(1)];
}
const countIn = (kid: Node | Words): number => (isWords(kid) ? 1 : kid.kids.reduce((sum, one) => sum + countIn(one), pageNamed(kid.part) === undefined ? 0 : 1));
const isWhole = (node: Node): boolean => countIn(node) === countIn(only(node.part, [0, 1, 2, 3])[0]!);
/** The texts that should come along. */
const textsIn = (nodes: (Node | Words)[]): string[] =>
  nodes.flatMap((node) => (isWords(node) ? [] : [...(isWhole(node) ? node.part[1].match(/\(text\d+\)/g) ?? [] : []), ...textsIn(node.kids)]));

/** With `page` only what is on that, the way pdf.js says it. */
function written(nodes: (Node | Words)[], page?: number): string {
  return nodes.flatMap((node) => {
    if (isWords(node)) return page === undefined || node[0] === page ? [node[1]] : [];
    const inside = written(node.kids, page);
    if (page !== undefined && !inside) return [];
    const said = (key: string) => (isWhole(node) || key === 'Lang' ? new RegExp(`/${key} \\((\\w+)\\)`).exec(node.part[1])?.[1] : undefined);
    const all: [string, string | undefined][] = page === undefined ? ['T', 'Alt', 'ActualText', 'Lang'].map((key) => [key, said(key)]) : [['alt', said('Alt') ?? said('ActualText')], ['lang', said('Lang')]];
    const shown = all.flatMap(([key, text]) => (text ? [`${key}: ${text}`] : [])).join(', ');
    return [`${node.part[0]}${shown && `{${shown}}`}${inside && `[${inside}]`}`];
  }).join(' ');
}

promise('of any structure each page has what it had, in the order of the new file, and no text that is about more than is there', {
  rounds: 300,
  make: (next) => {
    const pages = 1 + next(4);
    let number = 0;
    const part = (depth: number): Part => {
      const entries = ['T', 'Alt', 'ActualText'].flatMap((key) => (next(3) === 2 ? [`/${key} (text${number++})`] : [])).join(' ') + (next(4) === 3 ? ' /Lang (de)' : '');
      const inside = several(next, 4, (): Part | Words => (depth < 4 && next(2) === 1 ? part(depth + 1) : [next(pages), `word${number++}`]));
      return [any(next, ['P', 'Div', 'Sect', 'Quote', 'Span']), inside.length > 0 ? entries : `${entries} /Pg ${PAGE + next(pages)} 0 R`, ...inside];
    };
    return { pages, parts: several(next, 3, () => part(0), 1), chosen: several(next, 5, () => next(pages), 1) };
  },
  keep: async ({ pages, parts, chosen }) => {
    /** The pages between two copies of one, and among these those that come one after the other. */
    const stretches: number[][][] = [];
    for (const page of chosen) {
      if (!stretches.at(-1) || stretches.at(-1)!.flat().includes(page)) stretches.push([]);
      const runs = stretches.at(-1)!;
      if (runs.at(-1) && runs.at(-1)!.at(-1)! < page) runs.at(-1)!.push(page);
      else runs.push([page]);
    }
    const expected = stretches.map((runs) => runs.map((run) => parts.flatMap((part) => only(part, run))).reduce((all, run) => join(all, run)));
    const made = await from(tagged(parts, { pages }), ...chosen);
    const found = await find(made);
    expect(found.whole).toBe(expected.map((nodes) => written(nodes)).filter(Boolean).join(' '));
    expect(found.pages).toEqual(stretches.flatMap((runs, at) => runs.flat().map((page) => written(expected[at]!, page))));
    const texts = new Set(textsIn(expected.flat()));
    const said = await saidIn(made);
    expect(Array.from(JSON.stringify(parts).matchAll(/\(text\d+\)/g), ([text]) => text).filter((text) => !texts.has(text) && said.includes(text))).toEqual([]);
  },
});

const n = PDFName.of;
/** Everything that is said in a file, also by the numbers of the letters, and in two bytes for each. */
async function saidIn(bytes: Uint8Array): Promise<string> {
  const all = unpackPdf({ bytes });
  const texts = [...everyObject(await PDFDocument.load(bytes))].flatMap((object) => [object, ...partsOf(object)]).flatMap((object) => textIn(object) ?? []);
  return [all, ...Array.from(all.matchAll(/<([\dA-F]+)>/gi), ([, letters]) => Buffer.from(letters!, 'hex').toString('latin1')), ...texts].join(' ');
}
const elementsIn = async (bytes: Uint8Array): Promise<PDFDict[]> => (await PDFDocument.load(bytes)).context.enumerateIndirectObjects()
  .flatMap(([, object]) => (object instanceof PDFDict && !(object instanceof PDFRawStream) && object.lookup(n('Type')) === n('StructElem') ? [object] : []));
