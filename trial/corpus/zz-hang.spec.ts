import { readFileSync } from 'node:fs';
import { expect } from '../src/index.ts';
import { testInOldest as test } from '../src/oldest.ts';

type Pair = [before: [string, string], now: [string, string], letters: string[]];
const PAIRS = JSON.parse(readFileSync('trial/corpus/pairs.json', 'utf8')) as Pair[];

for (const [index, pair] of PAIRS.entries()) for (const which of ['before', 'now'] as const) for (const stage of ['short', 'long'] as const) {
  test(`${index} ${which} ${stage}`, async ({ page }) => {
    test.setTimeout(90_000);
    let last = ''; let seen = 0;
    page.on('console', (message) => { if (message.text().startsWith('AT ')) { last = message.text(); seen++; } });
    await page.goto('/');
    const codes = pair[2].map((letter) => Array.from({ length: letter.length }, (_, place) => letter.charCodeAt(place)));
    const said = await Promise.race([page.evaluate(([[source, flags], given, stage]) => {
      const letters = given.map((letter) => String.fromCharCode(...letter));
      const pattern = new RegExp(source, flags);
      let slowest = 0;
      const run = (text: string, name: string) => {
        console.log(`AT ${name}`);
        pattern.lastIndex = 0;
        const start = performance.now();
        try { text.replace(pattern, '#'); } catch (error) { return `${name}: ${String(error)}`; }
        slowest = Math.max(slowest, performance.now() - start);
        return null;
      };
      const wrong: string[] = [];
      if (stage === 'short') {
        for (let i = 0; i < 4000; i++) {
          const text = Array.from({ length: 1 + Math.floor(Math.random() * 12) }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
          const bad = run(text, JSON.stringify(text)); if (bad) wrong.push(bad);
        }
      } else for (const length of [50, 500, 2000, 8000]) for (const letter of letters) {
        const bad = run(`x${letter.repeat(Math.ceil(length / letter.length))}y`, `${length} × ${JSON.stringify(letter)}`); if (bad) wrong.push(bad);
      }
      return `slowest ${Math.round(slowest)} ms${wrong.length ? `, wrong: ${wrong.slice(0, 4).join(' | ')}` : ''}`;
    }, [pair[which === 'before' ? 0 : 1], codes, stage] as const).catch((error) => `THREW ${String(error).split('\n')[0]}`), new Promise<string>((done) => setTimeout(() => done('HANGS'), 25_000))]);
    console.log(`HANG ${index} ${which} ${stage}: ${said}${said === 'HANGS' || said.startsWith('THREW') ? ` at ${last} (${seen})` : ''}`);
    expect(said).not.toBe('HANGS');
  });
}
