import { PDFBool, PDFDocument, PDFHexString, PDFName, PDFNumber, type PDFFont, type PDFForm, type PDFPage } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { plainText } from '../src/engine/characters.ts';
import { exportPdf } from '../src/engine/export.ts';
import { marksFont } from '../src/engine/marks.ts';
import { missingFonts, writtenTexts } from '../src/engine/needed.ts';
import { drawnAnew, readPage } from '../src/engine/read.ts';
import { compose, inRange, type FontId } from '../src/engine/scripts.ts';
import { charactersOf } from '../src/engine/truetype.ts';
import type { FieldValues, Item, PageInfo, Widget, WrittenField } from '../src/engine/types.ts';
import { TextWriter } from '../src/engine/writer.ts';
import { FONT_FILES, fontBytes } from './font-files.ts';

const FONTS = Object.fromEntries(Object.keys(FONT_FILES).map((id) => [id, fontBytes(id as FontId)])) as Record<FontId, Uint8Array>;
const OTHERS = (Object.keys(FONTS) as FontId[]).filter((id) => id !== 'base');
/** The characters of a font, as the library reads them that writes the file. */
const known = (id: FontId): number[] => {
  const font = (fontkit as unknown as {
    create(data: Uint8Array): { characterSet: number[]; hasGlyphForCodePoint(code: number): boolean };
  }).create(FONTS[id]);
  return font.characterSet.filter((code) => font.hasGlyphForCodePoint(code));
};

/** The fonts that are fetched ahead for these texts: each that comes may lack something, and lead to another one. */
function fetched(texts: string[], lang = 'en'): FontId[] {
  const here = new Map<FontId, ReadonlySet<number>>();
  for (let missing; (missing = missingFonts(texts, lang, here)).length > 0; ) {
    for (const id of missing) here.set(id, charactersOf(FONTS[id]));
  }
  return [...here.keys()].sort();
}

