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
const FILES = ['photo-12.jpg'];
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
  const give = async (...names) => { const { result } = await send('Runtime.evaluate', { expression: `document.querySelector('input[type=file]')` }); await send('DOM.setFileInputFiles', { files: names.map((name) => `/data/local/tmp/${name}`), objectId: result.objectId }); };
  const tap = async (name) => { for (let times = 0; ; times++) { const at = await where(name); if (at) return tapAt(at); if (times === 20) throw new Error(`no button ${name}`); await pause(1000); } };
  const said = () => ask(`[...document.querySelectorAll('[role=alert], [role=status], .notice, .error, dialog[open]')].map((one) => one.innerText.trim().replace(/\\s+/g, ' ')).filter(Boolean).join(' | ').slice(0, 400)`);
  return { send, ask, tap, tapAt, give, said, errors, close: () => socket.close() };
}
const shot = (name) => { try { execFileSync('sh', ['-c', `adb exec-out screencap -p > "${OUT}/${name}.png"`]); } catch { /* only to look at */ } };
const listed = () => new Map(sh('ls -l /sdcard/Download').split('\n').map((line) => line.trim().split(/\s+/)).filter((parts) => parts.length > 7).map((parts) => [parts.slice(7).join(' '), Number(parts[4])]));
/** What is handed over to the browser, and whether it can be read to its end. */
const SPY = `(() => { window.handed = []; const make = URL.createObjectURL; URL.createObjectURL = function (blob) { const one = { size: blob.size, type: blob.type }; if (!/javascript/.test(blob.type)) { handed.push(one); blob.slice(Math.max(0, blob.size - 1)).arrayBuffer().then(() => { one.read = 'fine'; }, (error) => { one.read = error.name; }); } return make.call(URL, blob); }; })()`;
async function fresh(path) {
  sh('am force-stop com.android.chrome'); await pause(1500); sh(`am start -a android.intent.action.VIEW -d ${ADDRESS}/ com.android.chrome`); await pause(8000); await clear();
  adb('forward', 'tcp:9333', 'localabstract:chrome_devtools_remote');
  const before = new Set((await tabs()).map(({ id }) => id));
  pressAt(await find(({ id }) => /menu_button$/.test(id), 'the menu')); await pause(1500);
  pressAt(await find(({ text, says }) => /new incognito tab/i.test(text || says), 'a new incognito tab')); await pause(4000); await clear();
  const bar = await find(({ id }) => /url_bar$|search_box/.test(id), 'the address bar'); pressAt(bar); await pause(1500); sh(`input text '${ADDRESS}/json'`); await pause(700); sh('input keyevent 66'); await pause(6000); await clear();
  const one = (await tabs()).find(({ id, type, url }) => type === 'page' && !before.has(id) && url.startsWith(ADDRESS)); if (!one) throw new Error(`no tab: ${JSON.stringify((await tabs()).map(({ url }) => url))}`);
  const tab = await attach(one); await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: SPY }); await tab.send('Page.navigate', { url: `${ADDRESS}${path}` }); await pause(5000); return tab;
}
async function arrives(before, tries = 20) { let news = []; for (let i = 0; i < tries; i++) { news = [...listed()].filter(([name, size]) => before.get(name) !== size); if (news.length && !news.some(([name]) => /crdownload|pending/.test(name))) break; await pause(1500); } for (const [name] of news) sh(`rm "/sdcard/Download/${name}"`); return JSON.stringify(news); }
// What makes Chrome let go of blobs that nobody needs any more: asking for memory, and how much, and how long it takes.
const TOOLS_IN_PAGE = `(() => {
  const reads = (blob) => blob.slice(-1).arrayBuffer().then(() => true, () => false);
  const rest = (time) => new Promise((done) => setTimeout(done, time));
  window.kit = {
    reads, rest,
    /** So many megabytes of blobs that nobody keeps. */
    async waste(all, each = 4) { let last = true; for (let n = 0; n < all; n += each) last = await reads(new Blob([new Uint8Array(each * 1e6).fill(n)])); return last; },
    ask(megabytes, each = 16) { let sum = 0; for (let n = 0; n < megabytes; n += each) sum += new ArrayBuffer(each * 1e6).byteLength; return sum; },
    /** How long it takes until so much fits, if memory is asked for like this each time. */
    async until(size, megabytes, wait, most = 12) { const from = performance.now(); const bytes = new Uint8Array(size * 1e6); for (let tries = 0; tries <= most; tries++) { if (await reads(new Blob([bytes]))) return [tries, Math.round(performance.now() - from)]; kit.ask(megabytes); await rest(wait); } return ['never', Math.round(performance.now() - from)]; },
    /** A clean start: everything collected, and room for 36 MB. */
    async clean() { for (let n = 0; n < 30; n++) { kit.ask(256); await rest(300); if (await reads(new Blob([new Uint8Array(36e6)]))) { kit.ask(256); await rest(1500); kit.ask(256); await rest(1500); return n; } } return 'never'; },
  };
  const inWorker = () => { const reads = (blob) => blob.slice(-1).arrayBuffer().then(() => true, () => false); onmessage = async ({ data: { what, value, give } }) => { if (what === 'waste') { let last = true; for (let n = 0; n < value; n += 4) { const blob = new Blob([new Uint8Array(4e6).fill(n)]); last = await reads(blob); if (give) postMessage({ blob }); } postMessage({ last }); } if (what === 'ask') { let sum = 0; for (let n = 0; n < value; n += 16) sum += new ArrayBuffer(16e6).byteLength; postMessage({ sum }); } }; };
  kit.start = () => { kit.worker?.terminate(); kit.worker = new Worker(URL.createObjectURL(new Blob(['(' + inWorker + ')()'], { type: 'text/javascript' }))); };
  kit.tell = (order) => new Promise((done) => { kit.worker.onmessage = ({ data }) => { if (!data.blob) done(data); }; kit.worker.postMessage(order); });
  return 'here';
})()`;
const measure = async (tab, name, code) => { try { console.log(`  ${name}: ${JSON.stringify(await tab.ask(code))}`); } catch (error) { console.log(`  ${name}: FAILED ${String(error).slice(0, 160)}`); } };
async function all(tab) {
  await measure(tab, 'tools', TOOLS_IN_PAGE); await measure(tab, 'clean', 'kit.clean()');
  await measure(tab, 'nobody asks: 36 MB wasted, 20 MB wanted', `(async () => { await kit.waste(36); return kit.until(20, 0, 500, 20); })()`);
  for (const [megabytes, wait] of [[32, 100], [64, 100], [128, 100], [256, 100], [64, 400], [128, 400], [256, 400], [512, 100]]) {
    await measure(tab, 'clean', 'kit.clean()');
    await measure(tab, `${megabytes} MB asked for, then ${wait} ms: 36 MB wasted, 20 MB wanted`, `(async () => { const last = await kit.waste(36); return [last, ...await kit.until(20, ${megabytes}, ${wait})]; })()`);
  }
  for (const give of [false, true]) {
    await measure(tab, 'clean', 'kit.clean()'); await measure(tab, 'worker', '(kit.start(), 1)');
    await measure(tab, `wasted in a worker${give ? ', handed to the page' : ''}, asked for in the page`, `(async () => { const { last } = await kit.tell({ what: 'waste', value: 36, give: ${give} }); return [last, ...await kit.until(20, 128, 300, 8)]; })()`);
    await measure(tab, '   then asked for in the worker', `(async () => { const from = performance.now(); for (let n = 1; n < 10; n++) { await kit.tell({ what: 'ask', value: 128 }); await kit.rest(300); if (await kit.reads(new Blob([new Uint8Array(20e6)]))) return [n, Math.round(performance.now() - from)]; } return 'never'; })()`);
    await measure(tab, 'clean', 'kit.clean()'); await measure(tab, 'worker', '(kit.start(), 1)');
    await measure(tab, `wasted in a worker${give ? ', handed to the page' : ''}, which is ended`, `(async () => { const { last } = await kit.tell({ what: 'waste', value: 36, give: ${give} }); kit.worker.terminate(); await kit.rest(200); const at = await kit.reads(new Blob([new Uint8Array(20e6)])); return [last, at, ...await kit.until(20, 128, 300, 8)]; })()`);
  }
  await measure(tab, 'clean', 'kit.clean()');
  await measure(tab, 'canvas: ten JPEGs of 12 megapixels one after the other, can each be read', `(async () => { const canvas = document.createElement('canvas'); canvas.width = 4000; canvas.height = 3000; const context = canvas.getContext('2d', { willReadFrequently: true }); const data = new ImageData(4000, 3000); let seed = 1; for (let at = 0; at < data.data.length; at += 4) { seed = (seed * 48271) % 2147483647; data.data[at] = seed & 255; data.data[at + 1] = (seed >> 8) & 255; data.data[at + 2] = at >> 16; data.data[at + 3] = 255; } context.putImageData(data, 0, 0); const said = []; for (let n = 0; n < 10; n++) { const from = performance.now(); const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.8)); said.push([blob && Math.round(blob.size / 1e5) / 10, blob && await kit.reads(blob), Math.round(performance.now() - from)]); } return said; })()`);
  await measure(tab, 'the same by way of an address', `(async () => { const canvas = document.createElement('canvas'); canvas.width = 4000; canvas.height = 3000; canvas.getContext('2d').fillRect(0, 0, 2000, 3000); const from = performance.now(); const text = canvas.toDataURL('image/jpeg', 0.8); return [text.length, Math.round(performance.now() - from)]; })()`);
}
for (const path of ['/diff', '/json']) {
  try { const tab = await fresh(path); console.log(`incognito, ${path}`, JSON.stringify(await tab.ask(`navigator.storage.estimate().then(({ quota, usage }) => [navigator.deviceMemory, Math.round(quota / 1e6), Math.round(usage / 1e6)])`))); await all(tab); tab.close(); } catch (error) { console.log(`incognito: STOPPED ${String(error).slice(0, 400)}`); }
}
process.exit(0);
