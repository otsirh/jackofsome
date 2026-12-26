import { expect, test } from 'vitest';
import { outputName } from '../src/names.ts';

test('the new file keeps its name and takes the extension of its format', () => {
  expect(outputName('IMG_0042.HEIC', 'image/jpeg')).toBe('IMG_0042.jpg');
  expect(outputName('Снимка 1.final.png', 'image/webp')).toBe('Снимка 1.final.webp');
  expect(outputName('scan', 'image/png')).toBe('scan.png');
});
