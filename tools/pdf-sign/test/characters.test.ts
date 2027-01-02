import { decodePDFRawStream, PDFBool, PDFDict, PDFDocument, PDFName, type PDFRawStream, type PDFTextField } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { linesOnPage } from '../src/editor/place.ts';
import { around, named, plainText, seenWith } from '../src/engine/characters.ts';
import { exportPdf } from '../src/engine/export.ts';
import { marksFont } from '../src/engine/marks.ts';
import { readPage } from '../src/engine/read.ts';
import type { FontId } from '../src/engine/scripts.ts';
import { LINE_HEIGHT } from '../src/engine/text.ts';
import type { FieldValues, Item, PageInfo, TextItem, Widget } from '../src/engine/types.ts';
import { fontBytes } from './font-files.ts';

async function read(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const pages: PageInfo[] = [];
  const widgets: Widget[] = [];
  const values: Record<string, string | string[]> = {};
  for (let index = 0; index < doc.numPages; index++) pages.push(await readPage(await doc.getPage(index + 1), index, widgets, values));
  return { doc, pages, widgets, values };
}

async function run(bytes: Uint8Array, changes: FieldValues, items: Item[] = []) {
  const { pages, widgets } = await read(bytes);
  const loaded: FontId[] = [];
  const loadFont = async (id: FontId) => {
    loaded.push(id);
    return fontBytes(id);
  };
  const result = await exportPdf({ bytes, password: null, pages, widgets, changes, items, loadFont, lang: 'en' });
  return { loaded, ...(await read(result)) };
}

const placed = (text: string, page = 0): TextItem => ({ id: `text on page ${page}`, page, kind: 'text', x: 50, y: 50, size: 10, text });

/** Two pages. On the second there is a text field called "name", with whatever a test does to it. */
async function form(change: (field: PDFTextField) => void = () => {}) {
  const doc = await PDFDocument.create();
  doc.addPage();
  const field = doc.getForm().createTextField('name');
  field.addToPage(doc.addPage(), { x: 50, y: 600, width: 200, height: 60 });
  change(field);
  return doc.save();
}

/**
 * What becomes of a text: how it is drawn on a page, and what a field of several lines holds of it.
 * The value of a field is read as it is, while pdf.js leaves out some of what is drawn and cannot be seen.
 */
async function written(text: string) {
  const { doc, values, loaded } = await run(await form((field) => field.enableMultiline()), { name: text }, [placed(text)]);
  const lines = new Map<number, string>();
  let width = 0;
  for (const part of (await (await doc.getPage(1)).getTextContent()).items) {
    if (!('str' in part) || part.str === '') continue;
    const [, , , , x, y] = part.transform as number[];
    const row = Math.round(y!);
    lines.set(row, (lines.get(row) ?? '') + part.str);
    width = Math.max(width, x! + part.width - 50);
  }
  return { drawn: [...lines.values()].join('\n'), width, value: values.name, loaded };
}
const both = (text: string) => ({ drawn: text, value: text });
/** Every letter is as wide as it is large. */
const roomFor = (text: string) => linesOnPage(placed(text), { width: 595, height: 842 }, (line, size) => line.length * size);

const everyCharacter = Array.from({ length: 0x110000 }, (_, code) => String.fromCodePoint(code));

