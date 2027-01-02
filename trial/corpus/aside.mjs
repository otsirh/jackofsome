// How much room the Chrome of an Android phone has for what a page makes (blobs), in a usual tab and in an incognito one, and what the tools do there.
// ADDRESS, SAMPLES (where to put the files), OUT, TOOLS (names), RAM only for the log
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
const { ADDRESS, SAMPLES, OUT, TOOLS = 'pdf-pages pdf-compress pdf-sign pdf-redact resize annotate' } = process.env;
mkdirSync(OUT, { recursive: true });
const pause = (time) => new Promise((done) => setTimeout(done, time));
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 2 ** 26 });
const sh = (line) => { try { return adb('shell', line).trim(); } catch (error) { return `(${String(error).split('\n')[0].slice(0, 120)})`; } };
console.log('android', sh('getprop ro.build.version.release'), '|', sh('grep MemTotal /proc/meminfo'), '|', sh('df -k /data | tail -1'));
const FILES = ['photos-20.pdf', 'photos-60.pdf', 'photo-12.jpg', 'photo-1.jpg', 'photo-2.jpg', 'photo-3.jpg', 'photo-4.jpg', 'photo-5.jpg', 'photo-6.jpg', 'photo-7.jpg', 'photo-8.jpg'];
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
async function agree(seconds = 14) {
  const asked = [];
  for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
    const all = windows(); const button = all.find(({ text, id }) => /^(Download|Allow|Continue|Yes|OK|Save|Keep|Download again|Download anyway)$/i.test(text) && /button|positive|allow/i.test(id));
    if (button) { asked.push(`${told(all).slice(0, 420)} → “${button.text}” #${button.id.split('/').at(-1)}`); pressAt(button); }
    await pause(900);
  }
  return asked;
}
const front = async () => { const top = /\{[^ ]+ [^ ]+ ([^ ]+)/.exec(sh('dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"'))?.[1] ?? '?'; if (!top.startsWith('com.android.chrome')) { sh('am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n com.android.chrome/com.google.android.apps.chrome.Main'); await pause(2500); } return top; };
const size = (mb) => async (tab) => { await tab.ask(`(() => { const box = document.querySelector('main input:not([type=file])'); box.scrollIntoView({ block: 'center' }); box.focus(); })()`); await tab.send('Input.insertText', { text: String(mb) }); await pause(4000); for (let i = 0; i < 150; i++) { const now = await tab.ask(`document.querySelector('main').innerText.replace(/\\s+/g, ' ')`); if (!/Working|Attempt|attempt|Opening|Waiting|Loading/.test(now)) break; await pause(1000); } };
const check = async (tab) => { await tab.ask(`document.querySelector('button[data-tool=check]').click()`); await pause(500); await tab.tapAt(await tab.ask(`(() => { const { x, y, width } = document.querySelector('.paper').getBoundingClientRect(); return [x + width / 3, Math.max(y + 60, innerHeight / 2)]; })()`)); };

/** A box on each of the first pages. */
const boxes = (count) => async (tab) => { for (let n = 1; n <= count; n++) { await tab.ask(`document.querySelector('[role=region][aria-label="Page ${n}"], [aria-label="Page ${n}"]')?.scrollIntoView({ block: 'center' })`); await pause(2500); await tab.ask(`[...document.querySelectorAll('button')].find((one) => /^Box/.test((one.getAttribute('aria-label') ?? one.innerText).trim()))?.click()`); await pause(900); } console.log('   boxes:', await tab.ask(`document.querySelectorAll('[data-box]').length`)); };
/** Whether what has arrived is whole, by how it begins and ends. */
function whole(name) {
  try {
    execFileSync('adb', ['pull', `/sdcard/Download/${name}`, `${OUT}/got`], { stdio: 'ignore' }); const bytes = readFileSync(`${OUT}/got`); rmSync(`${OUT}/got`);
    const head = bytes.subarray(0, 5).toString('latin1'); const tail = bytes.subarray(-64).toString('latin1');
    if (head.startsWith('%PDF')) return tail.includes('%%EOF') ? 'a whole PDF' : 'a PDF without its end';
    if (head.startsWith('PK')) return tail.includes('PK\x05\x06') ? `a whole archive of ${bytes.subarray(-64).readUInt16LE(tail.indexOf('PK\x05\x06') + 10)} files` : 'an archive without its end';
    if (bytes[0] === 0xff) return bytes.at(-1) === 0xd9 ? 'a whole JPEG' : 'a JPEG without its end';
    return head.startsWith('\x89PNG') ? (tail.includes('IEND') ? 'a whole PNG' : 'a PNG without its end') : `unknown: ${JSON.stringify(head)}`;
  } catch (error) { return `not read: ${String(error).slice(0, 100)}`; }
}
async function arrived(before, tries = 24) {
  let news = []; let last = '';
  for (let i = 0; i < tries; i++) { news = [...listed()].filter(([name, size]) => before.get(name) !== size); const now = JSON.stringify(news); if (news.length && now === last && !news.some(([name]) => /crdownload|pending/.test(name))) break; last = now; await pause(1500); }
  const said = news.map(([name, size]) => `${name} ${(size / 1e6).toFixed(1)} MB, ${whole(name)}`); for (const [name] of news) sh(`rm "/sdcard/Download/${name}"`); return said.join(' + ') || 'NOTHING';
}
const aside = `(async () => { let all = 0, files = 0; for await (const folder of (await navigator.storage.getDirectory()).values()) for await (const file of folder.values?.() ?? []) { files++; all += (await file.getFile()).size; } return [files, Math.round(all / 1e5) / 10]; })()`;

const WRITE = (mb, piece, full) => `(async () => {
  const kept = []; if (${full}) try { for (let n = 0; n < 60; n++) { const blob = new Blob([new Uint8Array(1e6).fill(n)]); await blob.slice(-1).arrayBuffer(); kept.push(blob); } } catch { /* full */ }
  const before = await navigator.storage.estimate(); const from = performance.now(); let step = 'getDirectory'; let out; let said;
  const root = await navigator.storage.getDirectory(); const name = 'try-' + Math.random();
  try {
    step = 'getFileHandle'; const entry = await root.getFileHandle(name, { create: true }); step = 'createWritable'; out = await entry.createWritable();
    const bytes = new Uint8Array(${mb} * 1e6).fill(7); const piece = ${piece} * 1e6 || bytes.length;
    for (let at = 0; at < bytes.length; at += piece) { step = 'write at ' + at / 1e6 + ' MB'; await out.write(bytes.subarray(at, at + piece)); }
    step = 'close'; await out.close(); step = 'getFile'; const file = await entry.getFile(); step = 'read'; const last = new Uint8Array(await file.slice(-3).arrayBuffer());
    said = 'whole: ' + file.size / 1e6 + ' MB, ends with ' + last;
  } catch (error) { said = 'FAILED at ' + step + ': ' + error?.name + ': ' + error?.message; }
  const ms = Math.round(performance.now() - from); const aborted = await out?.abort().then(() => 'aborted', (error) => 'abort: ' + error?.name);
  const after = await navigator.storage.estimate(); const removed = await root.removeEntry(name).then(() => 'removed', (error) => 'not removed: ' + error?.name + ': ' + error?.message);
  await new Promise((go) => setTimeout(go, 500)); const end = await navigator.storage.estimate();
  return [kept.length + ' MB kept', said, ms + ' ms', 'room ' + [before, after, end].map(({ usage, quota }) => Math.round(usage / 1e6) + ' of ' + Math.round(quota / 1e6)).join(' → '), aborted, removed].join('; ');
})()`;
for (const full of [false, true]) {
  let tab;
  for (const mb of [20, 40, 62, 100]) for (const piece of [0, 4]) {
    try { tab ??= await fresh('/diff'); console.log(`${mb} MB ${piece ? `in pieces of ${piece}` : 'at once'}${full ? ', store full' : ''}: ${await tab.ask(WRITE(mb, piece, full))}`); } catch (error) { console.log(`${mb} MB ${piece ? 'in pieces' : 'at once'}: STOPPED ${String(error).slice(0, 300)}`); tab?.close(); tab = undefined; }
  }
  tab?.close();
}
// The tool itself, with what lies behind its error.
const CAUSE = `(() => { const say = console.error; window.causes = []; console.error = (...all) => { for (let one = all[0]; one; one = one.cause) causes.push((one.name ?? '?') + ': ' + (one.message ?? one)); say.apply(console, all); }; })()`;
for (let round = 1; round <= 2; round++) {
  let tab;
  try {
    tab = await fresh('/pdf-sign'); await tab.ask(CAUSE); await tab.give('photos-60.pdf'); await pause(12000); await check(tab); await pause(1000);
    for (let time = 1; time <= 2; time++) {
      if (time > 1) { await front(); await pause(3000); }
      const before = listed(); await tab.tap('/^Download( PDF)?( |$)/'); const asked = await agree(20);
      console.log(`pdf-sign, round ${round}, press ${time}: ${asked.length} questions, arrived: ${await arrived(before, 12)}; handed over: ${JSON.stringify((await tab.ask('handed')).slice(-1))}; in the other place: ${JSON.stringify(await tab.ask(aside).catch(String))}; causes: ${JSON.stringify(await tab.ask('causes'))}; room: ${await tab.ask("navigator.storage.estimate().then(({ usage, quota }) => Math.round(usage / 1e6) + ' of ' + Math.round(quota / 1e6))")}; memory: ${JSON.stringify(await tab.ask('[navigator.deviceMemory, performance.memory?.jsHeapSizeLimit / 1e6, performance.memory?.usedJSHeapSize / 1e6]'))}`);
    }
  } catch (error) { console.log(`pdf-sign, round ${round}: STOPPED ${String(error).slice(0, 300)}`); }
  tab?.close();
}
process.exit(0);
