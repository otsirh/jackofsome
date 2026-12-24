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
