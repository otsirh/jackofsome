import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, type PDFRawStream } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { AnnotationMode, getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test } from 'vitest';
import { exportPdf } from '../src/engine/export.ts';
import { readPage } from '../src/engine/read.ts';
import { compose, type FontId } from '../src/engine/scripts.ts';
import type { Widget } from '../src/engine/types.ts';
import { TextWriter } from '../src/engine/writer.ts';

/*
 * What other programs make of the letters in a finished file, when somebody looks for a name there or copies it. They
 * differ in how they put a text together, and only pdf.js can be asked here. So beside what it reads, the glyphs are
 * checked for what PDFium and macOS were seen to need.
 */

const require = createRequire(import.meta.url);
const FONT_FILES: Partial<Record<FontId, string>> = {
  base: 'arimo/400Regular/Arimo_400Regular.ttf',
  arabic: 'noto-sans-arabic/400Regular/NotoSansArabic_400Regular.ttf',
  devanagari: 'noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf',
};
const loadFont = async (id: FontId) => new Uint8Array(readFileSync(require.resolve(`@expo-google-fonts/${FONT_FILES[id]}`)));
const open = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), fontExtraProperties: true, verbosity: 0 }).promise;

/** A file with this text on its page, and in a field below. */
async function written(text: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.getForm().createTextField('name').addToPage(doc.addPage([600, 800]), { x: 50, y: 500, width: 500, height: 30 });
  const bytes = await doc.save({ updateFieldAppearances: false });
  const widgets: Widget[] = [];
  const page = await readPage(await (await open(bytes)).getPage(1), 0, widgets, {});
  const item = { id: '1', page: 0, kind: 'text' as const, x: 50, y: 100, size: 20, text };
  return exportPdf({ bytes, password: null, pages: [page], widgets, changes: { name: text }, items: [item], loadFont, lang: 'en' });
}

/** The pieces of text that pdf.js finds, those of the page before those of the field. */
async function piecesIn(bytes: Uint8Array): Promise<string[]> {
  const flat = await PDFDocument.load(bytes);
  flat.getForm().flatten({ updateFieldAppearances: false });
  const { items } = await (await (await open(await flat.save())).getPage(1)).getTextContent();
  return items.flatMap((item) => ('str' in item && item.str.trim() ? [item.str] : []));
}

describe('a text is read as it was written', () => {
  test.each([
    ['letters that differ in their dots', 'مرحبا'],
    ['a name of several words', 'فاطمة الزهراء بنت خالد'],
    ['Persian', 'گفتگو'],
    ['Urdu', 'پاکستان'],
    ['a letter that is drawn as two', 'ٷ'],
    ['vowel signs', 'مُحَمَّد'],
    ['several letters in one shape', 'اللّٰه'],
    ['digits of the same script', 'رقم ١٢٣'],
    ['Hebrew', 'משה כהן'],
    ['Hebrew with its points', 'שָׁלוֹם'],
    ['Hindi', 'हिन्दी में क्षत्रिय र्कि'],
    ['accents that go with any letter', 'x\u0302y\u0304'],
  ])('%s: %s', async (_, text) => {
    expect(await piecesIn(await written(text))).toEqual([compose(text), compose(text)]);
  });

  test('what keeps two letters apart does not become a space', async () => {
    // pdf.js itself leaves it out.
    expect(await piecesIn(await written('می\u200cخواهم'))).toEqual(['میخواهم', 'میخواهم']);
  });

  test('a number and the sign or letter on it stay together, although they are in two fonts', async () => {
    // Which of the two comes first is up to the reader.
    for (const [text, together] of [['٪50 خصم', /٪50|50٪/], ['خصم ٪50', /٪50|50٪/], ['شقة 3أ الطابق', /3أ|أ3/]] as const) {
      const pieces = await piecesIn(await written(text));
      expect(pieces.slice(0, pieces.length / 2).join('')).toMatch(together);
    }
  });
});

