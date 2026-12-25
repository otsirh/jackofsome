import { PDFBool, PDFDocument, PDFHexString, PDFName, PDFNumber, type PDFFont, type PDFForm, type PDFPage } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test } from 'vitest';
import { exportPdf } from '../src/engine/export.ts';
import { missingFonts, writtenTexts } from '../src/engine/needed.ts';
import { drawnAnew, readPage } from '../src/engine/read.ts';
import { inRange, type FontId } from '../src/engine/scripts.ts';
import { charactersOf } from '../src/engine/truetype.ts';
import type { FieldValues, Item, PageInfo, Widget, WrittenField } from '../src/engine/types.ts';
import { TextWriter } from '../src/engine/writer.ts';

const require = createRequire(import.meta.url);
const file = (path: string) => new Uint8Array(readFileSync(require.resolve(`@expo-google-fonts/${path}_400Regular.ttf`)));
const FONTS: Record<FontId, Uint8Array> = {
  base: file('arimo/400Regular/Arimo'),
  arabic: file('noto-sans-arabic/400Regular/NotoSansArabic'),
  devanagari: file('noto-sans-devanagari/400Regular/NotoSansDevanagari'),
  sc: file('noto-sans-sc/400Regular/NotoSansSC'),
  jp: file('noto-sans-jp/400Regular/NotoSansJP'),
  kr: file('noto-sans-kr/400Regular/NotoSansKR'),
};
const OTHERS = (Object.keys(FONTS) as FontId[]).filter((id) => id !== 'base');
/** The characters of a font, as the library reads them that writes the file. */
const known = (id: FontId): number[] =>
  (fontkit as unknown as { create(data: Uint8Array): { characterSet: number[] } }).create(FONTS[id]).characterSet;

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
    await writer.prepare(texts);
    expect(taken.sort()).toEqual(expected);
    expect(fetched(texts, lang)).toEqual(expected);
  });

  // Whether such a character needs another font is decided without waiting for the base one.
  test('the base font has nothing of what the others are for', () => {
    expect(known('base').filter((code) => OTHERS.some((id) => inRange(id, code)))).toEqual([]);
  });

  test.each(OTHERS)('the characters of a font are told as the library tells them that writes the file: %s', (id) => {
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
