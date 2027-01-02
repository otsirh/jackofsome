// How much room the Chrome of an Android phone has for what a page makes (blobs), in a usual tab and in an incognito one, and what the tools do there.
// ADDRESS, SAMPLES (where to put the files), OUT, TOOLS (names), RAM only for the log
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
const { ADDRESS, SAMPLES, OUT, TOOLS = 'pdf-pages pdf-compress pdf-sign pdf-redact resize annotate' } = process.env;
mkdirSync(OUT, { recursive: true });
const pause = (time) => new Promise((done) => setTimeout(done, time));
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 2 ** 26 });
const sh = (line) => { try { return adb('shell', line).trim(); } catch (error) { return `(${String(error).split('\n')[0].slice(0, 120)})`; } };
console.log('android', sh('getprop ro.build.version.release'), '|', sh('grep MemTotal /proc/meminfo'), '|', sh('df -k /data | tail -1'));
const FILES = ['photos-20.pdf', 'photos-60.pdf', 'photo-12.jpg'];
for (const file of FILES) for (let times = 1; ; times++) { try { adb('push', `${SAMPLES}/${file}`, `/data/local/tmp/${file}`); sh(`chmod 644 /data/local/tmp/${file}; ls /sdcard/Download`); console.log(file, (statSync(`${SAMPLES}/${file}`).size / 1e6).toFixed(1), 'MB'); break; } catch (error) { if (times === 60) throw error; await pause(2000); } }
sh('settings put global window_animation_scale 0'); sh('settings put global transition_animation_scale 0');
sh('echo "chrome --disable-fre --no-default-browser-check --no-first-run --remote-allow-origins=* --disable-notifications --disable-features=AddToHomescreenMessaging" > /data/local/tmp/chrome-command-line; am set-debug-app --persistent com.android.chrome; am force-stop com.android.chrome');
sh('pm grant com.android.chrome android.permission.POST_NOTIFICATIONS; pm grant com.android.chrome android.permission.READ_MEDIA_IMAGES; pm grant com.android.chrome android.permission.CAMERA; appops set com.android.chrome POST_NOTIFICATION allow');
const windows = () => {
  sh('uiautomator dump --windows /sdcard/w.xml || uiautomator dump /sdcard/w.xml');
  return Array.from(sh('cat /sdcard/w.xml').matchAll(/<node [^>]*>/g), ([node]) => {
    const get = (name) => (new RegExp(`${name}="([^"]*)"`).exec(node)?.[1] ?? '').replace(/&amp;/g, '&');
    const [x1, y1, x2, y2] = (get('bounds').match(/-?\d+/g) ?? []).map(Number);
    return { text: get('text'), says: get('content-desc'), id: get('resource-id'), from: get('package'), x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
  });
};
const pressAt = ({ x, y }) => sh(`input tap ${Math.round(x)} ${Math.round(y)}`);
const told = (all) => all.map(({ text, says, id }) => (text || says) && `${text || says}${id ? ` #${id.split('/').at(-1)}` : ''}`).filter(Boolean).slice(0, 40).join(' | ');
/** What Chrome and the phone ask of their own accord, and whether to save in an incognito tab. */
async function clear(also) {
  for (let times = 0; times < 4; times++) {
    const all = windows();
    const button = all.find(({ text }) => /^(No thanks|Don.t allow|Not now|Got it|Skip|No, thanks|Use without an account)$/i.test(text)) ?? (also && all.find(({ text, id }) => also.test(text) && /positive_button|button1|button_primary/.test(id)));
    if (!button) return all; console.log(`    asked: “${button.text}”`); pressAt(button); await pause(1500);
  }
}
async function find(test, what, tries = 6) { for (let times = 0; ; times++) { const all = windows(); const one = all.find(test); if (one) return one; if (times === tries) throw new Error(`${what} is not there: ${told(all)}`); await pause(1500); } }
adb('forward', 'tcp:9333', 'localabstract:chrome_devtools_remote');
const tabs = async () => (await fetch('http://127.0.0.1:9333/json/list')).json();
async function attach({ webSocketDebuggerUrl }) {
  const socket = new WebSocket(webSocketDebuggerUrl); await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('no connection')); });
  let last = 0; const waiting = new Map(); const errors = [];
  socket.onmessage = ({ data }) => { const { id, method, params, result, error } = JSON.parse(data); if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description?.split('\n')[0] ?? params.exceptionDetails.text); if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map(({ value, description }) => value ?? description).join(' ').split('\n')[0]); const one = waiting.get(id); if (!one) return; waiting.delete(id); if (error) one[1](new Error(error.message)); else one[0](result); };
  const send = (method, params = {}) => new Promise((done, fail) => { const id = ++last; waiting.set(id, [done, fail]); setTimeout(() => waiting.delete(id) && fail(new Error(`${method}: no answer`)), 90000); socket.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await send('Page.enable');
  const ask = async (code) => { const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (exceptionDetails) throw new Error(exceptionDetails.exception?.description?.split('\n')[0] ?? exceptionDetails.text); return result.value; };
  /** The middle of a button with this name, in the page. */
  const where = (name) => ask(`(() => { const one = [...document.querySelectorAll('button, [role=button], label')].find((each) => ${name}.test((each.getAttribute('aria-label') ?? each.innerText).trim())); if (!one) return null; one.scrollIntoView({ block: 'center' }); const { x, y, width, height } = one.getBoundingClientRect(); return [x + width / 2, y + height / 2]; })()`);
  const soon = (answer) => Promise.race([answer.catch(() => {}), pause(3000)]);
  const tapAt = async ([x, y]) => { await soon(send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })); await pause(60); await soon(send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })); await pause(500); };
  const give = async (file) => { const { result } = await send('Runtime.evaluate', { expression: `document.querySelector('input[type=file]')` }); await send('DOM.setFileInputFiles', { files: [`/data/local/tmp/${file}`], objectId: result.objectId }); };
  const tap = async (name) => { for (let times = 0; ; times++) { const at = await where(name); if (at) return tapAt(at); if (times === 20) throw new Error(`no button ${name}`); await pause(1000); } };
  const said = () => ask(`[...document.querySelectorAll('[role=alert], [role=status], .notice, .error, dialog[open]')].map((one) => one.innerText.trim().replace(/\\s+/g, ' ')).filter(Boolean).join(' | ').slice(0, 400)`);
  return { send, ask, tap, tapAt, give, said, errors, close: () => socket.close() };
}
const ROOM = `(async () => { const size = 2e6, one = new Uint8Array(size), kept = []; crypto.getRandomValues(one.subarray(0, 60000));
  for (let n = 1; n <= 500; n++) { const blob = new Blob([one]); kept.push(blob); try { const last = await blob.slice(size - 1).arrayBuffer(); if (last.byteLength !== 1) return [(n - 1) * 2, 'empty']; } catch (error) { return [(n - 1) * 2, String(error).slice(0, 90)]; } if (n % 10 === 0) await new Promise((done) => setTimeout(done, 100)); } return [1000, 'and more']; })()`;
