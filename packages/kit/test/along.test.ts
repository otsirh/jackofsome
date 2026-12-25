import { globSync, readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import type { Messages } from '../src/i18n.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
/** The site itself, the packages and the tools, as far as they have texts. */
const folders = globSync('{apps,packages,tools}/*/src/messages.ts', { cwd: ROOT }).map((file) => dirname(dirname(file))).sort();
const packages = folders.filter((folder) => folder.startsWith('packages/'));

const read = (file: string) => readFileSync(file, 'utf8');
const sources = (folder: string) => globSync(`${folder}/src/**/*.{ts,tsx}`, { cwd: ROOT }).map((file) => resolve(ROOT, file));

/** Whether a file shows texts, by itself or with another file of its package. */
function talks(file: string, seen = new Set<string>()): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  const source = read(file);
  return /\buseMessages\(/.test(source) || [...source.matchAll(/ from '(\.[^'?]+)'/g)].some(([, path]) => talks(resolve(dirname(file), path!), seen));
}

/** What a package hands out that shows texts, such as a dialog, by the name of the package. */
const talking = new Map(packages.map((folder) => [
  basename(folder),
  sources(folder).filter((file) => talks(file)).flatMap((file) => [...read(file).matchAll(/^export (?:const|function) (\w+)/gm)].map(([, name]) => name!)),
]));

/** The packages whose texts are shown in a folder, by itself or with something of theirs. */
function shownIn(folder: string): string[] {
  const names = sources(folder).map(read).flatMap((source) =>
    [...source.matchAll(/^import \{([^}]+)\} from '@jackofsome\/([\w-]+)'/gm)]
      .filter(([, parts, name]) => parts!.match(/\w+/g)!.some((part) => talking.get(name!)?.includes(part) || source.includes(`useMessages(${part})`)))
      .map(([, , name]) => name!));
  return [...new Set(names)].sort();
}

const messagesOf = async (folder: string) => Object.values<Messages<unknown>>(await import(resolve(ROOT, folder, 'src/messages.ts')))[0]!;

afterEach(() => void vi.restoreAllMocks());

test('what shows texts is told from what does not', () => {
  expect(talking.get('pdf')).toContain('PasswordDialog');
  expect(talking.get('kit')).toContain('TextPane');
  expect(talking.get('kit')).not.toContain('Dialog');
});

// Fetched only once a dialog opens, they would take the tool off the screen until they are here, and for good if they do not come.
test.each(folders)('%s fetches the texts of every package that it shows something of along with its own', async (folder) => {
  const fetched: string[] = [];
  for (const other of packages.filter((other) => other !== folder)) {
    vi.spyOn(await messagesOf(other), 'get').mockImplementation(async () => fetched.push(basename(other)));
  }
  await (await messagesOf(folder)).get('en');
  expect(fetched.sort()).toEqual(shownIn(folder));
});
