import { globSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

/** Every tool that there is, by the name of its folder, which is its address too. For tests that go through all of them. */
export const TOOLS: string[] = globSync('tools/*/manifest.ts', { cwd: resolve(import.meta.dirname, '../../..') })
  .map((path) => basename(dirname(path)))
  .toSorted();
