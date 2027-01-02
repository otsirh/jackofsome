// Real PDFs of some hundred megabytes to two gigabytes, full of photos, through the four PDF tools.
// ENGINE, BASE, OUT, SIZES (in MB), ONLY (names of tools)
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, openSync, readSync, rmSync, statSync, writeSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { chromium, firefox, webkit } from '@playwright/test';
const sharp = createRequire(import.meta.url)('sharp');
const { ENGINE = 'chromium', BASE, OUT = '/tmp/heavy', SIZES = '300 600 1200 1900', ONLY = '' } = process.env;
mkdirSync(OUT, { recursive: true });
const MB = 1e6;
const photos = [];
for (let i = 0; i < 6; i++) photos.push(await sharp({ create: { width: 3600, height: 2400, channels: 3, background: '#888888', noise: { type: 'gaussian', mean: 90 + 15 * i, sigma: 45 } } }).jpeg({ quality: 92 }).toBuffer());
console.log('photos of', photos.map((one) => (one.length / MB).toFixed(1)).join(', '), 'MB');
/** A PDF with a photo on each page. No two of the photos are the same file: each has a remark of its own in it. */
function make(path, size) {
  const file = openSync(path, 'w'); let at = 0; const places = [];
  const put = (bytes) => { const data = typeof bytes === 'string' ? Buffer.from(bytes, 'latin1') : bytes; writeSync(file, data); at += data.length; };
  const object = (number, head, body) => { places[number] = at; put(`${number} 0 obj\n${head}\n`); if (body) { put('stream\n'); put(body); put('\nendstream\n'); } put('endobj\n'); };
  put('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n');
  object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pages = []; let number = 4;
  while (at < size) {
    const photo = photos[pages.length % photos.length]; const remark = Buffer.concat([Buffer.from([0xff, 0xfe, 0, 18]), randomBytes(16)]);
    const body = Buffer.concat([photo.subarray(0, 2), remark, photo.subarray(2)]);
    object(number, `<< /Type /XObject /Subtype /Image /Width 3600 /Height 2400 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${body.length} >>`, body);
    const text = `q 800 0 0 540 20 30 cm /I Do Q BT /F 12 Tf 20 12 Td (Page ${pages.length + 1}) Tj ET`;
    object(number + 1, `<< /Length ${text.length} >>`, Buffer.from(text));
    object(number + 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F 3 0 R >> /XObject << /I ${number} 0 R >> >> /Contents ${number + 1} 0 R >>`);
    pages.push(number + 2); number += 3;
  }
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((one) => `${one} 0 R`).join(' ')}] >>`);
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  const start = at;
  put(`xref\n0 ${number}\n0000000000 65535 f \n`);
  for (let i = 1; i < number; i++) put(`${String(places[i]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${number} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  closeSync(file);
  return pages.length;
}
const seconds = (from) => `${((Date.now() - from) / 1000).toFixed(1)} s`;
const said = (page) => Promise.race([
  page.evaluate(() => [...document.querySelectorAll('[role=alert], [role=status], .notice, .error, dialog[open]')].map((one) => one.innerText.trim().replace(/\s+/g, ' ')).filter(Boolean).join(' | ').slice(0, 300)),
  new Promise((done) => setTimeout(() => done('(does not answer)'), 8000)),
]).catch((error) => String(error).slice(0, 100));
/** Waits for one thing to come, or for an error to be said. */
async function until(page, locator, most) {
  const from = Date.now();
  while (Date.now() - from < most) {
    if (await Promise.race([locator.first().isVisible().catch(() => false), new Promise((done) => setTimeout(() => done(false), 8000))])) return true;
    const problem = await Promise.race([page.locator('[role=alert]').first().isVisible().catch(() => false), new Promise((done) => setTimeout(() => done(false), 8000))]);
    if (problem && Date.now() - from > 3000) return false;
    await new Promise((done) => setTimeout(done, 300));
  }
  return false;
}
async function check(path, count) {
  const size = statSync(path).size;
  let says;
  try { says = execFileSync('qpdf', ['--check', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 2 ** 26 }).includes('No syntax') ? 'qpdf finds nothing wrong' : 'qpdf: ?'; } catch (error) { says = `qpdf: ${String(error.stdout ?? '').slice(-200)} ${String(error.stderr ?? error).slice(0, 300)}`.replace(/\s+/g, ' '); }
  let pages = '?'; try { pages = execFileSync('qpdf', ['--show-npages', path], { encoding: 'utf8' }).trim(); } catch { /* said above */ }
  return `${(size / MB).toFixed(0)} MB, ${pages} of ${count} pages, ${says}`;
}
const save = async (page, button, most = 300000) => {
  const from = Date.now();
  const coming = page.waitForEvent('download', { timeout: most }).catch((error) => String(error).split('\n')[0]);
  await button.click({ timeout: 240000 });
  const download = await Promise.race([coming, (async () => { for (;;) { await new Promise((done) => setTimeout(done, 2000)); const now = await said(page); if (/could not|too large|short of memory/i.test(now)) return `said: ${now}`; } })()]);
  if (typeof download === 'string') return { text: download, time: seconds(from) };
  // Where Playwright puts it, qpdf may not read.
  const path = `${OUT}/saved.pdf`; await download.saveAs(path);
  return { path, time: seconds(from), download };
};
/** Until the button for the file can be pressed, or it is clear that it never will be. Says what is told meanwhile. */
async function untilMade(page, most) {
  const from = Date.now(); let last = '';
  await new Promise((done) => setTimeout(done, 1500));
  while (Date.now() - from < most) {
    const now = await said(page); if (now !== last) { console.log(`    [${seconds(from)}] ${now}`); last = now; }
    const isReady = await Promise.race([page.getByRole('button', { name: /^Download/ }).first().evaluate((button) => !button.disabled && button.getAttribute('aria-disabled') !== 'true', undefined, { timeout: 5000 }).catch(() => false), new Promise((done) => setTimeout(() => done(false), 8000))]);
    if (isReady) return true;
    if (/could not|cannot get|short of memory/i.test(now)) return false;
    await new Promise((done) => setTimeout(done, 1000));
  }
  return false;
}
const TOOLS = {
  'pdf-sign': { ready: (page) => page.locator('.paper canvas'), act: async (page) => { await page.locator('button[data-tool=check]').click(); await page.locator('.paper').first().click({ position: { x: 200, y: 200 } }); } },
  'pdf-pages': { ready: (page) => page.locator('li[data-number="1"] canvas, li[data-number="1"] img'), act: async (page) => { await page.getByRole('button', { name: 'Rotate: Page 1', exact: true }).click(); } },
  'pdf-redact': { ready: (page) => page.locator('.paper canvas'), act: async (page) => { await page.getByRole('button', { name: 'Box', exact: true }).click(); } },
  'pdf-compress': { ready: (page) => page.getByRole('textbox'), act: async (page, size) => { await page.getByRole('textbox').first().fill(String(Math.round(size / 4))); return untilMade(page, 900000); } },
};
const browser = await { chromium, firefox, webkit }[ENGINE].launch();
console.log(ENGINE, browser.version());
for (const size of SIZES.split(' ').map(Number)) {
  const path = `${OUT}/heavy-${size}.pdf`; const count = make(path, size * MB);
  console.log(`\n=== ${size} MB, ${count} pages`);
  for (const [tool, { ready, act }] of Object.entries(TOOLS)) {
    if (ONLY && !ONLY.split(' ').includes(tool)) continue;
    const context = await browser.newContext({ locale: 'en-US', acceptDownloads: true }); const page = await context.newPage(); page.setDefaultTimeout(60000);
    const errors = []; let crashed = false;
    page.on('crash', () => (crashed = true)); page.on('pageerror', (error) => errors.push(String(error).slice(0, 200)));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 200)));
    page.on('dialog', (dialog) => void dialog.accept());
    let line = `${tool}:`;
    try {
      await page.goto(new URL(`/${tool}`, BASE).href); await page.locator('[data-files-from]').first().waitFor({ state: 'attached' });
      let from = Date.now();
      await page.locator('input[type=file]').first().setInputFiles(path);
      const opened = await until(page, ready(page), 240000);
      line += ` ${opened ? 'open' : `NOT OPEN (${await said(page)})`} after ${seconds(from)}`;
      if (opened) {
        from = Date.now(); const isMade = await act(page, size); line += `, worked on for ${seconds(from)}`;
        if (isMade === false) { console.log(`${line}, NOTHING TO SAVE. It says: ${await said(page)}`); await context.close().catch(() => {}); continue; }
        const { path: made, text, time, download } = await save(page, page.getByRole('button', { name: /^Download/ }).first());
        line += made ? `, saved in ${time}: ${await check(made, count)}` : `, NOT SAVED after ${time} (${text})`;
        await download?.delete().catch(() => {}); rmSync(`${OUT}/saved.pdf`, { force: true });
        line += `. It says: ${await said(page)}`;
      }
    } catch (error) { line += ` STOPPED: ${String(error).split('\n').slice(0, 2).join(' ').slice(0, 240)}. It says: ${await said(page)}`; }
    console.log(`${line}${crashed ? ' CRASHED' : ''}${errors.length ? `\n    errors: ${[...new Set(errors)].slice(0, 3).join(' // ')}` : ''}`);
    await Promise.race([context.close(), new Promise((done) => setTimeout(done, 8000))]).catch(() => {});
  }
  rmSync(path);
}
await Promise.race([browser.close(), new Promise((done) => setTimeout(done, 8000))]);
process.exit(0);
