// How much memory a page has to ask for, and how long it then takes, until each browser of the Chromium kind looks for what nobody has any more.
import { createRequire } from 'node:module';
const { chromium } = createRequire(`${process.cwd()}/package.json`)('@playwright/test');
const WAYS = { '8 x 16 MB': [8, 2 ** 24], '16 x 16 MB': [16, 2 ** 24], '32 x 16 MB': [32, 2 ** 24], '64 x 16 MB': [64, 2 ** 24], '1 x 128 MB': [1, 2 ** 27], '4 x 256 MB': [4, 2 ** 28], 'small arrays, 200 MB': [25, 0], 'nothing': [0, 0] };
export const look = async ([count, each, load]) => {
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  globalThis.held ??= []; if (load) { const more = new ArrayBuffer(load); new Uint8Array(more).fill(1); globalThis.held.push(more); }
  const gone = {}; const from0 = performance.now(); const seen = (globalThis.seen ??= new FinalizationRegistry((then) => then()));
  let from = 0; (() => { seen.register({}, () => (gone.plain = Math.round(performance.now() - from))); seen.register(new Blob([new Uint8Array(1e6)]), () => (gone.blob = Math.round(performance.now() - from))); })();
  await pause(300); const early = Object.keys(gone).length; from = performance.now(); let asked = 0; let said = '';
  try { for (let n = 0; n < count; n++) asked += each ? new ArrayBuffer(each).byteLength : new Array(1e6).fill(n).length; } catch (error) { said = error.name; }
  const took = Math.round(performance.now() - from);
  while (performance.now() - from < 6000 && Object.keys(gone).length < 2) await pause(20);
  return `${early ? `(${early} went before) ` : ''}{} ${gone.plain ?? 'NEVER'}, blob ${gone.blob ?? 'NEVER'} (asking took ${took})${said}`;
};
if (process.argv[1].endsWith('looks.mjs')) {
  for (const channel of (process.env.CHANNELS ?? 'msedge chrome chromium shell').split(' ')) {
    const browser = await chromium.launch(channel === 'shell' ? {} : { channel }).catch((error) => console.log(channel, 'NOT STARTED', String(error).split('\n')[0]));
    if (!browser) continue;
    console.log(`== ${channel} ${browser.version()}`);
    for (const load of [0, 5e7, 4e8]) for (const [name, way] of Object.entries(WAYS)) {
      const page = await (await browser.newContext()).newPage(); await page.goto('about:blank'); const all = [];
      for (let n = 0; n < 3; n++) all.push(await page.evaluate(look, [...way, n === 0 ? load : 0]).catch((error) => String(error).slice(0, 80)));
      console.log(`  ${load / 1e6} MB held, ${name}: ${all.join(' | ')}`); await page.context().close();
    }
    await browser.close();
  }
}
