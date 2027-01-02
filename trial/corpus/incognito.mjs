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
const size = (mb) => async (tab) => { await tab.ask(`(() => { const box = document.querySelector('main input:not([type=file])'); box.scrollIntoView({ block: 'center' }); box.focus(); })()`); await tab.send('Input.insertText', { text: String(mb) }); await pause(4000); for (let i = 0; i < 150; i++) { const now = await tab.ask(`document.querySelector('main').innerText.replace(/\\s+/g, ' ')`); if (!/Working|Attempt|attempt|Opening|Waiting|Loading/.test(now)) break; await pause(1000); } };
const check = async (tab) => { await tab.ask(`document.querySelector('button[data-tool=check]').click()`); await pause(500); await tab.tapAt(await tab.ask(`(() => { const { x, y, width } = document.querySelector('.paper').getBoundingClientRect(); return [x + width / 3, Math.max(y + 60, innerHeight / 2)]; })()`)); };
const box = async (tab) => { await tab.ask(`[...document.querySelectorAll('button')].find((one) => /^Box/.test(one.innerText))?.click()`); await pause(800); };
const CASES = [
  ['resize', ['photo-1.jpg', 'photo-2.jpg', 'photo-3.jpg', 'photo-4.jpg', 'photo-5.jpg', 'photo-6.jpg', 'photo-7.jpg', 'photo-8.jpg'], async () => pause(30000)], ['annotate', ['photo-12.jpg'], check && (async () => {})], ['pdf-redact', ['photos-20.pdf'], box], ['pdf-sign', ['photos-20.pdf'], check],
  ['pdf-compress', ['photos-20.pdf'], size(6)], ['pdf-compress', ['photos-60.pdf'], size(15)], ['pdf-sign', ['photos-60.pdf'], check], ['pdf-pages', ['photos-20.pdf', 'photos-60.pdf'], async (tab) => tab.tap('/^Rotate: Page 1$/')],
];
// Another store, with all the usual room taken: what is written there and handed over as a link.
const OTHER = (mb) => `(async () => { const kept = window.kept ??= []; try { for (let n = 0; n < 60; n++) { const blob = new Blob([new Uint8Array(1e6).fill(n)]); await blob.slice(-1).arrayBuffer(); kept.push(blob); } } catch { /* full */ }
  const from = performance.now(); const folder = await navigator.storage.getDirectory(); const handle = await folder.getFileHandle('other-${mb}', { create: true }); const out = await handle.createWritable(); for (let n = 0; n < ${mb}; n += 10) await out.write(new Uint8Array(1e7).fill(n)); await out.close();
  const file = await handle.getFile(); const link = document.createElement('a'); link.href = URL.createObjectURL(new File([file], 'other-${mb}.bin', { type: 'application/octet-stream' })); link.download = 'other-${mb}.bin'; link.click(); return [kept.length + ' MB kept', file.size, Math.round(performance.now() - from) + ' ms']; })()`;
try { const tab = await fresh('/diff'); for (const mb of [20, 60, 120]) { const before = listed(); console.log(`other store, ${mb} MB:`, JSON.stringify(await tab.ask(OTHER(mb)).catch(String))); await pause(3000); await clear(/^Download/); console.log(`   arrived: ${await arrives(before)}; handed over: ${JSON.stringify(await tab.ask('handed'))}`); } shot('other'); tab.close(); } catch (error) { console.log('other store: STOPPED', String(error).slice(0, 500)); shot('other-stopped'); }
for (const [index, [tool, files, act]] of CASES.entries()) {
  const what = `${tool} with ${files.length > 1 ? `${files.length} files` : files[0]}`; let tab;
  try {
    tab = await fresh(`/${tool}`); await tab.give(...files); await pause(12000); const opened = await tab.said(); await act(tab); const worked = await tab.said(); const before = listed();
    await tab.tap(files.length > 1 && tool === 'resize' ? '/^Download all/' : '/^Download( PDF)?( |$)/'); await pause(7000); await clear(/^Download/); await pause(3000); shot(`${index}-${tool}`);
    console.log(`${what}: arrived ${await arrives(before)}\n   handed over: ${JSON.stringify(await tab.ask('handed'))}\n   opened: ${opened.slice(0, 200) || '-'}\n   worked: ${worked.slice(0, 250) || '-'}\n   now: ${(await tab.said()).slice(0, 250) || '-'}\n   errors: ${[...new Set(tab.errors)].slice(0, 5).join(' // ').slice(0, 500) || '-'}`);
  } catch (error) { shot(`${index}-${tool}-stopped`); console.log(`${what}: STOPPED ${String(error).slice(0, 300)}\n   now: ${tab ? (await tab.said().catch(() => '?')).slice(0, 300) : ''}\n   errors: ${[...new Set(tab?.errors)].slice(0, 5).join(' // ').slice(0, 500)}`); }
  tab?.close();
}
process.exit(0);
