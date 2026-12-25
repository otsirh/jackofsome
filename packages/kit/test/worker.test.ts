import { resolveObjectURL } from 'node:buffer';
import { afterEach, expect, test, vi } from 'vitest';
import { underPagePolicy } from '../src/worker.ts';

afterEach(() => void vi.unstubAllGlobals());

test('a worker starts from a script that imports it by its full address', async () => {
  vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/pdf-sign' });
  const starter = underPagePolicy('/assets/reader-abc.js');
  expect(starter).toMatch(/^blob:/);
  // A script made in the page has no address of its own, so a shorter one would lead nowhere.
  expect(await resolveObjectURL(starter)!.text()).toBe('import "https://jackofsome.example/assets/reader-abc.js";');
});

test('a worker gets the same script every time it starts', () => {
  vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
  expect(underPagePolicy('/assets/one.js')).toBe(underPagePolicy('/assets/one.js'));
  expect(underPagePolicy('/assets/two.js')).not.toBe(underPagePolicy('/assets/one.js'));
});