describe('the fonts that are fetched ahead are those that the file takes', () => {
  test.each<[string, string, string[], FontId[]]>([
    ['Bulgarian', 'bg', ['Иван Петров, №7'], ['base']],
    ['nothing written yet', 'bg', [], ['base']],
    ['Arabic', 'bg', ['مرحبا'], ['arabic', 'base']],
    ['Persian', 'en', ['گلچین ۱۲۳'], ['arabic', 'base']],
    ['Hindi', 'en', ['नमस्ते'], ['base', 'devanagari']],
    ['Bengali', 'en', ['রবীন্দ্রনাথ'], ['base', 'bengali']],
    ['Punjabi', 'en', ['ਗੁਰਪ੍ਰੀਤ'], ['base', 'gurmukhi']],
    ['Gujarati', 'en', ['રમેશ'], ['base', 'gujarati']],
    ['Tamil', 'en', ['முருகன்'], ['base', 'tamil']],
    ['Telugu', 'en', ['రాము'], ['base', 'telugu']],
    ['Kannada', 'en', ['ರವಿ'], ['base', 'kannada']],
    ['Malayalam', 'en', ['രാജൻ'], ['base', 'malayalam']],
    ['Sinhala', 'en', ['සුනිල්'], ['base', 'sinhala']],
    ['Thai', 'en', ['สมชาย'], ['base', 'thai']],
    ['Lao', 'en', ['ສົມສັກ'], ['base', 'lao']],
    ['Khmer', 'en', ['សុខា'], ['base', 'khmer']],
    ['Georgian', 'en', ['გიორგი'], ['base', 'georgian']],
    ['Armenian', 'en', ['Արամ'], ['armenian', 'base']],
    ['Amharic', 'en', ['አበበ'], ['base', 'ethiopic']],
    // The fonts for Indian scripts all have the sign that ends a sentence.
    ['a sentence in Hindi', 'en', ['मैं जाता हूँ।'], ['base', 'devanagari']],
    ['a sentence in Bengali', 'en', ['১. আমি যাই।'], ['base', 'bengali']],
    ['a number in a circle', 'bg', ['① Иван'], ['base', 'symbols']],
    ['a star', 'bg', ['★ Иван'], ['base', 'symbols2']],
    ['signs of mathematics', 'bg', ['A ∩ B ∈ C'], ['base', 'math']],
    ['signs that the base font has', 'bg', ['№ 5 ☺ ♥ √2'], ['base']],
    // The fonts for these letters have such signs too, and in the form that goes with the letters.
    ['the same signs among Japanese letters', 'en', ['★合格の①'], ['base', 'jp']],
    ['and among Korean ones, after them and before', 'en', ['가나 ①', '②가나'], ['base', 'kr']],
    ['Chinese', 'bg', ['王伟'], ['base', 'sc']],
    ['Japanese', 'en', ['東京タワー'], ['base', 'jp']],
    ['Korean', 'en', ['김민준'], ['base', 'kr']],
    // The interface decides whose shapes are tried first, and this font has no 伟.
    ['Chinese in a Japanese interface', 'ja', ['王伟'], ['base', 'jp', 'sc']],
    ['Chinese and Korean in one text', 'en', ['Иван 王伟 Kim 김'], ['base', 'jp', 'kr', 'sc']],
    ['the same, each in a text of its own', 'en', ['Иван', '王伟', 'Kim 김'], ['base', 'kr', 'sc']],
    ['an accent and a letter apart, and marks that cannot be seen', 'en', ['Zoe\u0308\u200f\ufe0f\ufeff'], ['base']],
    ['a bracket that stands for the Chinese one', 'en', ['\u2329Zoe\u232a'], ['base', 'sc']],
    ['a character that no font has', 'en', ['😀'], ['base']],
    ['a mark for the direction of Arabic where there is none, and a sign that is drawn here', 'en', ['Zoe\u061c ✔'], ['base']],
  ])('%s', async (_, lang, texts, expected) => {
    const taken: FontId[] = [];
    const writer = await TextWriter.create(await PDFDocument.create(), async (id) => {
      taken.push(id);
      return FONTS[id];
    }, lang);
    expect(await writer.prepare(texts)).toEqual(texts.filter((text) => text === '😀'));
    expect(taken.sort()).toEqual(expected);
    expect(fetched(texts, lang)).toEqual(expected);
  });

  // Whether such a letter needs another font is decided without waiting for the base one.
  test('the base font has none of the letters that the others are for', () => {
    const isSign = (code: number) => /[!-@\u2160-\u2bff]/.test(String.fromCodePoint(code));
    expect(known('base').filter((code) => !isSign(code) && OTHERS.some((id) => inRange(id, code)))).toEqual([]);
    expect(missingFonts(['გ ☺ 12'], 'en', new Map())).toEqual(['base', 'georgian']);
  });

  test('a sign takes one font, which has it, and one that no font has takes none', () => {
    const [base, ...others] = (['base', ...OTHERS] as const).map((id) => ({ id, characters: charactersOf(FONTS[id]) }));
    const ofOurOwn = charactersOf(marksFont());
    const faults: string[] = [];
    for (let code = 0x2160; code < 0x2c00; code++) {
      const sign = String.fromCodePoint(code);
      // There is no such character, or another one is written for it.
      if (/\p{Cn}/u.test(sign) || compose(plainText(sign)) !== sign) continue;
      const needsAnother = !base!.characters.has(code) && !ofOurOwn.has(code);
      const having = others.filter(({ characters }) => needsAnother && characters.has(code)).map(({ id }) => id);
      const missing = missingFonts([sign], 'en', new Map([['base', base!.characters]]));
      const isRight = having.length === 0 ? missing.length === 0 : missing.length === 1 && having.includes(missing[0]!);
      if (!isRight) faults.push(`${sign} ${code.toString(16)} takes ${missing.join() || 'none'}, and is in ${having.join() || 'none'}`);
    }
    expect(faults).toEqual([]);
  });

  test.each(['base' as const, ...OTHERS])('the characters of a font are told as the library tells them that writes the file: %s', (id) => {
    const characters = charactersOf(FONTS[id]);
    expect([...characters].sort((a, b) => a - b)).toEqual(known(id).sort((a, b) => a - b));
  });
});

type Tools = { form: PDFForm; page: PDFPage; font: PDFFont };
const ARABIC = 'مرحبا';

/** A form with an empty field called "name", and whatever `add` puts into it. */
async function makeForm(add: (tools: Tools) => void, asksToDrawAnew = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const [font, page, form] = [await doc.embedFont(FONTS.arabic), doc.addPage(), doc.getForm()];
  form.createTextField('name').addToPage(page, { x: 50, y: 700, width: 200, height: 20 });
  add({ form, page, font });
  if (asksToDrawAnew) form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True);
  return doc.save({ updateFieldAppearances: false });
}
const filledIn = ({ form, page, font }: Tools, name = 'greeting') => {
  const field = form.createTextField(name);
  field.addToPage(page, { x: 50, y: 600, width: 200, height: 20, font });
  field.setText(ARABIC);
  field.updateAppearances(font);
  return field;
};
const choice = ({ form, page, font }: Tools, kind: 'createDropdown' | 'createOptionList', options = ['English', 'العربية']) => {
  const field = form[kind]('language');
  field.addOptions(options);
  field.addToPage(page, { x: 50, y: 400, width: 200, height: 60, font });
  field.select(options[0]!);
  field.updateAppearances(font);
  return field;
};

/** The fonts fetched ahead when this has been filled in, and those that the file then takes. */
async function fontsFor(bytes: Uint8Array, changes: FieldValues, items: Item[] = []) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const [widgets, written, pages]: [Widget[], WrittenField[], PageInfo[]] = [[], [], []];
  for (let index = 0; index < doc.numPages; index++) pages.push(await readPage(await doc.getPage(index + 1), index, widgets, {}, written));
  const taken = new Set<FontId>();
  const loadFont = async (id: FontId) => {
    taken.add(id);
    return FONTS[id];
  };
  await exportPdf({ bytes, password: null, pages, widgets, changes, items, loadFont, lang: 'en' });
  return { ahead: fetched(writtenTexts({ widgets, redrawn: drawnAnew(written) }, items, changes)), taken: [...taken].sort() };
}