const ALONE = `(async () => { const told = []; for (const mb of [5, 10, 20, 30, 40, 50, 60, 80, 120, 200, 300]) { const bytes = new Uint8Array(mb * 1e6).fill(mb); let blob = new Blob([bytes]); try { await blob.slice(blob.size - 1).arrayBuffer(); told.push(mb + ' fine'); } catch (error) { told.push(mb + ' ' + error.name); } blob = null; await new Promise((done) => setTimeout(done, 1500)); } return told.join(', '); })()`;
const ELSE = `(async () => { const told = { memory: navigator.deviceMemory, worker: 'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller), picker: 'showSaveFilePicker' in window, decoder: 'ImageDecoder' in window };
  try { const { quota, usage } = await navigator.storage.estimate(); told.quota = Math.round(quota / 1e6); told.usage = Math.round(usage / 1e6); } catch (error) { told.quota = String(error); }
  try { const folder = await navigator.storage.getDirectory(); const handle = await folder.getFileHandle('try', { create: true }); const out = await handle.createWritable(); const piece = new Uint8Array(1e7).fill(7); let mb = 0; try { for (; mb < 200; mb += 10) await out.write(piece); await out.close(); } catch (error) { told.stopped = mb + ' ' + error; } const file = await handle.getFile(); told.file = file.size / 1e6; told.last = (await file.slice(file.size - 1).arrayBuffer()).byteLength; await folder.removeEntry('try'); } catch (error) { told.own = String(error); }
  return JSON.stringify(told); })()`;