describe('what comes along with a copied text', () => {
  test.each([
    ['a vertical tab, which is Shift+Enter in Word', '\v'],
    ['a form feed', '\f'],
    ['a line separator', '\u2028'],
    ['a paragraph separator', '\u2029'],
    ['a next line', '\u0085'],
    ['a lone carriage return', '\r'],
    ['a carriage return with a line feed', '\r\n'],
  ])('%s breaks the line, and the room for the text has both lines', async (_, char) => {
    const text = `Sofia${char}Plovdiv`;
    expect(await written(text)).toMatchObject(both('Sofia\nPlovdiv'));
    expect(roomFor(text)).toMatchObject({ width: 70, height: 2 * LINE_HEIGHT * 10 });
  });

  test('a tab is four spaces, and the room for the text has them', async () => {
    expect(await written('Sofia\t25')).toEqual(await written('Sofia    25'));
    expect(roomFor('Sofia\t25').width).toBe(110);
  });

  test.each([
    ['F0B7', '•'], ['F0A7', '▪'], ['F0D8', '➢'], ['F076', '❖'], ['F0FC', '✓'], ['F0FB', '✗'],
    ['F0A8', '☐'], ['F06F', '☐'], ['F0FE', '☑'], ['F0FD', '☒'], ['F0E0', '→'], ['F0E8', '➔'],
  ])("Word's private code %s is the sign that Word shows for it: %s", async (code, sign) => {
    expect(await written(`${String.fromCharCode(Number.parseInt(code, 16))} Sofia`)).toMatchObject(both(`${sign} Sofia`));
  });

  test.each([
    ['a green tick', '✅', '✔'], ['a red cross', '❌', '✘'],
    ['a tick in colour', '✔\ufe0f', '✔'], ['a ticked box in colour', '☑\ufe0f', '☑'], ['an arrow in colour', '➡\ufe0f', '➡'],
  ])('%s from the keyboard of a phone is the plain sign', async (_, picture, sign) => {
    expect(await written(`${picture} Sofia`)).toMatchObject(both(`${sign} Sofia`));
  });

  test.each([
    ['a zero', '\0'], ['a backspace', '\b'], ['an escape', '\u001b'], ['a delete', '\u007f'], ['a control character of the second set', '\u009c'],
    ['a byte order mark', '\ufeff'], ['a zero width space', '\u200b'], ['a word joiner', '\u2060'], ['a soft hyphen', '\u00ad'],
    ['a direction mark', '\u200e'], ['the start of an embedding', '\u202a'], ['a non-joiner', '\u200c'],
    ['a variation selector', '\ufe0f'], ['one for Chinese characters', '\u{e0100}'], ['a tag', '\u{e0061}'],
    ['the place of a picture', '\ufffc'], ['the start of a note', '\ufff9'], ['half a character', '\ud83d'], ['a code that is no character', '\uffff'],
  ])('%s disappears', async (_, char) => {
    expect(await written(`So${char}fia`)).toMatchObject(both('Sofia'));
  });

  test.each([
    ['an empty Braille cell', '\u2800', ' '], ['a space of Ogham', '\u1680', ' '], ["a space of Word's own fonts", '\uf020', ' '],
    // Chromium shows it as wide as a letter, the others show nothing.
    ['an empty Korean letter', '\u3164', '\u3000'],
  ])('%s is a space', async (_, char, space) => {
    expect(await written(`Sofia${char}25`)).toMatchObject({ drawn: 'Sofia 25', value: `Sofia${space}25` });
  });

  test('of all the characters there are, none that cannot be seen stops the file', async () => {
    const unseen = everyCharacter.filter((char) => /[\p{Cc}\p{Cs}\p{Z}\p{DI}\p{NChar}]/u.test(char));
    expect(unseen.length).toBeGreaterThan(6000);
    // Each after a letter: two halves of a character side by side would make a whole one.
    const { value } = await written(unseen.map((char) => `a${char}`).join(''));
    expect(value).toMatch(/^(a[\n\p{Zs}\u115f\u1160]*)+$/u);
    expect((value as string).match(/a/g)).toHaveLength(unseen.length);
  });

  test('whatever takes the place of a character can be written', async () => {
    const all = everyCharacter.filter((char) => char !== '|');
    const others = [...new Set(plainText(all.join('|')).split('|').filter((char, index) => char !== all[index]))].join('a');
    expect(others.length).toBeGreaterThan(50);
    expect((await written(others)).value).toBe(others);
  });

  test('what steers letters stays where there are such letters', async () => {
    // Without the non-joiner two letters of this Persian word join, and it gets shorter.
    const word = await written('می\u200cخواهم');
    expect(word.value).toBe('می\u200cخواهم');
    expect(word.width).toBeGreaterThan((await written('میخواهم')).width + 1);
    // The first character of this Japanese name has more than one form. The selector says which, and takes no room.
    expect(await written('葛\u{e0100}城の')).toMatchObject({ ...both('葛\u{e0100}城の'), width: expect.closeTo(30) });
  });

  test('what turns the direction stays where something is turned', async () => {
    // In an Arabic text a mark can turn a line of other letters: what ends it is on the left.
    expect((await written('شركة\n\u200fAcme!')).drawn).toMatch(/\n!Acme$/);
    // Without such a text, it only came along from the page that the line was copied from.
    expect((await written('\u200fAcme!')).drawn).toBe('Acme!');
  });
});

test('an ordinary text stays as it is, and so does one that has been cleaned already', () => {
  const texts = [
    '  Цена:  25,00 €\u00a0/ бр. – „да“…\n\n№ 5', 'Ångström ½ ™ ﬁ', 'שָׁלוֹם \u200e+359 88', 'می\u200cخواهم', 'नमस्ते क्\u200dष', '葛\u{e0100}城の\u3000山田', '가나 ①',
  ];
  for (const text of texts) expect(plainText(text)).toBe(text);
  const cleaned = plainText(everyCharacter.join(' '));
  // Compared here: told by the test, the difference between two such texts would take minutes.
  expect(plainText(cleaned) === cleaned).toBe(true);
});

