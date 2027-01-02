// What a person hears of a PDF in the browser's own viewer. NVDA reads it aloud. ENGINE (firefox, chrome, msedge), READER (the folder of guidepup), FILES (the folder with before.pdf, after.pdf and old.pdf)
import { createServer } from 'node:http'; import { createRequire } from 'node:module'; import { existsSync, readFileSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
import { chromium, firefox } from '@playwright/test';
const { ENGINE, READER, FILES } = process.env; const { nvda, WindowsKeyCodes, WindowsModifiers } = createRequire(join(READER, 'package.json'))('@guidepup/guidepup');
const pause = (ms) => new Promise((done) => setTimeout(done, ms)); const LOG = [join(tmpdir(), 'nvda.log'), join(process.env.TEMP ?? '', 'nvda.log')];
const logged = () => { const path = LOG.find(existsSync); return path ? readFileSync(path, 'utf8') : ''; }; let read = 0;
function heard() {
  const all = logged(); const fresh = all.slice(read); read = all.length;
  return fresh.split('\n').filter((line) => line.startsWith('Speaking [')).map((line) => [...line.replace(/\w+Command\s*\([^)]*\)/g, '').matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map(([, one, other]) => one ?? other).join(' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
}
async function quiet(still = 2000, most = 25000) { const from = Date.now(); let last = logged().length, since = Date.now(); while (Date.now() - from < most && Date.now() - since < still) { await pause(200); const now = logged().length; if (now !== last) { last = now; since = Date.now(); } } }
const silent = { capture: false }; const key = (name) => nvda.press(name, silent);
const server = createServer((request, answer) => { const path = join(FILES, request.url.slice(1)); if (!/^\/\w+\.pdf$/.test(request.url) || !existsSync(path)) { answer.writeHead(404).end(); return; } answer.writeHead(200, { 'content-type': 'application/pdf' }).end(readFileSync(path)); });
await new Promise((done) => server.listen(0, '127.0.0.1', done)); const base = `http://127.0.0.1:${server.address().port}`;
const browser = ENGINE === 'firefox' ? await firefox.launch({ headless: false, firefoxUserPrefs: { 'pdfjs.disabled': false } }) : await chromium.launch({ headless: false, channel: ENGINE });
console.log(ENGINE, browser.version(), 'NVDA', nvda.version); await nvda.start({ capture: false, settings: { general: { loggingLevel: 'IO' } } }); await pause(3000);
async function toFront(page) {
  await page.bringToFront();
  for (let i = 0; i < 14; i++) {
    await nvda.perform(nvda.keyboardCommands.reportTitle, { capture: 'initial' }); const title = await nvda.lastSpokenPhrase();
    if (/\.pdf|Nightly|Chrome|Edge|Firefox/i.test(title)) { console.log(`  window: ${title}`); return; }
    await nvda.perform({ keyCode: [WindowsKeyCodes.Escape], modifiers: [WindowsModifiers.Alt] }, silent); await pause(600);
  }
  console.log('  the browser did not come to the front');
}
const jump = async (name, most) => { const said = []; await key('Control+Home'); await quiet(600, 4000); heard(); for (let i = 0; i < most; i++) { await key(name); await quiet(500, 3000); const now = heard().join(' · '); said.push(now || '—'); if (/^no next|no more/i.test(now)) break; } return said; };
for (const file of ['before', 'after', 'old']) {
  console.log(`\n== ${file}.pdf`); const page = await browser.newPage({ viewport: null }).catch(() => browser.newPage());
  try {
    await page.goto(`${base}/${file}.pdf`).catch((error) => console.log('  goto:', error.message.split('\n')[0])); await pause(6000); await toFront(page); await quiet(1500, 15000); heard();
    // Into the document, out of the bar above it.
    const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight })).catch(() => ({ width: 1000, height: 700 })); await page.mouse.click(width / 2, height * 0.7).catch(() => {}); await quiet(900, 5000); heard();
    for (const [what, name, most] of [['headings (H)', 'h', 5], ['pictures (G)', 'g', 3], ['lists (L)', 'l', 3], ['tables (T)', 't', 3]]) console.log(`  ${what}: ${(await jump(name, most)).map((one) => `“${one.slice(0, 200)}”`).join(' ')}`);
    await key('Control+Home'); await quiet(600, 4000); heard(); const said = []; let none = 0;
    for (let i = 0; i < 45 && none < 3; i++) { await key('ArrowDown'); await quiet(260, 2500); const now = heard().join(' · '); none = now && now !== said.at(-1) ? 0 : none + 1; if (now) said.push(now); }
    console.log(`  line by line:\n${said.map((one) => `      ${one.slice(0, 220)}`).join('\n')}`);
    await page.screenshot({ path: join(FILES, `${ENGINE}-${file}.png`), timeout: 10000 }).catch((error) => console.log('  picture:', error.message.split('\n')[0]));
  } catch (error) { console.log('  broke:', error.message.split('\n')[0]); }
  await page.close().catch(() => {});
}
await nvda.stop(); await browser.close(); server.close(); process.exit(0);