const FILE = { 'pdf-pages': 'photos-60.pdf', 'pdf-compress': 'photos-60.pdf', 'pdf-sign': 'photos-60.pdf', 'pdf-redact': 'photos-20.pdf', resize: 'photo-12.jpg', annotate: 'photo-12.jpg' };
const ACT = {
  'pdf-pages': async (tab) => tab.tap('/^Rotate: Page 1$/'),
  'pdf-compress': async (tab) => { await tab.ask(`(() => { const box = document.querySelector('main input:not([type=file])'); box.scrollIntoView({ block: 'center' }); box.focus(); })()`); await tab.send('Input.insertText', { text: '15' }); await pause(3000); for (let i = 0; i < 120; i++) { const now = await tab.said(); if (!/Working|Attempt|Opening|Waiting/.test(now) && i > 3) break; await pause(1000); } },
  'pdf-sign': async (tab) => { await tab.ask(`document.querySelector('button[data-tool=check]').click()`); await pause(500); await tab.tapAt(await tab.ask(`(() => { const { x, y, width } = document.querySelector('.paper').getBoundingClientRect(); return [x + width / 3, Math.max(y + 60, innerHeight / 2)]; })()`)); },
  'pdf-redact': async (tab) => { await tab.ask(`[...document.querySelectorAll('button')].find((one) => /^Box/.test(one.innerText))?.click()`); await pause(800); },
  resize: async () => {}, annotate: async () => {},
};
const listed = () => new Map(sh('ls -l /sdcard/Download').split('\n').map((line) => line.trim().split(/\s+/)).filter((parts) => parts.length > 7).map((parts) => [parts.slice(7).join(' '), Number(parts[4])]));
async function tools(tab, kind) {
  for (const tool of TOOLS.split(' ')) {
    try {
      tab.errors.length = 0;
      await tab.send('Page.navigate', { url: `${ADDRESS}/${tool}` }); await pause(5000);
      await tab.give(FILE[tool]); await pause(9000);
      const opened = await tab.said();
      await ACT[tool](tab); const worked = await tab.said();
      const before = listed();
      await tab.tap('/^Download/'); await pause(6000); await clear(/^Download/); await pause(3000);
      let news = []; for (let i = 0; i < 20; i++) { news = [...listed()].filter(([name, size]) => before.get(name) !== size); if (news.length && !news.some(([name]) => /crdownload|pending/.test(name))) break; await pause(1500); }
      console.log(`${kind} ${tool}: saved ${JSON.stringify(news)}\n   opened: ${opened || '-'}\n   worked: ${worked || '-'}\n   now: ${await tab.said() || '-'}\n   errors: ${[...new Set(tab.errors)].slice(0, 4).join(' // ') || '-'}\n   on the screen: ${told(windows().filter(({ from }) => from !== 'com.android.systemui')).slice(0, 300)}`);
      for (const [name] of news) sh(`rm "/sdcard/Download/${name}"`);
    } catch (error) { console.log(`${kind} ${tool}: STOPPED ${String(error).slice(0, 600)}\n   now: ${await tab.said().catch(() => '?')}\n   errors: ${[...new Set(tab.errors)].slice(0, 4).join(' // ')}`); sh('input keyevent 4'); await pause(1500); }
  }
}
const shot = (name) => { try { execFileSync('sh', ['-c', `adb exec-out screencap -p > "${OUT}/${name}.png"`]); } catch { /* only to look at */ } };
sh(`am start -a android.intent.action.VIEW -d ${ADDRESS}/ com.android.chrome`); await pause(9000); await clear();
console.log('version', (await (await fetch('http://127.0.0.1:9333/json/version')).json()).Browser);
const measure = async (tab, kind) => { console.log(`${kind} tab: room for`, JSON.stringify(await tab.ask(ROOM).catch(String)), 'MB'); await tab.send('Page.navigate', { url: `${ADDRESS}/diff` }); await pause(8000); console.log(`${kind} tab: one alone:`, await tab.ask(ALONE).catch(String)); console.log(`${kind} tab: has`, await tab.ask(ELSE).catch(String)); };
// The private one first: it is what this is about.
try {
  const before = new Set((await tabs()).map(({ id }) => id));
  pressAt(await find(({ id }) => /menu_button$/.test(id), 'the menu')); await pause(1500);
  pressAt(await find(({ text, says }) => /new incognito tab/i.test(text || says), 'a new incognito tab')); await pause(5000); await clear(); shot('incognito');
  console.log('tabs', JSON.stringify((await tabs()).map(({ url, type }) => [type, url])));
  let one = (await tabs()).find(({ id, type }) => type === 'page' && !before.has(id));
  if (!one) { const bar = await find(({ id }) => /url_bar$|search_box/.test(id), 'the address bar'); pressAt(bar); await pause(2000); sh(`input text '${ADDRESS}/json'`); await pause(1000); sh('input keyevent 66'); await pause(8000); await clear(); shot('incognito-2'); console.log('tabs', JSON.stringify((await tabs()).map(({ url, type }) => [type, url]))); one = (await tabs()).find(({ id, type }) => type === 'page' && !before.has(id)); }
  const tab = await attach(one); await tab.send('Page.navigate', { url: `${ADDRESS}/json` }); await pause(6000); console.log('at', await tab.ask('location.href')); shot('incognito-3');
  await measure(tab, 'incognito'); await tools(tab, 'incognito'); tab.close();
} catch (error) { console.log('incognito: STOPPED', String(error).slice(0, 700)); shot('stopped'); }
{
  sh(`am start -a android.intent.action.VIEW -d ${ADDRESS}/json com.android.chrome`); await pause(7000); await clear();
  console.log('tabs', JSON.stringify((await tabs()).map(({ url, type }) => [type, url])));
  const tab = await attach((await tabs()).find(({ type, url }) => type === 'page' && url.startsWith(`${ADDRESS}/json`)) ?? (await tabs()).find(({ type, url }) => type === 'page' && url.startsWith(ADDRESS)));
  await measure(tab, 'usual'); await tools(tab, 'usual'); tab.close();
}
process.exit(0);
