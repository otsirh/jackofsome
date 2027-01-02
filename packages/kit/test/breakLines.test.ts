import { afterEach, describe, expect, test, vi } from 'vitest';
import { breakLines } from '../src/breakLines.ts';

/** Every letter is as wide as any other, whatever accents it has. So a width is a number of letters. */
const letters = (text: string) => [...new Intl.Segmenter().segment(text)].length;
const lines = (text: string, width: number) => [...breakLines(text, width, letters)];

/** Each has the line breaks where a browser makes them, if so many letters have room on a line. */
const examples: [what: string, room: number, lines: string][] = [
  ['nothing', 5, ''],
  ['a line that has room', 11, 'one two'],
  ['words', 7, 'one two |three |four'],
  ['words that just have room', 3, 'one |two'],

  ['a space at the end of a line, which takes no room', 3, 'one |two |six'],
  ['many of them', 3, 'one     |two'],
  ['spaces at the start, which do', 6, '   one |two'],
  ['nothing but spaces', 2, '     '],
  ['a space that holds together', 6, 'about |10\u00a0kg'],
  ['a wide space', 3, 'one\u3000|two'],
  ['a wide space before a sign that no line starts with', 3, '山|田\u3000、|中|“\u3000”'],
  ['thin spaces, which take room', 5, 'a\u2009|one\u2009|two'],
  ['a thin space after a plain one', 6, 'one ab |\u2009cd'],
  ['a thin space before a sign that no line starts with', 6, 'one |a\u2009!'],
  ['a thin space before a unit', 5, 'x 10\u2009|%'],

  ['line breaks of the text', 9, 'one\ntwo'],
  ['empty lines', 9, '\none\n\ntwo\n'],
  ['line breaks of both kinds', 7, 'one two |three\nfour'],

  ['hyphens', 10, 'Stratford-|upon-Avon'],
  ['a number with hyphens', 5, 'BG80-|1234-|5678'],
  ['a minus', 4, 'to |-15'],
  ['dashes', 8, 'Sofia–|Varna |Sofia‒|Varna |Sofia—|Varna'],
  ['a dash between spaces', 7, 'Sofia – |Varna'],
  ['a question mark in an address', 9, 'site.com?|page=1'],
  ['brackets', 5, 'a (b) |(c)|(d)'],
  ['quotation marks', 9, 'the “old |one” or |„new“ one'],
  ['punctuation', 5, 'a, b, |c... |d; e: |f.'],
  ['an accent in place of an apostrophe', 4, 'don|´t |be'],

  ['a word longer than a line', 5, 'Donau|dampf|schif|f'],
  ['what comes before it, and after', 5, 'an |abcde|fghij|kl on |we go'],
  ['an e-mail address', 8, 'to |ivan.pet|rov@exam|ple.com |now'],
  ['a line that has room for no letter at all', 0, 'a|b|c'],

  ['Cyrillic', 9, 'Казах, че |ще дойда'],
  ['a slash after a letter outside ASCII', 5, 'това/|онова'],
  ['a sign that belongs to the number after it', 5, 'ул.|№15/|№16'],
  ['Greek', 8, 'Αθήνα |και Κως'],
  ['Turkish and Vietnamese', 7, 'İçişler|i Tiếng |Việt'],
  ['Arabic', 9, 'مرحبا بك |في الموقع'],
  ['Hebrew', 7, 'שלום לך |ידידי'],
  ['the hyphen of Hebrew', 5, 'בית־|ספר'],
  ['Urdu', 5, 'کیا۔|آپ'],
  ['Hindi', 5, 'नमस्ते |दुनिया'],

  ['Chinese', 4, '一二三四|五六'],
  ['a full stop, which no line starts with', 4, '一二三|四。五六'],
  ['brackets in Chinese', 4, '一二三|（四）五'],
  ['Chinese next to Latin letters', 4, '一二|abcd|三四'],
  ['a unit after a number, and a sign before it', 3, '共|10%|中文|￥10'],
  ['the long dash of Chinese', 4, '一二三|——四五'],
  ['quotation marks in Chinese', 5, '一二三|“四”五'],
  ['Japanese, with its small letters and long vowels', 3, 'コン|ピュー|ター'],
  ['Korean', 4, '안녕하세|요'],
  ['Korean and Japanese from the name of a file on a Mac, where the letters are in parts', 4, '안녕하세|요 がぎ|ぐ'.normalize('NFD')],

  ['accents of their own', 3, 'a\u0301b\u0301c\u0301|d\u0301'],
  ['emoji', 3, '😀😀😀|😀'],
  ['emoji that are older', 6, 'oh yes|❤️☀️☕☺⌚✈️|❤️'],
  ['a family, a hand of some color and a flag', 1, '👨‍👩‍👧|👍🏽|🇧🇬'],
  ['Thai, between words', 11, 'ภาษาไทยเป็น|ภาษาราชการ'],
];

