import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, type PDFObject, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { expect, test } from 'vitest';
import { rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';
import { renameAll } from '../src/fonts/index.ts';

const name = PDFName.of;
const KINDS: Record<string, string> = { Tf: 'Font', Do: 'XObject', gs: 'ExtGState', scn: 'Pattern', sh: 'Shading' };
const textOf = (content: PDFRawStream) => Buffer.from(decodePDFRawStream(content).decode()).toString('latin1');
/** The list of a page or of something that is drawn, and the look of the note on a page, if there are any. */
const listsOf = (dict: PDFDict) => [dict.lookup(name('Resources'))].filter((list) => list instanceof PDFDict);
const looksOf = (page: PDFPageLeaf) => [page.Annots()?.lookup(0, PDFDict).lookup(name('AP'), PDFDict).lookup(name('N'))].filter((look) => look instanceof PDFRawStream);

/**
 * What every command on the kept pages leads to. Some readers look for a name only in the nearest list, and others also in
 * those of all that it is drawn in, and then in the one of the form.
 */
function leadsTo(doc: PDFDocument, looksAround: boolean): string[] {
  const found: string[] = [];
  const read = (content: PDFRawStream, lists: PDFDict[]) => {
    for (const [, written, command] of textOf(content).matchAll(/\/(\S+)\s+(?:[\d.]+\s+)?(Tf|Do|gs|scn|sh)\b/g)) {
      const key = name(written!.replace(/#(..)/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))));
      const list = (looksAround ? lists : lists.slice(0, 1)).map((one) => one.lookup(name(KINDS[command!]!))).find((one) => one instanceof PDFDict && one.has(key)) as PDFDict | undefined;
      found.push(`${command} ${list?.get(key)}`);
      const thing = list?.lookup(key);
      if (thing instanceof PDFRawStream) read(thing, [...listsOf(thing.dict), ...lists]);
      const letters = thing instanceof PDFDict && thing.lookup(name('CharProcs'));
      if (letters instanceof PDFDict) for (const key of letters.keys()) read(letters.lookup(key) as PDFRawStream, [...listsOf(thing as PDFDict), ...lists]);
    }
  };
  const form = doc.catalog.lookup(name('AcroForm'));
  const ofForm = form instanceof PDFDict ? [form.lookup(name('DR'), PDFDict)] : [];
  for (const { node } of doc.getPages().slice(1)) {
    read(node.Contents() as PDFRawStream, listsOf(node));
    for (const look of looksOf(node)) read(look, [...listsOf(look.dict), ...listsOf(node), ...ofForm]);
  }
  return found;
}

/** A list as it is written, without the line breaks. */
const said = (object: PDFObject | undefined) => String(object).replace(/\s+/g, ' ');
const drawing = (content: string, says = '') => stream(content, `/Type /XObject /Subtype /Form /BBox [0 0 100 100] ${says}`);
const page = (content: number, resources: string, more = '') => `<< /Type /Page /Parent 2 0 R /Contents ${content} 0 R /Resources << ${resources} >> ${more} >>`;
const look = (number: number, says: string) => `/Annots [<< /Type /Annot /Rect [0 0 100 100] /AP << /N ${number} 0 R >> ${says} >>]`;

type Objects = Parameters<typeof rawPdf>[1];
/** Two pages, of which the first one goes, and things to ask for. */
const PAGES: Objects = {
  1: '<< /Type /Catalog /Pages 2 0 R >>', 2: '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 /MediaBox [0 0 100 100] >>', 3: '<< /Type /Page /Parent 2 0 R >>',
  50: '<< /Type /Font >>', 51: '<< /Type /Font >>', 52: '<< /Type /Font >>', 53: '<< /Type /Font >>', 60: '<< >>', 61: '<< >>',
};

test.each<[string, Objects, string[], string[]]>([
  ['they are counted as they come up, and what nobody asks for goes', {
    5: page(6, '/Font << /F4 50 0 R /F6 51 0 R /F12 52 0 R >> /ExtGState << /G3 60 0 R >> /Shading << /S7 61 0 R >>'),
    6: stream('/F12 9 Tf /G3 gs /F4 9 Tf /F12 9 Tf'),
  }, ['/R1 9 Tf /R2 gs /R3 9 Tf /R1 9 Tf'], ['<< /Font << /R1 52 0 R /R3 50 0 R >> /ExtGState << /R2 60 0 R >> >>']],
  ['colours, marks and small pictures keep the names that they have', {
    5: page(6, '/ColorSpace << /C8 [/Pattern] >> /Properties << /M9 60 0 R >> /Pattern << /C8 61 0 R >>'),
    6: stream('/C8 cs /C8 scn /OC /M9 BDC BI /W 1 /H 1 /BPC 8 /CS /C8 ID x EI EMC'),
  }, ['/C8 cs /R1 scn /OC /M9 BDC BI /W 1 /H 1 /BPC 8 /CS /C8 ID x EI EMC'], ['<< /ColorSpace << /C8 [ /Pattern ] >> /Properties << /M9 60 0 R >> /Pattern << /R1 61 0 R >> >>']],
  ['a name is written in another way in the content', {
    5: page(6, '/Font << /F1 50 0 R /F4 51 0 R >>'), 6: stream('/F#34 9 Tf /F1 Tf /F4 9 Tf'),
  }, ['/R1 9 Tf /R2 Tf /R1 9 Tf'], ['<< /Font << /R1 51 0 R /R2 50 0 R >> >>']],
  ['two pages draw the same with lists of their own', {
    2: '<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R] /Count 3 /MediaBox [0 0 100 100] >>',
    5: page(6, '/Font << /F4 50 0 R /F6 51 0 R >> /XObject << /X9 10 0 R >>'), 6: stream('/F4 9 Tf /X9 Do'),
    7: page(8, '/Font << /F6 52 0 R /F8 53 0 R >> /XObject << /X9 10 0 R >>'), 8: stream('/F8 9 Tf /X9 Do'),
    10: drawing('/F6 9 Tf'),
  }, ['/R1 9 Tf /R2 Do', '/R4 9 Tf /R5 Do'], ['<< /Font << /R1 50 0 R /R3 51 0 R >> /XObject << /R2 10 0 R >> >>', '<< /Font << /R3 52 0 R /R4 53 0 R >> /XObject << /R5 10 0 R >> >>']],
  ['a list does not have a name, and the one around it has it', {
    5: page(6, '/Font << /R1 50 0 R /F6 51 0 R /F8 53 0 R >> /XObject << /X9 10 0 R /X7 11 0 R >>'), 6: stream('/X9 Do /R1 9 Tf'),
    10: drawing('/F6 9 Tf /R1 9 Tf /F7 9 Tf /X7 Do', '/Resources << /Font << /R1 52 0 R >> >>'), 11: drawing('/F8 9 Tf'),
  }, ['/R1 Do /R2 9 Tf'], ['<< /Font << /R2 50 0 R /R3 51 0 R /R6 53 0 R >> /XObject << /R1 10 0 R /R5 11 0 R >> >>']],
  ['a drawing has a font that is called like one of the page', {
    5: page(6, '/Font << /F4 50 0 R >> /XObject << /X9 10 0 R >>'), 6: stream('/F4 9 Tf /X9 Do'), 10: drawing('/F4 9 Tf', '/Resources << /Font << /F4 51 0 R >> >>'),
  }, ['/R1 9 Tf /R2 Do'], ['<< /Font << /R1 50 0 R >> /XObject << /R2 10 0 R >> >>']],
  ['a letter is a drawing, and has a picture that only the list of the page has', {
    5: page(6, '/Font << /F4 20 0 R /F6 50 0 R >> /XObject << /X7 60 0 R /X9 61 0 R >>'), 6: stream('/F4 9 Tf'),
    20: '<< /Type /Font /Subtype /Type3 /CharProcs << /a 21 0 R >> >>', 21: stream('1000 0 d0 /X9 Do'),
  }, ['/R1 9 Tf'], ['<< /Font << /R1 20 0 R >> /XObject << /R2 61 0 R >> >>']],
  ['a note has no list, and is on a page with none at first and then on others', {
    2: '<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R 9 0 R] /Count 4 /MediaBox [0 0 100 100] >>',
    5: `<< /Type /Page /Parent 2 0 R /Contents 6 0 R ${look(11, '/Subtype /Stamp')} >>`, 6: stream(''), 11: drawing('/F4 9 Tf'),
    7: page(8, '/Font 20 0 R', look(11, '/Subtype /Stamp')), 8: stream('/F6 9 Tf'), 20: '<< /F4 50 0 R /F6 51 0 R >>',
    9: page(10, '/Font 20 0 R /XObject << /X9 12 0 R >>'), 10: stream('/X9 Do'), 12: drawing('/F4 9 Tf', '/Resources << /Font << /F8 52 0 R >> >>'),
  }, ['', '/R1 9 Tf', '/R2 9 Tf', '/R1 9 Tf', '/R3 Do'], ['<< /Font 20 0 R >>', '<< /Font 20 0 R /XObject << /R3 12 0 R >> >>']],
  ['a field says what the font for it is called', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [] /DR << /Font << /Helv 50 0 R >> >> >> >>',
    5: page(6, '/Font << /F4 51 0 R >>', look(10, '/Subtype /Widget')), 6: stream('/F4 9 Tf'),
    10: drawing('/F7 9 Tf', '/Resources << /Font << /F7 52 0 R >> /XObject << /n2 53 0 R >> >>'),
  }, ['/R1 9 Tf', '/F7 9 Tf'], ['<< /Font << /R1 51 0 R >> >>', '<< /Font << /F7 52 0 R >> /XObject << /n2 53 0 R >> >>']],
  ['a field takes its font from the list of the form, and the page has the same one', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [] /DR << /Font 20 0 R >> >> >>', 20: '<< /F4 51 0 R /F6 52 0 R >>',
    5: page(6, '/Font 20 0 R /XObject << /X9 60 0 R >>', look(10, '/Subtype /Widget')), 6: stream('/F6 9 Tf /X9 Do'), 10: drawing('/F4 9 Tf'),
  }, ['/F6 9 Tf /R1 Do', '/F4 9 Tf'], ['<< /Font 20 0 R /XObject << /R1 60 0 R >> >>']],
  ['a field takes its font from the list of the form, and has none itself', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [] /DR << /Font << /Helv 50 0 R >> >> >> >>',
    5: page(6, '/Font << /F4 51 0 R >> /ExtGState << /G3 60 0 R >>', look(10, '/Subtype /Widget')), 6: stream('/F4 9 Tf /G3 gs'), 10: drawing('/Helv 9 Tf'),
  }, ['/F4 9 Tf /R1 gs', '/Helv 9 Tf'], ['<< /Font << /F4 51 0 R >> /ExtGState << /R1 60 0 R >> >>']],
  ['a note that is a text says what its font is called', {
    5: page(6, '/Font << /F4 51 0 R >>', look(10, '/Subtype /FreeText /DA (/F7 9 Tf)')), 6: stream('/F4 9 Tf'),
    10: drawing('/F7 9 Tf', '/Resources << /Font << /F7 52 0 R >> >>'),
  }, ['/R1 9 Tf', '/F7 9 Tf'], ['<< /Font << /R1 51 0 R >> >>', '<< /Font << /F7 52 0 R >> >>']],
  ['in a damaged file there is a font in place of the list', {
    5: page(6, '/Font 50 0 R'), 6: stream('/F4 9 Tf'), 50: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  }, ['/F4 9 Tf'], ['<< /Font 50 0 R >>']],
])('what a page asks for gets new names: %s', async (_, objects, contents, lists) => {
  const doc = await PDFDocument.load(rawPdf('names.pdf', { ...PAGES, ...objects }).bytes, { updateMetadata: false });
  const pages = doc.getPages().slice(1).map(({ node }) => node);
  const before = [leadsTo(doc, false), leadsTo(doc, true)];
  await renameAll(doc, pages.map((_, index) => index + 1));
  expect([leadsTo(doc, false), leadsTo(doc, true)]).toEqual(before);
  expect(pages.flatMap((node) => [node.Contents() as PDFRawStream, ...looksOf(node)]).map(textOf)).toEqual(contents);
  expect(pages.flatMap((node) => [node, ...looksOf(node).map(({ dict }) => dict)].flatMap(listsOf)).map(said)).toEqual(lists);
});