describe('what a glyph stands for', () => {
  const glyphsOf = async (text: string) => {
    const writer = await TextWriter.create(await PDFDocument.create(), loadFont, 'en');
    await writer.prepare([text]);
    return writer.layout(text).runs.flatMap(({ glyphs }) =>
      glyphs.map(({ codePoints, advanceWidth }) => ({ text: String.fromCodePoint(...codePoints), width: advanceWidth })));
  };
  const textsOf = async (text: string) => (await glyphsOf(text)).map((glyph) => glyph.text);

  test('from right to left, for one character: many programs turn those of a glyph around with the line', async () => {
    for (const text of ['بَيْت', 'שׂרה', 'اللّٰه', 'می\u200cخواهم']) expect(await textsOf(text)).toEqual([...text].reverse());
  });

  test('letters that are one shape have a place each: of two equal ones in the same place, one is taken for bold print', async () => {
    const isSign = (text: string) => /\p{M}/u.test(text);
    const glyphs = await glyphsOf('اللّٰه');
    expect(glyphs.filter(({ text }) => isSign(text)).map(({ width }) => width)).toEqual([0, 0]);
    expect(glyphs.filter(({ text }) => !isSign(text)).map(({ width }) => width > 200)).toEqual([true, true, true, true]);
  });

  test('from left to right, for a letter with the signs on it', async () => {
    expect(await textsOf('मुंबई')).toEqual(['मुं', 'ब', 'ई']);
    // The first of these looks like "ि". For pdf.js, a glyph that stands for nothing but "्" would have no width.
    expect(await textsOf('स्थि')).toEqual(['स्', 'थ', 'ि']);
    expect((await textsOf('क्\u200dष')).join('')).toBe('क्\u200dष');
  });

  test('a sign without a letter: the font draws a circle for one, which nobody wrote', async () => {
    expect(await textsOf('ा')).toEqual(['ा']);
    expect(await textsOf('ि')).toEqual(['ि']);
    expect(await textsOf('ाकम')).toEqual(['ा', 'क', 'म']);
  });
});

interface Shape {
  path: { commands: { command: string; args: number[] }[] };
  cbox: { minX: number; minY: number; maxX: number; maxY: number };
  _decode(): { numberOfContours: number; components?: { glyphID: number }[] } | null;
  _getContours(): unknown[][];
}
interface Font {
  numGlyphs: number;
  unitsPerEm: number;
  bbox: Shape['cbox'];
  maxp: Record<'maxComponentPoints' | 'maxComponentContours' | 'maxComponentElements' | 'maxComponentDepth', number>;
  getGlyph(id: number): Shape;
  layout(text: string, features?: unknown, script?: unknown, language?: unknown, direction?: 'ltr' | 'rtl'): {
    glyphs: Shape[];
    positions: { xAdvance: number; xOffset: number; yOffset: number }[];
  };
}
const fontFrom = (bytes: Uint8Array) => (fontkit as unknown as { create(data: Uint8Array): Font }).create(bytes);

/** The outlines of a shape that is drawn here, as the points they go through, in units of the font. */
const outlines = ({ path }: Shape, x: number, y: number): string[] =>
  path.commands.map(({ command, args }) =>
    `${command === 'moveTo' ? '\n' : ''}${args.map((value, index) => Math.round(value + (index % 2 ? y : x))).join()} `).join('').split('\n').slice(1);

/** The fonts in a file, by their names. */
async function fontsIn(bytes: Uint8Array): Promise<Map<string, Font>> {
  const fonts = new Map<string, Font>();
  for (const [, object] of (await PDFDocument.load(bytes)).context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || !object.has(PDFName.of('DescendantFonts'))) continue;
    const descriptor = object.lookup(PDFName.of('DescendantFonts'), PDFArray).lookup(0, PDFDict).lookup(PDFName.of('FontDescriptor'), PDFDict);
    const file = decodePDFRawStream(descriptor.lookup(PDFName.of('FontFile2')) as PDFRawStream).decode();
    fonts.set(object.lookup(PDFName.of('BaseFont'), PDFName).decodeText(), fontFrom(file));
  }
  return fonts;
}

