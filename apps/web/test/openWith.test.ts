import { EXTENSION_TYPES } from '@jackofsome/kit';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { tools } from '../src/registry.ts';

test('the installed site is offered under "Open with" for all that its tools open, and for nothing else', () => {
  const manifest = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));
  const types = new Set(tools.flatMap(({ accepts, acceptsMany = [] }) => [...accepts, ...acceptsMany]));
  const accept: Record<string, string[]> = {};
  for (const type of types) {
    accept[type] = Object.keys(EXTENSION_TYPES).filter((extension) => EXTENSION_TYPES[extension] === type).map((extension) => `.${extension}`);
  }
  expect(manifest.file_handlers).toEqual([{ action: '.', accept }]);
});