describe('a text goes on in the next line where browsers break it', () => {
  test.each(examples)('%s', (_, room, shown) => {
    // A line does not keep the spaces that hang over its end, except where the text itself ends it.
    const expected = shown.split('\n').flatMap((paragraph) =>
      paragraph.split('|').map((line, index, all) => (index === all.length - 1 ? line : line.replace(/[ \u3000]+$/, ''))));
    expect(lines(shown.replaceAll('|', ''), room)).toEqual(expected);
  });

  test('no line is wider than the room, and no letter is lost or taken apart', () => {
    const words = ['на', 'Санкт-Петербург', 'http://example.com/a/b?c=d', '（注）', '漢字かな', '한국어', 'e\u0301te\u0301', '👩‍🚀', 'ภาษาไทย', 'سلام', '12,50', '—', '  '];
    let seed = 1;
    const dice = (below: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 16) % below;
    for (let round = 0; round < 500; round++) {
      const text = Array.from({ length: 1 + dice(12) }, () => words[dice(words.length)]).join(dice(3) ? ' ' : '');
      const room = 1 + dice(20);
      const found = lines(text, room);
      expect(found.join('').replaceAll(' ', ''), text).toBe(text.replaceAll(' ', ''));
      for (const line of found) expect(letters(line.trimEnd()), `${text} in ${room}`).toBeLessThanOrEqual(room);
      expect(found.reduce((sum, line) => sum + letters(line.replaceAll(' ', '')), 0), text).toBe(letters(text.replaceAll(' ', '')));
    }
  });
});