/** What the page of a file draws as text, going by the codes, the widths and the fonts in it. The line starts at 0. */
async function drawnIn(bytes: Uint8Array): Promise<string[]> {
  const fonts = await fontsIn(bytes);
  const page = await (await open(bytes)).getPage(1);
  const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE });
  const drawn: string[] = [];
  let font: Font;
  let [x, y, size] = [0, 0, 0];
  for (const [index, operation] of fnArray.entries()) {
    const args = argsArray[index];
    if (operation === OPS.setFont) [font, size] = [fonts.get(page.commonObjs.get(args[0]).name)!, args[1]];
    if (operation === OPS.setTextRise) y = (args[0] / size) * font!.unitsPerEm;
    if (operation !== OPS.showText) continue;
    for (const glyph of args[0] as (number | { originalCharCode: number; width: number })[]) {
      if (typeof glyph !== 'number') drawn.push(...outlines(font!.getGlyph(glyph.originalCharCode), x, y));
      x += ((typeof glyph === 'number' ? -glyph : glyph.width) / 1000) * font!.unitsPerEm;
    }
  }
  return drawn;
}

test.each([
  ['فَاطِمَةُ', 'arabic', 'rtl'], ['اللّٰه', 'arabic', 'rtl'], ['رَبِّ', 'arabic', 'rtl'], ['زيارة', 'arabic', 'rtl'], ['ٷ', 'arabic', 'rtl'],
  ['שָׁלוֹם', 'base', 'rtl'], ['विद्यार्थीं', 'devanagari', 'ltr'], ['x\u0302y\u0304', 'base', 'ltr'],
] as const)('%s looks as the font has it, to the unit', async (text, id, direction) => {
  const { glyphs, positions } = fontFrom(await loadFont(id)).layout(compose(text), undefined, undefined, undefined, direction);
  let pen = 0;
  const expected = glyphs.flatMap((glyph, index) => {
    const { xAdvance, xOffset, yOffset } = positions[index]!;
    pen += xAdvance;
    return outlines(glyph, pen - xAdvance + xOffset, yOffset);
  });
  expect((await drawnIn(await written(text))).sort()).toEqual(expected.sort());
});

test('the font says rightly how large its glyphs can be: programs make room for them by that', async () => {
  // The last letter of the first word goes lower with its sign than any shape that the font has.
  for (const [name, font] of await fontsIn(await written('رُوحِ حِزْبٌ'))) {
    const glyphs = Array.from({ length: font.numGlyphs }, (_, id) => font.getGlyph(id)).filter((glyph) => glyph._getContours().length > 0);
    for (const { cbox } of glyphs) {
      expect(cbox.minX, name).toBeGreaterThanOrEqual(font.bbox.minX);
      expect(cbox.minY, name).toBeGreaterThanOrEqual(font.bbox.minY);
      expect(cbox.maxX, name).toBeLessThanOrEqual(font.bbox.maxX);
      expect(cbox.maxY, name).toBeLessThanOrEqual(font.bbox.maxY);
    }
    const partsOf = (glyph: Shape) => (glyph._decode()?.components ?? []).map((part) => font.getGlyph(part.glyphID));
    const depth = (glyph: Shape): number => Math.max(0, ...partsOf(glyph).map((part) => 1 + depth(part)));
    const together = glyphs.filter((glyph) => partsOf(glyph).length > 0);
    const largest = (measure: (glyph: Shape) => number) => Math.max(0, ...together.map(measure));
    expect(font.maxp.maxComponentElements, name).toBeGreaterThanOrEqual(largest((glyph) => partsOf(glyph).length));
    expect(font.maxp.maxComponentContours, name).toBeGreaterThanOrEqual(largest((glyph) => glyph._getContours().length));
    expect(font.maxp.maxComponentPoints, name).toBeGreaterThanOrEqual(largest((glyph) => glyph._getContours().flat().length));
    expect(font.maxp.maxComponentDepth, name).toBeGreaterThanOrEqual(largest(depth));
  }
});
