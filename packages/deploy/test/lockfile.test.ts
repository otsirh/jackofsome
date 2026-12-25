import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';

interface Entry {
  version?: string;
  resolved?: string;
  integrity?: string;
  /** Only there if the package is really called something else. */
  name?: string;
  link?: boolean;
}

const { packages }: { packages: Record<string, Entry> } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../package-lock.json'), 'utf8'));

/**
 * The packages that would not be what they are called. npm installs whatever the address in the lock file leads to, as
 * long as the checksum beside it fits, and `npm audit signatures` does not compare the two either. In a pull request
 * hardly anybody reads these lines.
 */
const impostors = (packages: Record<string, Entry>) =>
  Object.entries(packages).filter(([path, { version, resolved, integrity, name, link }]) => {
    const called = /.*node_modules\/(.+)$/.exec(path)?.[1];
    if (!called || link) return false;
    const address = `https://registry.npmjs.org/${called}/-/${called.split('/').at(-1)}-${version}.tgz`;
    return name !== undefined || resolved !== address || !integrity?.startsWith('sha512-');
  }).map(([path]) => path);

test('every package in the lock file comes from the npm registry, under its own name and with a checksum', () => {
  expect(impostors(packages)).toEqual([]);
});

test.each<[string, Entry]>([
  ['the address of another package', { resolved: 'https://registry.npmjs.org/wrangIer/-/wrangIer-4.177.0.tgz' }],
  ['the address of another registry', { resolved: 'https://registry.example.com/wrangler/-/wrangler-4.177.0.tgz' }],
  ['the address of another version', { version: '4.0.0' }],
  ['another package that takes the name', { name: 'evil', resolved: 'https://registry.npmjs.org/evil/-/evil-1.0.0.tgz', version: '1.0.0' }],
  ['a package without a checksum', { integrity: undefined }],
  ['a checksum that can be forged', { integrity: 'sha1-2jmj7l5rSw0yVb/vlWAYkK/YBwk=' }],
])('%s is found', (_what, change) => {
  const path = 'node_modules/wrangler';
  expect(impostors({ ...packages, [path]: { ...packages[path], ...change } })).toEqual([path]);
});
