import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, test, vi } from 'vitest';
import { charactersOf } from '../src/engine/truetype.ts';

vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({}) }) });
const { fontsFor, inLettersOf, SIGNATURE_FONTS } = await import('../src/fonts.ts');
const [MARCK, CAVEAT] = SIGNATURE_FONTS;

const charactersIn = (file: string) => charactersOf(new Uint8Array(readFileSync(createRequire(import.meta.url).resolve(`@expo-google-fonts/${file}`))));
const HAS = {
  [MARCK]: charactersIn('marck-script/400Regular/MarckScript_400Regular.ttf'),
  [CAVEAT]: charactersIn('caveat/400Regular/Caveat_400Regular.ttf'),
};
/** Those that the font would have to borrow from another typeface. */
const borrowed = (font: (typeof SIGNATURE_FONTS)[number], text: string) =>
  [...inLettersOf(font, text)].filter((letter) => !HAS[font].has(letter.codePointAt(0)!)).join('');
/** With the capitals, and with "ß" and "İ" as they are. */
const both = (letters: string) => [...letters].map((letter) => letter + (letter.toUpperCase().length === 1 ? letter.toUpperCase() : '')).join('');

describe('every letter of a name is written in one typeface', () => {
  test.each(Object.entries({
    Bulgarian: 'абвгдежзийклмнопрстуфхцчшщъьюя', German: 'abcdefghijklmnopqrstuvwxyzäöüßẞ', Spanish: 'áéíñóúü', French: 'àâæçéèêëîïôœùûüÿ’', Italian: 'àèéìîòóù',
    Polish: 'ąćęłńóśźż', Portuguese: 'áâãàçéêíóôõúü', Romanian: 'ăâîșțşţ', Russian: 'ёыэ', Turkish: 'çğıöşüİâî', Ukrainian: 'ґєіїʼ’',
    Czech: 'áčďéěíňóřšťúůýž', Slovak: 'áäčďéíĺľňóôŕšťúýž', Hungarian: 'áéíóöőúüű', Croatian: 'čćđšž', Serbian: 'ђјљњћџ', Belarusian: 'ўіё', Lithuanian: 'ąčęėįšųūž',
    Latvian: 'āčēģīķļņšūž', Estonian: 'äõöüšž', Danish: 'æøå', Icelandic: 'áðéíóúýþæö', Maltese: 'ċġħżàèìòù', Welsh: 'âêîôûŵŷẅÿẁỳẃ', Dutch: 'ëïĳĲ', Catalan: 'çŀ·', Esperanto: 'ĉĝĥĵŝŭ',
    Uzbek: 'ʻʼ',
  }))('%s', (_, letters) => {
    for (const font of SIGNATURE_FONTS) expect(borrowed(font, both(letters)), font).toBe('');
    expect(fontsFor(both(letters))).toEqual(SIGNATURE_FONTS);
  });

  // The first font lacks some of these, and the name is not put together from two.
  test.each(Object.entries({
    Azerbaijani: 'Əliyev', Kazakh: 'Нұрсұлтан Әбішұлы', Kyrgyz: 'Өмүрбек', Tatar: 'Җәмилә', Mongolian: 'Бүжинлхам', Sami: 'Áŋŋel', Macedonian: 'Ѐвгения',
  }))('%s, in the one font that has it', (_, name) => {
    expect(borrowed(MARCK, name)).not.toBe('');
    expect(borrowed(CAVEAT, name)).toBe('');
    expect(fontsFor(name)).toEqual([CAVEAT]);
  });
});

test('a letter that came in two parts is the one letter that the fonts have', () => {
  expect(inLettersOf(CAVEAT, 'Andre\u0301 Țepeș'.normalize('NFD'))).toBe('André Țepeș');
  expect(fontsFor('Andre\u0301')).toEqual(SIGNATURE_FONTS);
});

test('where the device has to help out with either font, both can be chosen', () => {
  for (const name of ['Μαρία', '直子', 'مريم', 'Nguyễn', '']) expect(fontsFor(name), name).toEqual(SIGNATURE_FONTS);
});

test('no more is said of a font than it has', () => {
  const all = Array.from({ length: 0x2100 }, (_, code) => String.fromCodePoint(code));
  // Only the second font has this letter, and it has all that the first has.
  const inSecond = all.filter((letter) => fontsFor(`${letter}ə`).length === 1);
  const inFirst = inSecond.filter((letter) => fontsFor(letter).includes(MARCK));
  for (const [font, said] of [[MARCK, inFirst], [CAVEAT, inSecond]] as const) {
    expect(said.length, font).toBeGreaterThan(300);
    expect(said.filter((letter) => borrowed(font, letter)), font).toEqual([]);
  }
});
