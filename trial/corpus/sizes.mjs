// How long the page stands still with texts of 1 to 100 MB in diff and json. ENGINE, BASE, OUT
import { writeFileSync, mkdirSync } from 'node:fs';
import { chromium, firefox, webkit } from '@playwright/test';
const { ENGINE = 'chromium', BASE, OUT = '/tmp/sizes' } = process.env;
mkdirSync(OUT, { recursive: true });
const browser = await { chromium, firefox, webkit }[ENGINE].launch();
console.log(ENGINE, browser.version());
const log = (bytes, other) => { let text = '', at = 0; const parts = []; for (let size = 0; size < bytes; at++) { const line = `2027-01-02T12:${String(at % 60).padStart(2, '0')}:07 worker ${at % 17} took job ${at * 7919 % 100003} and was done after ${at * 31 % 977} ms${at === other ? ' (again)' : ''}\n`; parts.push(line); size += line.length; } return parts.join(''); };
const json = (bytes) => { const parts = []; let size = 0; for (let at = 0; size < bytes; at++) { const one = `{"id":${at},"name":"worker ${at % 17}","took":${at * 31 % 977},"done":true,"tags":["a","b"]}`; parts.push(one); size += one.length + 1; } return `[${parts.join(',')}]`; };
/** The longest time in which the page did nothing else, and how long all of it took. */
const WATCH = `window.still = 0; { let last = performance.now(); const tick = () => { const now = performance.now(); window.still = Math.max(window.still, now - last); last = now; setTimeout(tick, 20); }; tick(); }`;
const given = async (page, path, which, until) => {
  await page.evaluate('window.still = 0'); const from = Date.now();
  await page.locator('input[type=file]').nth(which).setInputFiles(path, { timeout: 60000 });
  let done = false;
  while (Date.now() - from < 90000) {
    const state = await Promise.race([page.evaluate(until).catch((error) => `gone: ${String(error).slice(0, 80)}`), new Promise((end) => setTimeout(() => end('no answer'), 60000))]);
    if (state === 'no answer' || String(state).startsWith('gone')) return state;
    if (state) { done = true; break; }
    await new Promise((end) => setTimeout(end, 50));
  }
  const took = Date.now() - from; await new Promise((end) => setTimeout(end, 700));
  return `${done ? '' : 'NOT DONE '}${took} ms, still for ${Math.round(await page.evaluate('window.still'))} ms`;
};
for (const mb of [1, 2, 5, 10, 20, 50, 100]) {
  const lines = Math.floor(mb * 1e6 / 75);
  writeFileSync(`${OUT}/a.txt`, log(mb * 1e6)); writeFileSync(`${OUT}/b.txt`, log(mb * 1e6, Math.floor(lines / 2))); writeFileSync(`${OUT}/a.json`, json(mb * 1e6));
  for (const tool of ['diff', 'json']) {
    const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 800 } }); const page = await context.newPage();
    let crashed = false; page.on('crash', () => (crashed = true));
    try {
      await page.addInitScript(WATCH); await page.goto(`${BASE}/${tool}`); await page.locator('[data-files-from]').first().waitFor({ state: 'attached', timeout: 20000 }); await page.waitForTimeout(1500);
      if (tool === 'diff') {
        console.log(`${mb} MB diff, first: ${await given(page, `${OUT}/a.txt`, 0, `document.querySelectorAll('textarea')[0].value.length > 1000`)}`);
        console.log(`${mb} MB diff, second: ${await given(page, `${OUT}/b.txt`, 1, `document.querySelectorAll('textarea')[1].value.length > 1000 && /again/.test(document.querySelector('table')?.innerText ?? '')`)}`);
        console.log(`      says: ${(await page.evaluate(`[...document.querySelectorAll('[role=status], .notice')].map((one) => one.innerText.trim().replace(/\\s+/g, ' ')).filter(Boolean).join(' | ')`)).slice(0, 200)}`);
      } else console.log(`${mb} MB json: ${await given(page, `${OUT}/a.json`, 0, `document.querySelector('textarea').value.length > 1000 && /worker/.test([...document.querySelectorAll('main *')].filter((one) => one.tagName !== 'TEXTAREA' && one.children.length === 0).map((one) => one.textContent).join(' '))`)}`);
      await page.evaluate('window.still = 0'); const from = Date.now(); await page.locator('textarea').first().click({ position: { x: 200, y: 60 }, timeout: 60000 }); await page.keyboard.type('x'); const typed = Date.now() - from; await page.waitForTimeout(1500);
      console.log(`      a letter: ${typed} ms, still for ${Math.round(await page.evaluate('window.still'))} ms`);
    } catch (error) { console.log(`${mb} MB ${tool}: ${crashed ? 'CRASHED ' : ''}${String(error).split('\n')[0].slice(0, 200)}`); }
    await Promise.race([context.close(), new Promise((done) => setTimeout(done, 8000))]);
  }
}
process.exit(0);
