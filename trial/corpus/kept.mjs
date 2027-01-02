// Whether Safari's engine and Firefox let go of files that a page has made and dropped, and how much memory that takes.
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
const { chromium, firefox, webkit } = createRequire(`${process.cwd()}/package.json`)('@playwright/test');
const { ENGINE = 'webkit', BASE } = process.env;
const NAMES = { webkit: /WebKit|Playwright/, firefox: /firefox|plugin-container|Nightly/i, chromium: /chrom|headless/i }[ENGINE];
const memory = () => {
  const all = {};
  for (const line of execSync('ps -axo pid,rss,comm', { encoding: 'utf8', maxBuffer: 1e8 }).split('\n')) {
    const [, pid, rss, comm] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? [];
    if (!comm || !NAMES.test(comm)) continue;
    all[`${comm.split('/').at(-1).replace('com.apple.WebKit.', '').slice(0, 30)} ${pid}`] = Math.round(rss / 1024);
  }
  return all;
};
const browser = await { chromium, firefox, webkit }[ENGINE].launch();
console.log(ENGINE, browser.version());
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const CASES = {
  'new Blob of 10 MB, 100 times': async (page) => page.evaluate(async () => {
    for (let n = 0; n < 100; n++) { const file = new Blob([new Uint8Array(1e7).fill(n + 1)]); await file.slice(-1).arrayBuffer(); await new Promise((go) => setTimeout(go, 30)); }
  }),
  'the bytes alone, 10 MB, 100 times': async (page) => page.evaluate(async () => {
    let sum = 0; for (let n = 0; n < 100; n++) { const bytes = new Uint8Array(1e7).fill(n + 1); sum += bytes[5]; await new Promise((go) => setTimeout(go, 30)); } return sum;
  }),
  'toBlob of 6 megapixels, 60 times': async (page) => page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 3000; canvas.height = 2000; const context = canvas.getContext('2d');
    const row = context.createImageData(3000, 20); const noise = new Uint8Array(65536); let all = 0;
    for (let y = 0; y < 2000; y += 20) { for (let at = 0; at < row.data.length; at += 65536) { crypto.getRandomValues(noise); row.data.set(noise.subarray(0, Math.min(65536, row.data.length - at)), at); } for (let at = 3; at < row.data.length; at += 4) row.data[at] = 255; context.putImageData(row, 0, y); }
    for (let n = 0; n < 60; n++) { const file = await new Promise((give) => canvas.toBlob(give, 'image/jpeg', 0.9)); all += file.size; await new Promise((go) => setTimeout(go, 30)); }
    return `${Math.round(all / 1e6)} MB made`;
  }),
  'addresses of files of 10 MB, made and taken back, 60 times': async (page) => page.evaluate(async () => {
    for (let n = 0; n < 60; n++) { const url = URL.createObjectURL(new Blob([new Uint8Array(1e7).fill(n + 1)])); await (await fetch(url)).arrayBuffer(); URL.revokeObjectURL(url); await new Promise((go) => setTimeout(go, 30)); }
  }),
};
for (const [name, run] of Object.entries(CASES)) {
  const page = await (await browser.newContext()).newPage(); await page.goto(`${BASE}/licenses.txt`); await pause(1000);
  const start = memory(); const most = { ...start }; const look = () => { for (const [one, mb] of Object.entries(memory())) most[one] = Math.max(most[one] ?? 0, mb); };
  const timer = setInterval(look, 300); let said;
  try { said = await run(page); } catch (error) { said = `STOPPED ${String(error).slice(0, 200)}`; }
  look(); const end = memory(); await pause(6000); const later = memory();
  await page.evaluate(async () => { try { for (let asked = 0; asked < 2 ** 27;) asked += new ArrayBuffer(2 ** 24).byteLength; } catch { /* none */ } }).catch(() => {});
  await pause(1500); const asked = memory(); clearInterval(timer);
  console.log(`== ${name}: ${said ?? ''}`);
  for (const one of Object.keys(most)) if (most[one] - (start[one] ?? 0) > 60) console.log(`   ${one}: ${start[one] ?? 0} MB before, ${most[one]} at most, ${end[one] ?? '-'} at the end, ${later[one] ?? '-'} six seconds later, ${asked[one] ?? '-'} after asking for memory`);
  await page.context().close(); await pause(1500); console.log('   closed:', JSON.stringify(memory()));
}
await browser.close(); process.exit(0);
