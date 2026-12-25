import { newFileName } from '@jackofsome/kit';
import { expect, test } from 'vitest';
import { named } from '../src/engine/check.ts';

test('the name of the original is judged whole, before anything of it is cut off or cleaned', () => {
  const long = `${'x'.repeat(205)} Maria Petrova.pdf`;
  // The cut leaves enough of her name to know whose the file is, and too little for the search to find it.
  expect(newFileName(long, '-redacted.pdf')).toBe(`${'x'.repeat(205)} Maria Petro-redacted.pdf`);
  for (const name of [long, 'Mar\u202eia Petrova.pdf', 'Maria\r\nPetrova.pdf', 'Maria/Petrova.pdf', 'Contract 12.Maria Petrova']) {
    expect(named(name, ['Maria Petrova']), JSON.stringify(name)).toBe(true);
  }
});