test('check marks, crosses, boxes and arrows are written and found, and no font is fetched for them', async () => {
  const signs = '✓✔✕✖✗✘☐☑☒←↑→↓↔↕↖↗↘↙⇐⇑⇒⇓⇔⇕➔➜➡⬅⬆⬇➢➤❖◆•▪■□●○';
  expect(await written(signs)).toMatchObject({ ...both(signs), loaded: ['base'] });
});

test('numbers in circles, stars and other signs are written and found, each in the font that has it', async () => {
  expect(await written('① ❷ Ⅳ ⚖')).toMatchObject({ ...both('① ❷ Ⅳ ⚖'), loaded: ['base', 'symbols'] });
  expect(await written('★ ☎ ⚠ ❤')).toMatchObject({ ...both('★ ☎ ⚠ ❤'), loaded: ['base', 'symbols2'] });
  expect(await written('∅ ∠ ∈ ⟂')).toMatchObject({ ...both('∅ ∠ ∈ ⟂'), loaded: ['base', 'math'] });
  expect(await written('◎合格の①★')).toMatchObject({ ...both('◎合格の①★'), loaded: ['base', 'jp'] });
});

test('every sign of our own has a shape, within its width and the height of a line', () => {
  interface Shape { bbox: { minX: number; minY: number; maxX: number; maxY: number }; advanceWidth: number }
  const font = (fontkit as unknown as {
    create(data: Uint8Array): { characterSet: number[]; ascent: number; descent: number; glyphForCodePoint(code: number): Shape };
  }).create(marksFont());
  expect(font.characterSet.length).toBeGreaterThan(20);
  for (const code of font.characterSet) {
    const { bbox: { minX, minY, maxX, maxY }, advanceWidth } = font.glyphForCodePoint(code);
    const sign = String.fromCodePoint(code);
    expect(Math.min(maxX - minX, maxY - minY), sign).toBeGreaterThan(400);
    expect([minX >= 0, maxX <= advanceWidth, minY >= font.descent, maxY <= font.ascent], sign).toEqual([true, true, true, true]);
  }
});

describe('in a form field', () => {
  test('of one line, a space takes the place of a line break, and one at the end goes', async () => {
    const { values } = await run(await form(), { name: 'Sofia\r\nPlovdiv\vVarna\r\n' });
    expect(values.name).toBe('Sofia Plovdiv Varna');
  });

  test('that counts its characters, what cannot be seen does not count', async () => {
    const { values } = await run(await form((field) => field.setMaxLength(9)), { name: '\u202a+359\t88 1\u202c' });
    expect(values.name).toBe('+359 88 1');
  });
});

describe('the message about what cannot be written', () => {
  const unknownSymbol = (code: string) => `${code} (unknown)`;

  test('has the characters as they are seen, and the code of one that shows nothing of its own', () => {
    const text = '👨\u200d👩\u200d👧 и 🇧🇬, *\u20e3 👍🏽 \uf0c4\u0378 🇧🇬';
    const seen = seenWith(['👨', '\u200d', '👩', '👧', '🇧', '🇬', '\u20e3', '👍', '🏽', '\uf0c4', '\u0378'], text);
    expect(named(seen, unknownSymbol)).toBe('👨\u200d👩\u200d👧 🇧🇬 *\u20e3 👍🏽 \u2068U+F0C4\u2069 (unknown) \u2068U+0378\u2069 (unknown)');
  });

  test('has no more than ten of them', () => {
    const many = Array.from({ length: 11 }, (_, index) => String.fromCodePoint(0x1f600 + index));
    expect(named(many.slice(0, 10), unknownSymbol)).toBe(many.slice(0, 10).join(' '));
    expect(named(many, unknownSymbol)).toBe(`${many.slice(0, 10).join(' ')} …`);
  });

  test('has the words around the first one, on one line, and no character cut in two', () => {
    expect(around('*\u20e3', 'Да *\u20e3\nНе')).toBe('\u2068Да *\u20e3 Не\u2069');
    const flags = '🇧🇬'.repeat(16);
    expect(around('😀', `${flags}😀${flags}`)).toBe(`\u2068…${flags.slice(4)}😀${flags.slice(4)}…\u2069`);
  });
});