describe('the texts of a form', () => {
  const only = (...ids: FontId[]) => ({ ahead: ids, taken: ids });
  const mark: Item = { id: 'mark', page: 0, kind: 'mark', mark: 'check', x: 100, y: 200, size: 14 };
  const text: Item = { id: 'text', page: 0, kind: 'text', x: 100, y: 200, size: 12, text: ARABIC };

  test('what is typed counts, in a field and on the page', async () => {
    const form = await makeForm(() => {});
    expect(await fontsFor(form, {})).toEqual(only('base'));
    expect(await fontsFor(form, { name: 'Иван' }, [mark])).toEqual(only('base'));
    expect(await fontsFor(form, { name: ARABIC })).toEqual(only('arabic', 'base'));
    expect(await fontsFor(form, {}, [text])).toEqual(only('arabic', 'base'));
  });

  test('what a field had before stays as it is in the file, and needs nothing', async () => {
    const form = await makeForm((tools) => void filledIn(tools));
    expect(await fontsFor(form, { name: 'Ivan' })).toEqual(only('base'));
  });

  test('of a dropdown only the choice counts, of a list all that it shows', async () => {
    const dropdown = await makeForm((tools) => void choice(tools, 'createDropdown'));
    expect(await fontsFor(dropdown, { language: ['English'] })).toEqual(only('base'));
    expect(await fontsFor(dropdown, { language: ['العربية'] })).toEqual(only('arabic', 'base'));
    const list = await makeForm((tools) => void choice(tools, 'createOptionList'));
    expect(await fontsFor(list, { name: 'Ivan' })).toEqual(only('base'));
    expect(await fontsFor(list, { language: ['English'] })).toEqual(only('arabic', 'base'));
  });

  test('what a list holds besides its options counts, for as long as it is chosen', async () => {
    const holding = (tools: Tools) => {
      const { acroField } = choice(tools, 'createOptionList', ['English', 'Deutsch']);
      acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('العربية'));
      acroField.dict.set(PDFName.of('Ff'), PDFNumber.of(1 << 21));
      tools.form.getTextField('name').acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('Ivan'));
    };
    const list = await makeForm(holding);
    expect(await fontsFor(list, { language: ['العربية', 'English'] })).toEqual(only('arabic', 'base'));
    expect(await fontsFor(list, { language: ['English'] })).toEqual(only('base'));
    expect(await fontsFor(await makeForm(holding, true), { name: 'Ivan Petrov' })).toEqual(only('arabic', 'base'));
  });

  test('a list decides as a whole whose shapes its characters take', async () => {
    const list = await makeForm((tools) => void choice(tools, 'createOptionList', ['東京', 'さくら']));
    // By itself, the first one would be taken for Chinese.
    expect(await fontsFor(list, { language: ['さくら'] })).toEqual(only('base', 'jp'));
  });

  test('if the file asks for it, every field is drawn anew as soon as one is changed', async () => {
    const form = await makeForm((tools) => void filledIn(tools), true);
    expect(await fontsFor(form, {}, [mark])).toEqual(only('base'));
    expect(await fontsFor(form, { name: 'Ivan' })).toEqual(only('arabic', 'base'));
    // Unless it is the one that is changed.
    expect(await fontsFor(form, { greeting: 'Hello' })).toEqual(only('base'));
  });

  test('that goes for what cannot be filled in, and for lists', async () => {
    const readOnly = await makeForm((tools) => filledIn(tools).enableReadOnly(), true);
    expect(await fontsFor(readOnly, { name: 'Ivan' })).toEqual(only('arabic', 'base'));
    const hidden = await makeForm((tools) => filledIn(tools).acroField.getWidgets()[0]!.dict.set(PDFName.of('F'), PDFNumber.of(2)), true);
    expect(await fontsFor(hidden, { name: 'Ivan' })).toEqual(only('arabic', 'base'));
    const list = await makeForm((tools) => {
      choice(tools, 'createOptionList');
      tools.form.getTextField('name').acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('Ivan'));
    }, true);
    expect(await fontsFor(list, { name: 'Ivan Petrov' })).toEqual(only('arabic', 'base'));
  });

  test('an option counts by what it shows, not by the value behind it', async () => {
    const add = (tools: Tools) => {
      const { acroField } = choice(tools, 'createDropdown');
      acroField.setOptions([{ value: PDFHexString.fromText('ar'), display: PDFHexString.fromText('العربية') }]);
      acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('ar'));
      tools.form.getTextField('name').acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('Ivan'));
    };
    expect(await fontsFor(await makeForm(add), { language: ['ar'] })).toEqual(only('arabic', 'base'));
    expect(await fontsFor(await makeForm(add, true), { name: 'Ivan Petrov' })).toEqual(only('arabic', 'base'));
  });
});
