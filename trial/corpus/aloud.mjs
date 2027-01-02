// What a person hears who cannot see the screen. NVDA, a screen reader for Windows, reads every tool aloud, and its log has all that it says.
// ENGINE, BASE, READER (the folder that guidepup is installed in), SAMPLES, ONLY (names of tools)
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium, firefox } from '@playwright/test';
const { ENGINE = 'firefox', BASE, READER, SAMPLES, ONLY = '' } = process.env;
const { nvda, WindowsKeyCodes, WindowsModifiers } = createRequire(join(READER, 'package.json'))('@guidepup/guidepup');
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const LOG = [join(tmpdir(), 'nvda.log'), join(process.env.TEMP ?? '', 'nvda.log')];
const logged = () => { const path = LOG.find(existsSync); return path ? readFileSync(path, 'utf8') : ''; };
let read = 0;
/** What has been said since this was asked the last time. */
function heard() {
  const all = logged(); const fresh = all.slice(read); read = all.length;
  return fresh.split('\n').filter((line) => line.startsWith('Speaking [')).map((line) => [...line.replace(/\w+Command\s*\([^)]*\)/g, '').matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map((one) => one[1] ?? one[2]).join(' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
}
async function quiet(still = 2000, most = 25000) {
  const from = Date.now(); let last = logged().length, since = Date.now();
  while (Date.now() - from < most && Date.now() - since < still) { await pause(200); const now = logged().length; if (now !== last) { last = now; since = Date.now(); } }
}
async function tell(what, still, most) { await quiet(still, most); const said = heard(); console.log(`  ${what}: ${said.length ? said.map((one) => `“${one.slice(0, 260)}”`).join(' ') : '—'}`); return said; }
const silent = { capture: false };
const key = (name) => nvda.press(name, silent);
const sayAll = () => nvda.perform(nvda.keyboardCommands.sayAll, silent);

const browser = await { chromium, firefox }[ENGINE].launch({ headless: false });
console.log(ENGINE, browser.version(), 'NVDA', nvda.version);
await nvda.start({ capture: false, settings: { general: { loggingLevel: 'IO' } } });
await pause(3000); console.log('log', LOG.map((path) => `${path} ${existsSync(path)}`).join(', '));
/** Brings the window of the browser to the front for the system too. */
async function toFront(page) {
  await page.bringToFront();
  for (let i = 0; i < 12; i++) {
    await nvda.perform(nvda.keyboardCommands.reportTitle, { capture: 'initial' });
    const title = await nvda.lastSpokenPhrase();
    if (/jackofsome|Nightly|Chromium|Firefox/i.test(title)) return;
    await nvda.perform({ keyCode: [WindowsKeyCodes.Escape], modifiers: [WindowsModifiers.Alt] }, silent); await pause(600);
  }
  console.log('  the browser did not come to the front');
}
const button = (name, role = 'button') => async (page) => { const one = page.getByRole(role, { name, exact: true }).first(); await one.focus({ timeout: 8000 }); await quiet(700, 4000); heard(); await key('Enter'); };
const keys = (name, times = 1) => async () => { for (let i = 0; i < times; i++) { await key(name); await pause(350); } };
const type = (text) => async () => { for (const one of text) { await nvda.press(one === ' ' ? 'Space' : one, silent); await pause(60); } };
const into = (role, name, n = 0) => async (page) => { await page.getByRole(role, name ? { name } : {}).nth(n).focus({ timeout: 8000 }); };
const paste = (role, n, text) => async (page) => { await page.getByRole(role).nth(n).focus(); await page.keyboard.insertText(text); };
/** What has the focus and where it is, so that one sees whether a key has reached the page or stayed with the screen reader. */
const where = (page) => page.evaluate(() => { const one = document.activeElement; if (!one || one === document.body) return 'the focus is on nothing'; const { x, y, width, height } = one.getBoundingClientRect(); return `${one.tagName.toLowerCase()}${one.getAttribute('role') ? `[${one.getAttribute('role')}]` : ''} “${(one.getAttribute('aria-label') ?? one.textContent ?? '').slice(0, 40)}” at ${[x, y, width, height].map(Math.round)}`; }).catch(() => '?');
/** Line by line with the arrow down, as most people read who cannot see. */
const lines = (most) => async () => {
  const said = []; let none = 0;
  await key('Control+Home'); await quiet(400, 3000); heard();
  for (let i = 0; i < most && none < 3; i++) { await key('ArrowDown'); await quiet(220, 2500); const now = heard().join(' · '); none = now && now !== said.at(-1) ? 0 : none + 1; if (now) said.push(now); }
  console.log(`  line by line:\n${said.map((one) => `      ${one.slice(0, 300)}`).join('\n')}`);
};
const broken = { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 and nothing else') };
/** As a person does it: the button is pressed, and the window of the system for choosing a file closes again. */
const choose = (files, name = /^(Choose|Another) /) => async (page) => {
  await page.getByRole('button', { name }).first().focus({ timeout: 8000 }); await quiet(700, 4000); heard();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 12000 }), key('Enter')]);
  await chooser.setFiles(files.map((one) => (typeof one === 'string' ? join(SAMPLES, one) : one)));
};
const TOOLS = {
  home: { read: 40 },
  annotate: { files: ['corners.png'], read: 50, tabs: 34, then: {
    '“Box”': button('Box'), 'Enter once more': keys('Enter'), 'arrow right, three times': keys('ArrowRight', 3), 'Tab': keys('Tab'), 'arrow down': keys('ArrowDown', 2), Escape: keys('Escape'),
    '“Text”': button('Text'), 'Enter on it once more': keys('Enter'), 'typed “hello”': type('hello'), 'Escape from it': keys('Escape'), 'Escape again': keys('Escape'), '“Copy”': button('Copy'), '“Download”': button('Download') } },
  diff: { read: 30, tabs: 16, then: { 'the old text': paste('textbox', 0, 'Rent: 500\nDue on the 5th\nSigned'), 'the new text': paste('textbox', 1, 'Rent: 550\nDue on the 5th\nSigned twice'), 'what came of it': lines(45), '“One column”': button('One column'), 'in one column': lines(40), '“Swap”': button('Swap') } },
  json: { read: 30, then: { 'a mistake': paste('textbox', 0, '{"name": "Ivan", "tags": ["a", "b",}'), '“Show in text”': button('Show in text'), 'all of it anew': async (page) => { await page.getByRole('textbox').first().fill('{"name":"Ivan","tags":["a","b"],"ok":true}'); }, '“Formatted”': button('Formatted'), 'line by line there': lines(40), '“Copy”': button('Copy'), '“Download”': button('Download') } },
  'pdf-compress': { files: ['c-jpeg.pdf'], read: 30, tabs: 12, then: { 'the size': into('textbox'), typed: type('0.005'), 'some seconds later': async () => pause(5000), 'line by line then': lines(30), '“Download PDF”': async (page) => { await page.getByRole('button', { name: /^Download/ }).first().focus({ timeout: 8000 }); await quiet(700, 4000); await key('Enter'); } } },
  'pdf-pages': { files: ['three.pdf'], read: 50, tabs: 24, then: { 'turn page 1': button('Rotate: Page 1'), 'page 1 later': button('Move later: Page 1'), 'once more': keys('Enter'), 'delete page 3': button('Delete: Page 3'), '“Undo”': button('Undo'), 'chosen page 1': async (page) => { await page.getByRole('button', { name: /^Page 1/ }).first().focus({ timeout: 8000 }); await quiet(700, 4000); heard(); await key('Enter'); }, '“Download PDF”': button('Download PDF') } },
  'pdf-redact': { files: ['three.pdf'], read: 50, tabs: 16, then: { '“Box”': button('Box'), 'arrow down, twice': keys('ArrowDown', 2), 'arrow right with Shift': keys('Shift+ArrowRight', 2), 'Tab to a corner': keys('Tab', 1), 'arrow left': keys('ArrowLeft', 2), Escape: keys('Escape'), '“Download PDF”': button('Download PDF'), 'some seconds later': async () => pause(4000) } },
  'pdf-sign': { files: ['form-styles.pdf'], read: 60, tabs: 40, then: {
    'the first field': async (page) => { await page.locator('[data-field]').first().focus(); }, 'a name in it': type('Maria'), '“Text”': button('Text'), 'Enter once more': keys('Enter'), 'typed text': type('hello'), Escape: keys('Escape'), 'arrow down, twice': keys('ArrowDown', 2), 'Tab on': keys('Tab'),
    '“Signature”': button('Signature'), '“Type”': button('Type', 'tab'), 'Tab on to the name': keys('Tab'), 'a name': type('Ivan'), '“Place signature”': button('Place signature'), 'arrow up, twice': keys('ArrowUp', 2), Delete: keys('Delete'), '“Download PDF”': button('Download PDF'),
    'a broken file instead': choose([broken]), 'a locked one': choose(['enc-1.7-ascii.pdf']), 'a wrong password': async (page) => { await page.getByLabel('Password', { exact: true }).focus({ timeout: 8000 }); await type('wrong')(); await key('Enter'); }, 'some seconds later': async () => pause(2000) } },
  resize: { files: ['photo.jpg', 'corners.png'], read: 50, tabs: 20, then: { '“PNG”': button('PNG'), 'the longest side': into('textbox', undefined, 1), typed: type('100'), 'some seconds later': async () => pause(3000), 'line by line then': lines(40), '“Download all”': button('Download all'), 'take one off': async (page) => { await page.getByRole('button', { name: /^Remove: / }).first().focus(); await quiet(700, 4000); heard(); await key('Enter'); } } },
};
const OUTSIDE = /Google Chrome for Testing|Browser tabs|Tab search|View site information|Address and search|Search with Google/i;
async function start(tool) {
  const context = await browser.newContext({ locale: 'en-US', viewport: null, acceptDownloads: true }); const page = await context.newPage(); page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => console.log('  PAGEERROR', String(error).slice(0, 200)));
  page.on('dialog', (dialog) => { console.log(`  the page asks: “${dialog.message().slice(0, 200)}”`); void dialog.accept(); });
  await page.goto(new URL(tool === 'home' ? '/' : `/${tool}`, BASE).href); await page.locator('main').first().waitFor(); await toFront(page); heard();
  return page;
}
for (const [tool, { files, read: many, tabs, then = {} }] of Object.entries(TOOLS)) {
  if (ONLY && !ONLY.split(' ').includes(tool)) continue;
  console.log(`\n=== ${tool}`);
  let page;
  try {
    page = await start(tool);
    await lines(tool === 'home' ? many : 14)();
    if (files) { await choose(files)(page); await tell('a file is chosen', 3000, 30000); console.log(`      ${await where(page)}`); await lines(many)(); }
    if (tabs) {
      await page.evaluate(() => { document.activeElement?.blur(); }); await key('Control+Home'); await quiet(500, 3000); heard();
      for (let i = 1; i <= tabs; i++) { await key('Tab'); await quiet(450, 4000); const said = heard(); if (said.some((one) => OUTSIDE.test(one))) break; console.log(`  Tab ${i}: ${said.map((one) => `“${one.slice(0, 260)}”`).join(' ')}`); }
    }
    if (Object.keys(then).length > 0) {
      await page.context().close().catch(() => {}); page = await start(tool);
      if (files) { await choose(files)(page); await quiet(3000, 30000); heard(); }
      for (const [what, act] of Object.entries(then)) { try { await act(page); } catch (error) { console.log(`  ${what} COULD NOT: ${String(error).split('\n')[0].slice(0, 160)}`); } await tell(what, 1800, 20000); console.log(`      ${await where(page)}`); }
    }
  } catch (error) { console.log(`  STOPPED: ${String(error).split('\n').slice(0, 3).join(' ').slice(0, 300)}`); }
  await page?.context().close().catch(() => {});
}
await nvda.stop().catch(() => {}); await browser.close(); process.exit(0);