describe('what cannot be written is reported as it is seen, with its place', () => {
  test('on a page', async () => {
    await expect(run(await form(), {}, [placed('Да'), placed('Да\v😀 🇧🇬 Не', 1)])).rejects.toMatchObject({
      characters: ['😀', '🇧🇬'], where: { page: 1, id: 'text on page 1', text: 'Да\n😀 🇧🇬 Не' },
    });
  });

  test('in a form field', async () => {
    const bytes = await form();
    const [widget] = (await read(bytes)).widgets;
    await expect(run(bytes, { name: 'Да \uf0c4 👍🏽 1\ufe0f\u20e3' })).rejects.toMatchObject({
      characters: ['\uf0c4', '👍🏽', '1\u20e3'], where: { page: 1, id: widget!.id, text: 'Да \uf0c4 👍🏽 1\u20e3' },
    });
  });

  describe('and so is a word that the library for fonts gives up on, because trying again does not help', () => {
    interface Library { create(data: Uint8Array): { layout(text: string, ...options: unknown[]): unknown } }
    const givesUpOn = (part: RegExp) => {
      const library = fontkit as unknown as Library;
      const create = library.create.bind(library);
      vi.spyOn(library, 'create').mockImplementation((data) => {
        const font = create(data);
        const layout = font.layout.bind(font);
        font.layout = (text, ...options) => {
          if (part.test(text)) throw new TypeError('Cannot read properties of undefined');
          return layout(text, ...options);
        };
        return font;
      });
    };
    afterEach(() => void vi.restoreAllMocks());

    test('on a page', async () => {
      givesUpOn(/ж/);
      await expect(run(await form(), {}, [placed('Да'), placed('Мъже и жени\nМоже би', 1)])).rejects.toMatchObject({
        characters: ['Мъже', 'жени', 'Може'], where: { page: 1, id: 'text on page 1', text: 'Мъже и жени\nМоже би' },
      });
    });

    test('in a form field', async () => {
      givesUpOn(/ж/);
      const bytes = await form();
      const [widget] = (await read(bytes)).widgets;
      await expect(run(bytes, { name: 'Да, може' })).rejects.toMatchObject({
        characters: ['може'], where: { page: 1, id: widget!.id, text: 'Да, може' },
      });
    });

    test('with the whole line, if none of its words is to blame alone', async () => {
      givesUpOn(/а б/);
      await expect(run(await form(), {}, [placed('Не\nМожеха би')])).rejects.toMatchObject({ characters: ['Можеха би'] });
    });
  });
});

/** The fonts that the letters of these are in, once both are in the file. */
async function fontsOf(file: Uint8Array, changes: FieldValues, items: Item[] = []): Promise<string[]> {
  const { pages, widgets } = await read(file);
  const made = await PDFDocument.load(await exportPdf({ bytes: file, password: null, pages, widgets, changes, items, loadFont: async (id) => fontBytes(id), lang: 'bg' }));
  return made.context.enumerateIndirectObjects().flatMap(([, object]) => {
    const font = object instanceof PDFDict ? object.lookup(PDFName.of('FontFile2')) : undefined;
    return font ? [Buffer.from(decodePDFRawStream(font as PDFRawStream).decode()).toString('base64')] : [];
  });
}

describe('the font does not say in which order its letters were written', () => {
  // The same letters, written by two persons with other names.
  const names = ['Мартин Желев', 'Желев Мартин'];
  const long = (letter: string) => `ب${letter.repeat(60)}`;
  test.each<[string, string[], (name: string) => Promise<string[]>]>([
    ['on a page', names, async (name) => fontsOf(await form(), {}, [placed(name), placed('Опит, Езици', 1)])],
    ['in a field', names, async (name) => fontsOf(await form(), { name })],
    // There each letter stands alone, in another shape than in a word.
    ['in a field with a cell for each letter', ['علي', 'ليع'], async (name) => fontsOf(await form((field) => {
      field.setMaxLength(8);
      field.enableCombing();
    }), { name })],
    // Where a long word goes on in the next line, its letters get shapes that they have nowhere else.
    ['in a field of several lines', [`${long('ع')}\n${long('ل')}`, `${long('ل')}\n${long('ع')}`],
      async (name) => fontsOf(await form((field) => {
        field.enableMultiline();
        field.setFontSize(20);
      }), { name })],
    ['in a menu', names, async (name) => {
      const doc = await PDFDocument.create();
      const menu = doc.getForm().createDropdown('menu');
      menu.addOptions(names.map((option) => option.toUpperCase()));
      menu.addToPage(doc.addPage(), { x: 50, y: 600, width: 200, height: 20 });
      return fontsOf(await doc.save({ updateFieldAppearances: false }), { menu: [name.toUpperCase()] });
    }],
    // A form can ask for all of its fields to be drawn anew.
    ['in a field that was filled in before', names, async (name) => {
      const doc = await PDFDocument.create();
      const page = doc.addPage();
      const fields = ['name', 'year'].map((id, index) => {
        const field = doc.getForm().createTextField(id);
        field.addToPage(page, { x: 50, y: 600 - 50 * index, width: 200, height: 20 });
        return field;
      });
      fields[0]!.setText(name);
      doc.getForm().acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True);
      return fontsOf(await doc.save({ updateFieldAppearances: false }), { year: '2027' });
    }],
  ])('%s', async (_, [one, other], fontsWith) => {
    const fonts = await fontsWith(one!);
    expect(fonts.length).toBeGreaterThan(0);
    expect(await fontsWith(other!)).toEqual(fonts);
  });
});
