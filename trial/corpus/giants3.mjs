// What the tools say of files of some gigabytes, and how long it takes them.
import { createWriteStream, openSync, writeSync, ftruncateSync, closeSync, mkdirSync } from 'node:fs';
import { chromium, firefox, webkit } from '@playwright/test';
const { ENGINE = 'chromium', BASE, OUT = '/tmp/giants', ONLY = '', PATIENCE = '60' } = process.env;
const GB = 2 ** 30;
mkdirSync(OUT, { recursive: true });
/** Takes no room on the disk: all but the beginning is nothing. */
const hollow = (name, head, size) => {
  const file = openSync(`${OUT}/${name}`, 'w');
  writeSync(file, head);
  ftruncateSync(file, size);
  closeSync(file);
  return `${OUT}/${name}`;
};
const written = (name, line, size) => new Promise((done) => {
  const out = createWriteStream(`${OUT}/${name}`);
  const piece = Buffer.from(line.repeat(Math.ceil(2 ** 20 / line.length)));
  let left = Math.ceil(size / piece.length);
  const go = () => { while (left-- > 0) if (!out.write(piece)) return out.once('drain', go); out.end(() => done(`${OUT}/${name}`)); };
  go();
});
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const files = {
  'huge.pdf': [() => hollow('huge.pdf', '%PDF-1.7\n', 3 * GB), ['pdf-sign', 'pdf-compress', 'pdf-pages', 'pdf-redact', '']],
  'huge.png': [() => hollow('huge.png', PNG, 3 * GB), ['annotate', 'resize', 'pdf-pages']],
  'huge.jpg': [() => hollow('huge.jpg', Buffer.from('ffd8ffe000104a46494600010100', 'hex'), 3 * GB), ['annotate', 'resize']],
  'huge.mp4': [() => hollow('huge.mp4', Buffer.from('000000206674797069736f6d', 'hex'), 5 * GB), ['', 'resize', 'diff']],
  'some.txt': [() => written('some.txt', 'A line of a log that goes on and on, as they do.\n', 0.2 * GB), ['diff']],
  'more.txt': [() => written('more.txt', 'A line of a log that goes on and on, as they do.\n', 0.45 * GB), ['diff']],
  'some.json': [() => written('some.json', '{"name": "A line of a log", "value": 12345},\n', 0.2 * GB), ['json']],
  'large.txt': [() => written('large.txt', 'A line of a log that goes on and on, as they do.\n', 0.6 * GB), ['diff']],
  'larger.txt': [() => written('larger.txt', 'A line of a log that goes on and on, as they do.\n', 1.2 * GB), ['diff', '']],
  'large.json': [() => written('large.json', '{"name": "A line of a log", "value": 12345},\n', 0.6 * GB), ['json']],
  'hollow.json': [() => hollow('hollow.json', '[', 2.5 * GB), ['json']],
};
const browser = await { chromium, firefox, webkit }[ENGINE].launch();
console.log(ENGINE, browser.version());
// How long a text may be, and what comes of one that is longer.
if (!ONLY || 'texts'.match(ONLY)) for (const size of [4e8, 530e6, 2 ** 29 - 25, 2 ** 29 - 24, 2 ** 29 - 23, 6e8, 1e9, 2 ** 30 - 2, 2 ** 30, 1.2e9]) {
  const context = await browser.newContext(); const page = await context.newPage(); let crashed = false; page.on('crash', () => (crashed = true));
  await page.goto(`${BASE}/`);
  const told = await Promise.race([page.evaluate((length) => {
    const from = performance.now(); let bytes;
    try { bytes = new Uint8Array(length).fill(97); } catch (error) { return `no room for the bytes: ${error}`; }
    try { const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); return `${text.length} characters after ${Math.round(performance.now() - from)} ms`; } catch (error) { return `${error.name}: ${error.message}`; }
  }, size).catch((error) => String(error).split('\n')[0].slice(0, 160)), new Promise((done) => setTimeout(() => done('(no answer)'), 60000))]);
  console.log(`a text of ${size} bytes: ${crashed ? 'CRASHED ' : ''}${told}`);
  await Promise.race([context.close(), new Promise((done) => setTimeout(done, 5000))]);
}
for (const [name, [make, tools]] of Object.entries(files)) {
  if (ONLY && !name.match(ONLY)) continue;
  if (ENGINE === 'webkit' && name === 'larger.txt') continue; // The computer goes down with it.
  const path = await make();
  for (const tool of tools) {
    const context = await browser.newContext({ locale: 'en-US' });
    const page = await context.newPage();
    const errors = [];
    let crashed = false;
    page.on('crash', () => (crashed = true));
    page.on('pageerror', (error) => errors.push(String(error).slice(0, 160)));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 160)));
    let said = '';
    const from = Date.now();
    try {
      await page.goto(`${BASE}/${tool}`);
      await page.locator('[data-files-from]').first().waitFor({ state: 'attached', timeout: 20000 });
      await page.locator('input[type=file]').first().setInputFiles(path, { timeout: 60000 });
      const began = Date.now();
      // Everything that is said and everything that opens, until nothing has changed for eight seconds.
      let last = '', since = Date.now();
      while (Date.now() - began < 90000 + PATIENCE * 1000 && !crashed) {
        await page.waitForTimeout(500);
        const now = await Promise.race([
          page.evaluate(() => [location.pathname, ...[...document.querySelectorAll('[role=alert], [role=status], .notice, .error, .file-row, dialog[open]')].map((one) => one.innerText.trim().replace(/\s+/g, ' ')).filter(Boolean)].join(' | ')),
          new Promise((done) => setTimeout(() => done('(does not answer)'), 5000)),
        ]);
        if (now !== last) { said += ` [${((Date.now() - began) / 1000).toFixed(1)} s] ${now}`; last = now; since = Date.now(); }
        else if (Date.now() - since > (/open|load|work|read/i.test(now) || said.split('[').length < 3 ? PATIENCE * 1000 : 12000)) break;
      }
    } catch (error) { said += ` THREW ${String(error).split('\n')[0].slice(0, 160)}`; }
    console.log(`${name} in /${tool}: ${crashed ? 'CRASHED ' : ''}${said.slice(0, 900)}${errors.length ? `\n      errors: ${[...new Set(errors)].slice(0, 3).join(' // ')}` : ''}`);
    await Promise.race([context.close(), new Promise((done) => setTimeout(done, 5000))]);
  }
}
await Promise.race([browser.close(), new Promise((done) => setTimeout(done, 5000))]);
process.exit(0);
