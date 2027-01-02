import { readFileSync } from 'node:fs';
import { expect } from '../src/index.ts';
import { testInOldest as test } from '../src/oldest.ts';

type Pair = [before: [string, string], now: [string, string], letters: string[]];
const PAIRS = JSON.parse(readFileSync('trial/corpus/pairs.json', 'utf8')) as Pair[];

for (const [index, pair] of PAIRS.entries()) {
  test(`old and new find the same: ${index} ${pair[1][0].slice(0, 70)}`, async ({ page }) => {
    await page.goto('/');
    const codes = pair[2].map((letter) => Array.from({ length: letter.length }, (_, place) => letter.charCodeAt(place)));
    const found = await page.evaluate(([before, now, given]) => {
      const letters = given.map((letter) => String.fromCharCode(...letter));
      const [one, other] = [new RegExp(before[0], before[1]), new RegExp(now[0], now[1])];
      const show = (pattern: RegExp, text: string) => {
        const kept: string[] = [];
        const left = text.replace(pattern, (...all: unknown[]) => {
          kept.push(all.slice(0, -1).filter((part) => typeof part === 'string' || typeof part === 'number').join('·'));
          return '#';
        });
        return `${left}|${kept.join('|')}`;
      };
      const differ: string[][] = [];
      let some = 0;
      for (let i = 0; i < 20000; i++) {
        const text = Array.from({ length: 1 + Math.floor(Math.random() * 12) }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
        const [was, is] = [show(one, text), show(other, text)];
        if (was !== `${text}|`) some++;
        if (was !== is && differ.length < 4) differ.push([text, was, is].map((said) => JSON.stringify(said)));
      }
      const timeFor = (pattern: RegExp) => Math.max(...letters.map((letter) => {
        const text = `x${letter.repeat(Math.ceil(8000 / letter.length))}y`;
        const start = performance.now();
        text.replace(pattern, '');
        return performance.now() - start;
      }));
      return { differ, some, before: Math.round(timeFor(one)), now: Math.round(timeFor(other)) };
    }, [pair[0], pair[1], codes] as const);
    console.log(`PAIR ${index}: ${found.some} of 20000 held something, slowest ${found.before} ms before and ${found.now} ms now`);
    expect(found.differ).toEqual([]);
  });
}
