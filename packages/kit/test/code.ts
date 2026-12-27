import { globSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';

// For the tests that read the code of the project itself.

export const ROOT = resolve(import.meta.dirname, '../../..');

/** The files that a pattern fits, in order, each by its path from the root of the project. Windows would write these its own way. */
export const filesOf = (pattern: string, exclude: string[] = []) => globSync(pattern, { cwd: ROOT, exclude }).map((file) => file.replaceAll(sep, '/')).sort();

export const read = (file: string) => readFileSync(resolve(ROOT, file), 'utf8');
