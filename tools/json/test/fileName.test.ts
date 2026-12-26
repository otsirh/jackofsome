import { expect, test } from 'vitest';
import { fileName } from '../src/fileName.ts';

test('a file keeps its name, and one with another ending gets that of JSON', () => {
  for (const [before, after] of Object.entries({
    'report.json': 'report.json',
    'REPORT.JSON': 'REPORT.JSON',
    'rent 1.5.json': 'rent 1.5.json',
    'данни.json': 'данни.json',
    'report.txt': 'report.json',
    'tour.geojson': 'tour.json',
    'report.json.txt': 'report.json',
    'report': 'report.json',
  })) expect(fileName(new File([], before)), before).toBe(after);
  expect(fileName(), 'a text that was typed').toBe('data.json');
});
