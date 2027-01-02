// How long each browser takes over a file of some gigabytes that is read whole, and what it says in the end. No site is needed.
import { openSync, writeSync, ftruncateSync, closeSync } from 'node:fs';
import { chromium, firefox, webkit } from '@playwright/test';
const { ENGINE = 'firefox' } = process.env;
const browser = await { chromium, firefox, webkit }[ENGINE].launch();
console.log(ENGINE, browser.version());
const say = (sizes, text) => console.log(`${sizes}: ${text}`);
for (const size of [1.9e9, 2 ** 31 - 2, 2 ** 31 - 1, 2 ** 31, 2.5e9, 3.2e9, 4.5e9]) {
  const path = `${process.env.RUNNER_TEMP ?? "/tmp"}/hollow-${size}.bin`; const file = openSync(path, 'w'); writeSync(file, '%PDF-1.7\n'); ftruncateSync(file, size); closeSync(file);
  for (const way of ['arrayBuffer', 'pieces']) {
    const context = await browser.newContext(); const page = await context.newPage(); let crashed = false; page.on('crash', () => (crashed = true));
    await page.setContent('<input type="file">');
    await page.locator('input').setInputFiles(path);
    const told = await Promise.race([page.evaluate(async (way) => {
      const file = document.querySelector('input').files[0]; const from = performance.now(); const since = () => `${((performance.now() - from) / 1000).toFixed(1)} s`;
      try {
        if (way === 'arrayBuffer') { const bytes = new Uint8Array(await file.arrayBuffer()); return `has ${bytes.length} of ${file.size} bytes after ${since()}, the last is ${bytes.at(-1)}`; }
        let all; try { all = new Uint8Array(file.size); } catch (error) { return `no array: ${error}`; }
        const PIECE = 2 ** 26;
        for (let at = 0; at < file.size; at += PIECE) all.set(new Uint8Array(await file.slice(at, at + PIECE).arrayBuffer()), at);
        return `in pieces: ${all.length} bytes after ${since()}`;
      } catch (error) { return `${error.name}: ${error.message} after ${since()}`; }
    }, way).catch((error) => String(error).split('\n')[0].slice(0, 200)), new Promise((done) => setTimeout(() => done('(no answer after 200 s)'), 200_000))]);
    say(`${size / 1e9} GB, ${way}`, `${crashed ? 'CRASHED ' : ''}${told}`);
    await Promise.race([context.close(), new Promise((done) => setTimeout(done, 5000))]);
  }
}
process.exit(0);
