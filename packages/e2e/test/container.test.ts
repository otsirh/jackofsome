import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { IMAGES } from '../src/oldBrowser.ts';

vi.mock('node:child_process', () => ({ spawnSync: vi.fn() }));
// How long it waits between two tries.
vi.mock('node:timers/promises', () => ({ setTimeout: () => Promise.resolve() }));

const docker = vi.mocked(spawnSync);
const registry = vi.fn();
const log = vi.spyOn(console, 'log');

beforeEach(() => {
  log.mockImplementation(() => {});
  vi.stubGlobal('fetch', registry);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  process.exitCode = undefined;
});

/** Runs the script for Firefox, as the job does. `ends` is how docker ends each time that it is called. */
async function tryOldest(...ends: Partial<ReturnType<typeof spawnSync>>[]): Promise<typeof process.exitCode> {
  for (const end of ends) docker.mockReturnValueOnce(end as ReturnType<typeof spawnSync>);
  process.argv[2] = 'firefox';
  vi.resetModules();
  await import('../src/tryOldest.ts');
  return process.exitCode;
}
const told = () => docker.mock.calls.map(([, args]) => args!.slice(0, 3));
const FETCHES = ['pull', '--quiet', IMAGES.firefox];
const TRIES = ['run', '--rm', '--init'];
const [DONE, FAILED] = [{ status: 0 }, { status: 1 }];

test('it fetches the image, and ends as the tests in there do', async () => {
  expect(await tryOldest(DONE, DONE)).toBe(0);
  expect(told()).toEqual([FETCHES, TRIES]);
  expect(await tryOldest(DONE, FAILED)).toBe(1);
  // Nobody knows how they ended.
  expect(await tryOldest(DONE, { status: null, signal: 'SIGKILL' })).toBe(1);
  expect(registry).not.toHaveBeenCalled();
});

test('a network may have a bad moment', async () => {
  expect(await tryOldest(FAILED, FAILED, DONE, DONE)).toBe(0);
  expect(told()).toEqual([FETCHES, FETCHES, FETCHES, TRIES]);
});

test('an image that is gone holds nobody up, and the page of the run says so', async () => {
  registry.mockResolvedValue({ status: 404 });
  expect(await tryOldest(FAILED, FAILED, FAILED)).toBeUndefined();
  expect(told()).toEqual([FETCHES, FETCHES, FETCHES]);
  const digest = IMAGES.firefox.split('@')[1];
  expect(registry.mock.calls).toEqual([[`https://mcr.microsoft.com/v2/playwright/manifests/${digest}`, { method: 'HEAD' }]]);
  expect(log.mock.calls).toEqual([[expect.stringMatching(/^::warning title=Not tried in firefox 115::.*README/)]]);
});

test('whatever else goes wrong stops the run', async () => {
  for (const status of [200, 401, 429, 503]) {
    registry.mockResolvedValue({ status });
    await expect(tryOldest(FAILED, FAILED, FAILED)).rejects.toThrow(`it answers with ${status}`);
  }
  registry.mockRejectedValue(new TypeError('fetch failed'));
  await expect(tryOldest(FAILED, FAILED, FAILED)).rejects.toThrow('fetch failed');
  // There is no docker on this computer.
  await expect(tryOldest({ status: null, error: new Error('spawnSync docker ENOENT') })).rejects.toThrow('ENOENT');
  expect(told()).not.toContainEqual(TRIES);
});

// It looks for its browser under a name that no other version has.
test('Firefox and Safari have the very version of Playwright that their image was made for', () => {
  const { dependencies } = JSON.parse(readFileSync(join(import.meta.dirname, '../oldest/package.json'), 'utf8')) as { dependencies: Record<string, string> };
  const made = Object.entries(IMAGES).map(([browser, image]) => [browser, `npm:playwright-core@${/:v([\d.]+)-/.exec(image)![1]}`]);
  expect(dependencies).toMatchObject(Object.fromEntries(made.filter(([browser]) => browser !== 'chrome')));
});
