import { expect, test } from 'vitest';
import { today } from '../src/editor/today.ts';

test('dates follow the language and the country', () => {
  const day = new Date(2026, 0, 5);
  const format = (lang: string, ...preferred: string[]) => today(lang, day, preferred);
  expect(format('bg')).toBe('05.01.2026');
  expect(format('de')).toBe('05.01.2026');
  expect(format('en')).toBe('05/01/2026');
  expect(format('en', 'bg-BG', 'en-US')).toBe('01/05/2026');
  expect(format('ja')).toBe('2026/01/05');
  for (const lang of ['ar', 'hi', 'ko', 'zh', 'el']) expect(format(lang)).toMatch(/^[\d ./-]+$/);
});
