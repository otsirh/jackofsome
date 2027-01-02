import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { dice } from '../../image/test/files.ts';
import { any, broken, several, spelled, type Next } from './promise.ts';

const words = (next: Next) => several(next, 20, () => any(next, ['a', 'b', 'the one', 'c']));
const holds = (input: string[]) => expect(input.filter((word) => word === 'the one').length).toBeLessThan(2);

test('the same inputs are tried every time, and others from another number on', async () => {
  const tried = async (first: number) => {
    const all: string[][] = [];
    await broken({ rounds: 20, make: words, keep: (input) => void all.push(input) }, { first });
    return all;
  };
  const inputs = await tried(1);
  expect(await tried(1)).toEqual(inputs);
  expect(new Set(inputs.map(String)).size).toBeGreaterThan(15);
  expect((await tried(6)).slice(0, 15)).toEqual(inputs.slice(5));
});

test('of an input that breaks a promise only what breaks it is left, and its number begins with it', async () => {
  const found = (await broken({ rounds: 500, make: words, keep: holds }))!;
  expect(found.input).toEqual(['the one', 'the one']);
  expect(found.error).toMatchObject({ message: expect.stringContaining('to be less than 2') });
  expect((await broken({ rounds: 1, make: words, keep: holds }, { first: found.seed }))!.rounds).toBe(1);
});

test('a promise that takes time is waited for, and one that holds is tried for as long as asked', async () => {
  const later = (input: string[]) => new Promise((resolve) => setTimeout(resolve, 1)).then(() => holds(input));
  expect((await broken({ rounds: 500, make: words, keep: later }))!.input).toEqual(['the one', 'the one']);
  let count = 0;
  expect(await broken({ rounds: 3, make: words, keep: () => void count++ }, { seconds: 0.2 })).toBeNull();
  expect(count).toBeGreaterThan(3);
});

test('what cannot be seen is spelled out, and can be pasted into a test', () => {
  const text = 'a\u00a0\u200b\u0430"\n';
  expect(spelled([text])).toBe(String.raw`["a\u00a0\u200b\u0430\"\n"]`);
  expect(JSON.parse(spelled([text]))).toEqual([text]);
});

test('an input that is never done with is named, and ends the process', () => {
  const code = `const { broken } = await import(${JSON.stringify(new URL('./promise.ts', import.meta.url).href)});
    await broken({ rounds: 9, make: (next) => next(5), keep: (input) => { while (input === 3); } }, { what: 'It ends', patience: 0.5 });
    console.log('nothing was found');`;
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20_000 });
  expect(stdout).toBe('');
  expect(status).not.toBe(0);
  const [, seed] = /^No end after 0\.5 seconds: It ends\. SEED=(\d+) begins with it\.$/m.exec(stderr) ?? [];
  expect(dice(Math.imul(Number(seed), 0x9e3779b1))(5)).toBe(3);
});
