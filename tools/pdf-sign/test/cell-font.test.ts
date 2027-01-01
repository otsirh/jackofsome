import { readFileSync } from 'node:fs';
import * as fontkit from '@cantoo/fontkit';
import { expect, test } from 'vitest';
import { cellFont } from '../src/editor/cell-font.ts';
import { lettersIn } from '../src/engine/letters.ts';

/** How wide a letter is in the font that is made here, in ems. */
const WIDTH = 2.5;
const font = fontkit.create(cellFont('Cells', WIDTH)) as unknown as {
  unitsPerEm: number;
  layout(text: string): { glyphs: { id: number; path: { commands: unknown[] } }[]; advanceWidth: number };
};
/** How many cells the letters of a text take in it. */
const cellsOf = (text: string) => Math.round((1000 * font.layout(text).advanceWidth) / font.unitsPerEm / WIDTH) / 1000;

/** The words that `layout.test.ts` has for every script, some with every sign that there is. */
const words = [...readFileSync(new URL('./layout.test.ts', import.meta.url), 'utf8').matchAll(/^ {4}words: '(.*)',$/gm)]
  .flatMap(([, line]) => line!.replace(/\\u([0-9a-f]{4})/g, (_, code) => String.fromCharCode(parseInt(code, 16))).split(' '));

test('the font for what is written into cells counts the letters as the file does, in every script', () => {
  expect(words.length).toBeGreaterThan(200);
  const others = [
    'Николай', 'Nguyễn', 'שלום 123', 'محمد علي', 'سلام', 'न्‍', 'क्\u200cष', 'ശ്\u200dര', 'ශ්රී ශ්\u200dරී', 'க்ஷ ஸ்ரீ க்ர', 'น้ำใจ กำ', 'ນ້ຳ',
    '北京市', '辻󠄀', '\u{20000}a', '한글', 'ｶﾞ', '🇧🇬🇧🇬', '👨\u200d👩\u200d👦👍🏽', '☺✓',
  ];
  for (const word of [...words, ...others]) {
    for (const text of [word, word.normalize('NFD')]) expect.soft(cellsOf(text), `Cells for ${text}`).toBe(lettersIn(text).length);
  }
});

test('nothing is to be seen of a letter in it', () => {
  for (const { path } of font.layout('Ивaн שלום नमस्ते 北京').glyphs) expect(path.commands).toEqual([]);
});
