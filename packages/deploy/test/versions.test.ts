import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../../..');

// Dependabot raises a version only where it is installed from. If another package asked for the old one and no other to be
// there beside it, npm would install nothing at all, and the proposal could not even be tested.
test('no package wants to have another one beside it in just one version', () => {
  const wanted = globSync('{apps,packages,tools}/*/package.json', { cwd: ROOT }).flatMap((file) => {
    const { name, peerDependencies = {} } = JSON.parse(readFileSync(resolve(ROOT, file), 'utf8')) as { name: string; peerDependencies?: Record<string, string> };
    return Object.entries(peerDependencies).map(([other, version]) => ({ name, other, version }));
  });
  expect(wanted).toContainEqual({ name: '@jackofsome/e2e', other: '@playwright/test', version: expect.any(String) });
  expect(wanted.filter(({ version }) => /^=?\d/.test(version))).toEqual([]);
});
