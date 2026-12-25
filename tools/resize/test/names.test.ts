import { expect, test } from 'vitest';
import { outputName, uniqueNames } from '../src/names.ts';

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

test('long names that are cut to the same one get numbers within the same limit', () => {
  // A thousand of them, because the last must not take longer to find than the first.
  const names = uniqueNames(Array.from({ length: 1000 }, (_, index) => outputName(`${'Снимка от морето '.repeat(10)}${index}.HEIC`, 'image/jpeg')));
  expect(new Set(names).size).toBe(1000);
  expect(names[999]).toMatch(/^Снимка от морето .+ \(1000\)\.jpg$/);
  for (const name of names) expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(230);
});

test('files that macOS or Windows would take for the same one get numbers', () => {
  const pairs = [
    ['й.jpg'.normalize('NFC'), 'й.jpg'.normalize('NFD')], // One letter, or a letter and its accent.
    ['ΟΔΟΣ.jpg', 'οδος.jpg'], ['STRASSE.jpg', 'straße.jpg'], ['STRAẞE.jpg', 'straße.jpg'],
  ] as const;
  for (const [first, second] of pairs) expect(uniqueNames([first, second])).toEqual([first, second.replace('.', ' (2).')]);
});
