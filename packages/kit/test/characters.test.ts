import { describe, expect, test } from 'vitest';
import { alphabetOf, composed, kindOf, lookOf, nameOf } from '../src/characters.ts';
import { LANGS, type Lang } from '../src/i18n.ts';
import type { Texts } from '../src/locales/en.ts';

const everyCharacter = Array.from({ length: 0x110000 }, (_, code) => String.fromCodePoint(code));

describe('two texts that look the same', () => {
  // The odd characters are given by number: nobody could tell them apart here either.
  test.each([
    ['a Cyrillic letter among Latin ones', 'B\u0430nk', 'Bank'],
    ['a Latin letter among Cyrillic ones', 'Б\u0061нка', 'Банка'],
    ['a Greek letter among Latin ones', 'N\u03bfte', 'Note'],
    ['a letter with an accent, of another alphabet', 'caf\u0435\u0301', 'café'],
    ['a zero-width space', 'pass\u200bword', 'password'],
    ['a soft hyphen', 'agree\u00adment', 'agreement'],
    ['a mark that turns the direction', 'Total\u200e: 5', 'Total: 5'],
    ['a byte order mark', '\ufeffTotal', 'Total'],
    ['a space that keeps two words in one row', '10\u00a0kg', '10 kg'],
    ['a tab', 'Total\t5', 'Total 5'],
    ['a space as wide as a Chinese character', '契約\u3000書', '契約 書'],
    ['wide digits and letters', '\uff11\uff12 \uff30\uff24\uff26', '12 PDF'],
    ['narrow Japanese letters, whose mark is a character of its own', '\uff8a\uff9f\uff9d', 'パン'],
    ['two letters drawn as one', 'di\ufb00erent', 'different'],
    ['a hyphen that keeps two words in one row', 'e\u2011mail', 'e-mail'],
    ['the Greek question mark', 'x\u037e', 'x;'],
    ['a sign of physics', '5 \u212a', '5 K'],
    ['a Romanian letter of the old keyboards', '\u015fi', '\u0219i'],
    ['a letter of Persian in an Arabic word', 'ب\u06ccت', 'ب\u064aت'],
    ['a digit of Persian', '\u06f1\u06f2\u06f3', '\u0661\u0662\u0663'],
    ['a Japanese letter in place of a Chinese one', '\u30ed', '\u53e3'],
    ['an apostrophe that is a letter', 'п\u02bcять', 'п\u2019ять'],
    ['a letter in several pieces', 'и\u0306', 'й'],
    ['a syllable in several pieces', '\u1112\u1161\u11ab', '한'],
  ])('%s', (_, odd, plain) => {
    expect(odd).not.toBe(plain);
    expect(lookOf(odd)).toBe(lookOf(plain));
  });

  test('a plain text looks like itself', () => {
    const text = 'Rent: 500 (five hundred) {"a": [1, true]} \\ `x` ~ | ^';
    expect(lookOf(text)).toBe(text);
  });

  test.each([
    ['Latin', 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþßĄąĆćĘęŁłŃńŚśŹźŻż0123456789'],
    ['Romanian', 'aăâbcdefghiîjklmnopqrsștțuvwxyz'],
    ['Turkish', 'abcçdefgğhıijklmnoöprsştuüvyz'],
    ['Cyrillic', 'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюяЄєІіЇїҐґЁёЈјЉљЊњЋћЂђЏџЅѕ'],
    ['Greek', 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρστυφχψωςάέήίόύώϊϋΐΰ'],
    ['Arabic', 'ءآأؤإئابةتثجحخدذرزسشصضطظعغفقكلمنهوىي٠١٢٣٤٥٦٧٨٩'],
    ['Persian', 'آابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهیئ۰۱۲۳۴۵۶۷۸۹'],
    ['Hindi', 'अआइईउऊऋएऐओऔकखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसहािीुूेैोौंँ०१२३४५६७८९'],
    ['Japanese', 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふほまみむめもやゆよらりるれろわをんアイウオカキクケコサシスセソチツテナヌネノヒフヘホマミムメモヤユヨラリルレワヲン'],
  ])('no two letters of one language look the same: %s', (_, letters) => {
    const all = Array.from(letters);
    expect(new Set(all.map(lookOf)).size).toBe(all.length);
  });

  test('raised digits and other signs that mean something else keep their look', () => {
    for (const [one, other] of [['m²', 'm2'], ['½', '1/2'], ['№', 'No'], ['™', 'TM'], ['①', '1'], ['ı', 'i'], ['“', '"'], ['’', "'"], ['г', 'r']]) {
      expect(lookOf(one!)).not.toBe(lookOf(other!));
    }
  });

  test('whatever the character, its look has no other look', () => {
    const others = everyCharacter.filter((character) => lookOf(lookOf(character)) !== lookOf(character));
    expect(others).toEqual([]);
  });
});

describe('the same letter in one piece and in several', () => {
  test.each([
    ['й', 'и\u0306'], ['é', 'e\u0301'], ['ệ', 'e\u0323\u0302'], ['ệ', 'e\u0302\u0323'], ['ά', '\u1f71'], ['が', 'か\u3099'], ['한', '\u1112\u1161\u11ab'], ['क़', '\u0958'],
  ])('%s', (whole, pieces) => {
    expect(pieces).not.toBe(whole);
    expect(composed(`a ${pieces} b`)).toBe(composed(`a ${whole} b`));
  });

  // Unicode has another character for each of these, and puts that in its place when it is asked to put letters together.
  test.each([
    ['the Greek question mark', '\u037e'], ['the sign of kelvin', '\u212a'], ['the sign of ohm', '\u2126'], ['the sign of angstrom', '\u212b'],
    ['a character as Japanese names are written with', '\ufa19'], ['one from outside the first 65536', '\u{2f81a}'], ['a space as wide as the letter M', '\u2001'],
  ])('%s is not taken for another one', (_, character) => {
    expect(character.normalize('NFC')).not.toBe(character);
    expect(composed(`и\u0306 ${character} e\u0301`)).toBe(`й ${character} é`);
  });
});

describe('what a character is', () => {
  test.each([
    ['\t', ' ', 'tab'], ['\u00a0', ' ', 'noBreak'], ['\u202f', ' ', 'noBreak'], ['\u3000', ' ', 'space'], ['\u2009', ' ', 'space'], ['\u2800', ' ', 'space'],
    ['\u200b', '', 'unseen'], ['\u00ad', '', 'unseen'], ['\u200e', '', 'unseen'], ['\ufeff', '', 'unseen'], ['\u2028', '', 'unseen'], ['\u0007', '', 'unseen'], ['\u3164', '', 'unseen'],
    ['\uff11', '1', 'wide'], ['\uff0c', ',', 'wide'], ['\uff71', 'ア', 'narrow'],
    ['\u0430', 'a', 'Cyrl'], ['a', '\u0430', 'Latn'], ['\u03bf', 'o', 'Grek'], ['\u0417', '3', 'Cyrl'], ['\u30ed', '\u53e3', 'Kana'], ['\u53e3', '\u30ed', 'Hani'],
    ['\u2011', '-', 'other'], ['\u212a', 'K', 'other'], ['\ufb01', 'fi', 'other'], ['\ufa19', '\u795e', 'other'], ['\u2010', '\u2011', 'other'],
    [' ', '\u00a0', null], ['1', '\uff11', null], ['-', '\u2011', null], ['K', '\u212a', null], ['3', '\u0417', null], ['ア', '\uff71', null], ['\u795e', '\ufa19', null],
  ])('%j where it could be taken for %j', (character, like, kind) => expect(kindOf(character, like)).toBe(kind));

  test('what is no letter has no alphabet, and a letter has that of its first form', () => {
    expect(['5', '-', '\u0301', '\u200b'].map(alphabetOf)).toEqual([undefined, undefined, undefined, undefined]);
    expect(['\uff21', 'Ω', 'и\u0306'].map(alphabetOf)).toEqual(['Latn', 'Grek', 'Cyrl']);
  });

  test.each(Object.keys(LANGS) as Lang[])('it can be said in every language: %s', async (lang) => {
    const { default: texts } = (await import(`../src/locales/${lang}.ts`)) as { default: Texts };
    const names = (['noBreak', 'space', 'unseen', 'other', 'tab', 'wide', 'narrow', 'Latn', 'Cyrl', 'Grek', 'Armn', 'Hani', 'Hira', 'Kana'] as const)
      .map((kind) => nameOf('\u00a0', kind, lang, texts));
    expect(new Set(names).size).toBe(names.length);
    // A name in the letters of the language and not the code of an alphabet.
    for (const name of names) expect(name).not.toMatch(/^(Latn|Cyrl|Grek|Armn|Hani|Hira|Kana)$/);
    // Only the first four need their number to be looked up by.
    expect(names.map((name) => name.includes('\u2068U+00A0\u2069'))).toEqual(names.map((_, index) => index < 4));
  });
});
