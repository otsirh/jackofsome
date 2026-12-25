import { expect, test } from 'vitest';
import { hasToWrap } from '../src/direction.ts';

test.each([
  ['English', 'Rent: 500 EUR\nPaid'],
  ['Bulgarian', 'Наем: 500 лв.'],
  ['Japanese', '家賃：500ユーロ'],
  ['numbers alone', '500 - 300\n(1,000.00 €)'],
  ['an Arabic word further on in a line', 'The word الإيجار means rent\n1. As in "الإيجار"'],
  ['a mark that says so before an Arabic word', '\u200eالإيجار means rent'],
])('a text that is read from the left wraps only on a page that is not: %s', (_, text) => {
  expect(hasToWrap(text, 'ltr')).toBe(false);
  expect(hasToWrap(text, 'rtl')).toBe(true);
});

test.each([
  ['Arabic', 'الإيجار: 500 يورو\nمدفوع'],
  ['Hebrew', 'שכירות: 500 אירו'],
  ['Adlam, whose letters are two characters each', '𞤀𞤁𞤂'],
  ['numbers and quotes before the first letter', '5. "الإيجار"'],
  ['one line of many', `${'Rent\n'.repeat(1000)}الإيجار`],
  ['a mark that says so before an English word', '\u200fPDF، 5 صفحات'],
  ['a word set apart, which the browser skips', '\u2068PDF\u2069 5 صفحات'],
])('a text with a line that is read from the right wraps on every page: %s', (_, text) => {
  expect(hasToWrap(text, 'ltr')).toBe(true);
  expect(hasToWrap(text, 'rtl')).toBe(true);
});

test('the hint in an empty box wraps', () => {
  expect(hasToWrap('', 'ltr')).toBe(true);
});

test('a line of any length can be looked at', () => {
  // An expression that steps over the characters one by one would run out of stack here.
  expect(hasToWrap(`${'5€'.repeat(5_000_000)}الإيجار`, 'ltr')).toBe(true);
});