test('nothing is called like something else, also not in a drawing or like something that keeps its name', async () => {
  const doc = await PDFDocument.load(rawPdf('names.pdf', {
    ...PAGES, 5: page(6, '/Font << /F4 50 0 R /F6 51 0 R >> /XObject << /X9 10 0 R >>', look(11, '/Subtype /Widget')), 6: stream('/F4 9 Tf /F6 9 Tf /X9 Do'),
    10: drawing('/F4 9 Tf /X9 Do', '/Resources << /Font << /F4 52 0 R >> /XObject << /X9 12 0 R >> >>'), 11: drawing('/R2 9 Tf', '/Resources << /Font << /R2 53 0 R >> >>'), 12: drawing('/F4 9 Tf', '/Resources << /Font << /F4 51 0 R >> >>'),
  }).bytes, { updateMetadata: false });
  await renameAll(doc, [1]);
  const textIn = (number: number) => textOf(doc.context.lookup(PDFRef.of(number)) as PDFRawStream);
  expect([6, 10, 12, 11].map(textIn)).toEqual(['/R1 9 Tf /R3 9 Tf /R4 Do', '/R5 9 Tf /R6 Do', '/R7 9 Tf', '/R2 9 Tf']);
});

test('fonts and pictures do not say themselves any more what they were called', async () => {
  const doc = await PDFDocument.load(rawPdf('names.pdf', {
    ...PAGES, 5: page(6, '/Font << /F4 50 0 R >> /XObject << /X9 10 0 R >>'), 6: stream('/F4 9 Tf /X9 Do'),
    10: stream('x', '/Type /XObject /Subtype /Image /Name /X9 /Width 1 /Height 1'), 50: '<< /Type /Font /Name /F4 >>',
  }).bytes);
  await renameAll(doc, [1]);
  expect([10, 50].map((number) => String(doc.context.lookup(PDFRef.of(number)))).join()).not.toContain('/Name');
});