describe('not all browsers end a line in the same place, and this one is asked how it does it', () => {
  /** Of the texts that a browser is asked about, those that go on in a second line there. */
  const broken = { Chromium: ['ナー'], Firefox: ['a/a', 'ж/a'], Safari: ['ж/a', '一“a', '一二\u3000'] };
  afterEach(() => vi.unstubAllGlobals());
  test.each<[what: string, browser: keyof typeof broken, room: number, elsewhere: string, here: string]>([
    ['a number with hyphens', 'Firefox', 16, 'Tel. +359-888-|123-456', 'Tel. |+359-888-123-456'],
    ['a date', 'Firefox', 10, 'on 2026-|12-26', 'on |2026-12-26'],
    ['a word with a number', 'Firefox', 11, 'from COVID-|19', 'from |COVID-19'],
    ['a slash', 'Firefox', 9, 'this |and/or |that', 'this and/|or that'],
    ['a hyphen after Hebrew', 'Firefox', 9, 'של בית-|ספר', 'של |בית-ספר'],
    ['its own hyphen after Hebrew', 'Firefox', 9, 'של בית־|ספר', 'של |בית־ספר'],
    ['quotation marks in Chinese', 'Firefox', 5, '一二三|“四”五', '一二|三“四”五'],
    ['plus signs', 'Firefox', 8, 'class |A++', 'class A+|+'],
    ['a bracket after a unit', 'Firefox', 9, 'from 20%|(net)', 'from |20%(net)'],
    ['a sign after a slash', 'Firefox', 11, 'see |/@name/#top', 'see /@name/|#top'],
    ['quotation marks between Chinese and Latin letters', 'Safari', 5, '一二|三“ab”|四', '一二三|“ab”四'],
    ['a slash between two alphabets', 'Safari', 11, 'гр. |София/Sofia', 'гр. София/|Sofia'],
    ['a slash between Latin letters', 'Safari', 9, 'this |and/or |that', 'this |and/or |that'],
    ['a wide space', 'Safari', 3, '山田翔\u3000|様', '山田|翔\u3000様'],
    ['a small letter of Japanese', 'Chromium', 3, 'カタ|ナー', 'カタナ|ー'],
  ])('%s in %s', async (_, browser, room, elsewhere, here) => {
    const text = here.replaceAll('|', '');
    const shown = (all: Iterable<string>) => [...all].join('|');
    const expected = (line: string) => line.replaceAll(/[ \u3000]\|/g, '|');
    expect(shown(lines(text, room))).toBe(expected(elsewhere));

    const box = { style: {}, textContent: '', getBoundingClientRect: () => ({ height: broken[browser].includes(box.textContent) ? 20 : 10 }), remove: () => {} };
    vi.stubGlobal('document', { documentElement: { lang: 'en' }, createElement: () => box, body: { append: () => {} } });
    vi.resetModules();
    const { breakLines } = await import('../src/breakLines.ts');
    expect(shown(breakLines(text, room, letters))).toBe(expected(here));
  });
});

test('letters that move closer together are measured together', () => {
  // As in real fonts: "AV" is narrower than "A" and "V" are.
  const kerned = (text: string) => text.length - 0.5 * (text.match(/AV/g)?.length ?? 0);
  expect([...breakLines('AVAVAV AV', 5, kerned)]).toEqual(['AVAVAV', 'AV']);
  expect([...breakLines('AVAVAVAV', 5, kerned)]).toEqual(['AVAVAV', 'AV']);
});

describe('in a browser that cannot tell letters and words', () => {
  afterEach(() => vi.unstubAllGlobals());
  test('an accent and an emoji still stay whole, and Thai is broken between letters', () => {
    vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined });
    const count = (text: string) => text.match(/\p{RI}{2}|\p{L}\p{M}*|\p{Extended_Pictographic}\p{Emoji_Modifier}?(\u200d\p{Extended_Pictographic})*/gu)?.length ?? 0;
    expect([...breakLines('a\u0301b\u0301c\u0301', 2, count)]).toEqual(['a\u0301b\u0301', 'c\u0301']);
    expect([...breakLines('👨‍👩‍👧👍🏽🇧🇬', 1, count)]).toEqual(['👨‍👩‍👧', '👍🏽', '🇧🇬']);
    expect([...breakLines('ที่นี่', 1, count)]).toEqual(['ที่', 'นี่']);
  });
});

test('the lines of a long text are found while a person types, also if it is one long word', () => {
  // A slow way would take minutes. A line is asked for only when the one before has been taken, so a small box is quick as well.
  const sentence = 'Съгласно чл. 5, ал. 2 от Закона за нормативните актове. ';
  const count = (line: string) => line.length;
  expect([...breakLines(sentence.repeat(20_000), 80, count)].length).toBeGreaterThan(10_000);
  expect([...breakLines('0123456789'.repeat(20_000), 80, count)]).toHaveLength(2_500);
  const [first] = breakLines(sentence.repeat(20_000), 80, count);
  expect(first).toBe('Съгласно чл. 5, ал. 2 от Закона за нормативните актове. Съгласно чл. 5, ал. 2 от');
});

test('a great many spaces in a row hold nobody up', () => {
  const gap = ' '.repeat(20_000);
  const start = performance.now();
  expect([...breakLines(`one${gap}two`, 80, (line) => line.length)].map((line) => line.trim())).toEqual(['one', 'two']);
  expect(performance.now() - start).toBeLessThan(1000);
});
