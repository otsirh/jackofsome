import { expect, test } from 'vitest';
import { outputName, uniqueNames } from '../src/names.ts';
import { formatBytes, formatChange, parseNumber, unitName } from '../src/numbers.ts';

/** Languages put different kinds of space between a number and its unit. */
const plain = (text: string) => text.replace(/\s/g, ' ');

test('the new file keeps its name and takes the extension of its format', () => {
  expect(outputName('IMG_0042.HEIC', 'image/jpeg')).toBe('IMG_0042.jpg');
  expect(outputName('Снимка 1.final.png', 'image/webp')).toBe('Снимка 1.final.webp');
  expect(outputName('scan', 'image/png')).toBe('scan.png');
});

test('files that would overwrite each other in one folder get numbers', () => {
  expect(uniqueNames(['a.jpg', 'b.jpg', 'a.jpg', 'A.JPG', 'a.jpg'])).toEqual(['a.jpg', 'b.jpg', 'a (2).jpg', 'A (3).JPG', 'a (4).jpg']);
  expect(uniqueNames(['a.jpg', 'a.jpg', 'a (2).jpg'])).toEqual(['a.jpg', 'a (2).jpg', 'a (2) (2).jpg']);
  expect(uniqueNames(['scan', 'scan'])).toEqual(['scan', 'scan (2)']);
});

test('sizes are short, in thousands, and written the way the language writes them', () => {
  expect(formatBytes(478_312, 'en')).toBe('478 kB');
  expect(formatBytes(4_520, 'en')).toBe('4.5 kB');
  expect(formatBytes(5_240_000, 'en')).toBe('5.2 MB');
  expect(plain(formatBytes(5_240_000, 'bg'))).toBe('5,2 MB');
  expect(plain(formatBytes(5_240_000, 'fr'))).toBe('5,2 Mo');
  // Arabic and Hindi have digits of their own, but the rest of the site does not use them.
  expect(formatBytes(5_240_000, 'ar')).toMatch(/5[.,٫]2/);
  expect(formatBytes(5_240_000, 'hi')).toMatch(/5\.2/);
});

test('a size never shows a thousand of the smaller unit', () => {
  expect(formatBytes(999_499, 'en')).toBe('999 kB');
  expect(formatBytes(999_500, 'en')).toBe('1 MB');
  expect(formatBytes(9_949, 'en')).toBe('9.9 kB');
  expect(formatBytes(9_950, 'en')).toBe('10 kB');
});

test('units are named as the language names them', () => {
  expect(unitName('mb', 'en')).toBe('MB');
  expect(unitName('kb', 'fr')).toBe('ko');
  expect(unitName('mb', 'ru')).toBe('МБ');
});

test('the change is a signed share of the original', () => {
  expect(formatChange(-0.31, 'en')).toBe('-31%');
  expect(formatChange(1.47, 'en')).toBe('+147%');
  expect(formatChange(0, 'en')).toBe('0%');
});

test('a limit can be typed with a comma or a point', () => {
  expect(parseNumber('2', 'bg')).toBe(2);
  expect(parseNumber(' 1,5 ', 'bg')).toBe(1.5);
  expect(parseNumber('1.5', 'bg')).toBe(1.5);
  expect(parseNumber('1,5', 'en')).toBe(1.5);
  expect(parseNumber('.5', 'en')).toBe(0.5);
  expect(parseNumber('300.', 'en')).toBe(300);
});

test('thousands set apart are read as the language reads them', () => {
  expect(parseNumber('1,500', 'en')).toBe(1500);
  expect(parseNumber('1.500', 'en')).toBe(1.5);
  expect(parseNumber('1.500', 'de')).toBe(1500);
  expect(parseNumber('1,500', 'de')).toBe(1.5);
  expect(parseNumber('1,500', 'bg')).toBe(1.5);
  expect(parseNumber('1 500', 'bg')).toBe(1500);
  expect(parseNumber('1\u00a0500', 'ru')).toBe(1500);
  expect(parseNumber('1’500', 'de')).toBe(1500);
  expect(parseNumber('0.500', 'de')).toBe(0.5);
});

test('a count of pixels has no fraction to confuse with thousands', () => {
  expect(parseNumber('1600', 'bg', true)).toBe(1600);
  expect(parseNumber('1,600', 'bg', true)).toBe(1600);
  expect(parseNumber('1.600', 'en', true)).toBe(1600);
  expect(parseNumber('12 000', 'fr', true)).toBe(12000);
});

test('digits of other scripts are understood', () => {
  expect(parseNumber('٢٫٥', 'ar')).toBe(2.5);
  expect(parseNumber('١٬٥٠٠', 'ar')).toBe(1500);
  expect(parseNumber('۱۲', 'ar')).toBe(12);
  expect(parseNumber('१६००', 'hi', true)).toBe(1600);
  expect(parseNumber('１２００', 'ja', true)).toBe(1200);
  expect(parseNumber('１．５', 'ja')).toBe(1.5);
});

test('what is not a positive number is no limit at all', () => {
  for (const text of ['', '  ', 'abc', '0', '0,0', '-3', '1e3', '2 MB', '1,2,3', '1..5', '٫']) expect(parseNumber(text, 'en')).toBeNull();
});
