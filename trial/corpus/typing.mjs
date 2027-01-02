// What a finger and the phone's own keyboard do with the site in the Chrome of an Android phone.
// ADDRESS, OUT, SAMPLES (a folder with files), ONLY (names of parts)
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { _android as android } from '@playwright/test';
const sharp = createRequire(import.meta.url)('sharp');
const { ADDRESS, OUT, SAMPLES, ONLY = '' } = process.env;
mkdirSync(OUT, { recursive: true });
const pause = (time) => new Promise((done) => setTimeout(done, time));
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 2 ** 26 });
const sh = (line) => { try { return adb('shell', line).trim(); } catch (error) { return `(${String(error).split('\n')[0].slice(0, 120)})`; } };
let number = 0;
const shot = async (name) => { try { await sharp(execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 2 ** 26 })).resize({ width: 400 }).jpeg({ quality: 70 }).toFile(`${OUT}/${String(++number).padStart(2, '0')}-${name.replace(/\W+/g, '-').slice(0, 50)}.jpg`); } catch (error) { console.log('no picture', String(error).slice(0, 100)); } };
const step = async (what, act) => {
  const from = Date.now();
  try { const said = await Promise.race([act(), pause(90000).then(() => { throw new Error('takes too long'); })]); console.log(`  ${what}: ${JSON.stringify(said ?? 'done')} (${Date.now() - from} ms)`); } catch (error) { console.log(`  ${what}: FAILED ${String(error).split('\n').slice(0, 3).join(' ').slice(0, 300)}`); }
  await shot(what);
};
const [device] = await android.devices();
console.log('device', device.model(), sh('getprop ro.build.version.release'));
sh('settings put secure show_ime_with_hard_keyboard 1'); sh('settings put system accelerometer_rotation 0'); sh('settings put global window_animation_scale 0'); sh('settings put global transition_animation_scale 0');
sh('echo "chrome --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line; am set-debug-app --persistent com.android.chrome');
for (const file of readdirSync(SAMPLES).filter((name) => /\.(pdf|jpg|png)$/.test(name))) {
  // The phone says that it has started before its storage is there.
  for (let times = 1; ; times++) { try { adb('push', `${SAMPLES}/${file}`, `/sdcard/Download/${file}`); break; } catch (error) { if (times === 60) throw error; await pause(2000); } }
  sh(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/${file}`); }
console.log('may tell', sh('pm grant com.android.chrome android.permission.POST_NOTIFICATIONS; pm grant com.android.chrome android.permission.READ_MEDIA_IMAGES; appops set com.android.chrome POST_NOTIFICATION allow') || 'yes');
const context = await device.launchBrowser({ acceptDownloads: true, viewport: null, hasTouch: true, args: ['--disable-notifications', '--disable-features=AddToHomescreenMessaging,NotificationPermissionVariant,NotificationPermissionRationale'] });
console.log('Chrome', context.browser()?.version());
/** All windows of the phone, the keyboard included: what stands on them, and where. */
const windows = () => {
  sh('uiautomator dump --windows /sdcard/w.xml || uiautomator dump /sdcard/w.xml');
  const xml = sh('cat /sdcard/w.xml');
  return Array.from(xml.matchAll(/<node [^>]*>/g), ([node]) => {
    const get = (name) => (new RegExp(`${name}="([^"]*)"`).exec(node)?.[1] ?? '').replace(/&amp;/g, '&');
    const [x1, y1, x2, y2] = (get('bounds').match(/-?\d+/g) ?? []).map(Number);
    return { text: get('text'), says: get('content-desc'), id: get('resource-id'), from: get('package'), x: (x1 + x2) / 2, y: (y1 + y2) / 2, width: x2 - x1, height: y2 - y1 };
  });
};
const isKeyboardUp = () => /mInputShown=true/.test(sh('dumpsys input_method | grep -m2 mInputShown'));
const pressAt = ({ x, y }) => sh(`input tap ${Math.round(x)} ${Math.round(y)}`);
let keys = null;
/** With the keys of the phone's own keyboard, as they lie on the screen. */
async function type(text) {
  keys ??= new Map(windows().filter(({ from }) => /inputmethod/.test(from)).map((node) => [(node.says || node.text).toLowerCase(), node]));
  if (!typed.told) { typed.told = true; console.log('    keys:', [...keys.keys()].filter(Boolean).slice(0, 60).join(' ')); }
  for (const letter of text) {
    const key = keys.get(letter === ' ' ? 'space' : letter === '<' ? 'delete' : letter);
    if (!key) { const pressed = { ' ': 62, '<': 67 }[letter]; sh(pressed ? `input keyevent ${pressed}` : `input text ${letter}`); continue; }
    pressAt(key); await pause(60);
  }
  await pause(700);
}
const typed = { told: false };
const errors = [];
async function open(path) {
  await front(); const page = await context.newPage(); page.setDefaultTimeout(30000);
  page.on('pageerror', (error) => errors.push(`${path}: ${String(error).slice(0, 300)}`));
  page.on('console', (message) => message.type() === 'error' && errors.push(`${path}: ${message.text().slice(0, 300)}`));
  const asked = []; page.on('dialog', (dialog) => { asked.push(dialog.message()); void dialog.accept(); });
  await page.goto(new URL(path, ADDRESS).href); await page.locator('main').first().waitFor();
  const cdp = await context.newCDPSession(page);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const middle = async (locator) => { await locator.scrollIntoViewIfNeeded(); await pause(200); const { x, y, width, height } = await locator.boundingBox(); return [x + width / 2, y + height / 2]; };
  const hand = {
    async tap(target) { const at = Array.isArray(target) ? target : await middle(target); await touch('touchStart', [at]); await pause(50); await touch('touchEnd', []); await pause(400); },
    async drag(from, to, { hold = 0, steps = 12 } = {}) {
      await touch('touchStart', [from]); await pause(hold || 30);
      for (let i = 1; i <= steps; i++) { await touch('touchMove', [[from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]]); await pause(25); }
      await pause(250); await touch('touchEnd', []); await pause(500);
    },
    async pinch([x, y], from, to) {
      const at = (gap) => [[x - gap, y], [x + gap, y]];
      await touch('touchStart', at(from)); await pause(40);
      for (let i = 1; i <= 12; i++) { await touch('touchMove', at(from + ((to - from) * i) / 12)); await pause(25); }
      await touch('touchEnd', []); await pause(600);
    },
    middle,
  };
  return { page, hand, asked };
}
const give = async (page, ...names) => { await page.locator('[data-files-from]').first().waitFor({ state: 'attached' }); await page.locator('input[type=file]').first().setInputFiles(names.map((name) => ({ name, mimeType: name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg', buffer: readFileSync(`${SAMPLES}/${name}`) }))); };
/** What is in front, and Chrome again if it is something else. */
const front = async () => { const top = /\{[^ ]+ [^ ]+ ([^ ]+)/.exec(sh('dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"'))?.[1] ?? '?'; if (!top.startsWith('com.android.chrome')) { sh('am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n com.android.chrome/com.google.android.apps.chrome.Main'); await pause(2500); } return top; };
const fits = (page) => page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, Math.round(visualViewport.height), innerHeight, +visualViewport.scale.toFixed(2), Math.round(scrollY)]);
const tool = (page, name) => page.locator(`button[data-tool=${name}]`);

const WORDS = 'signed here again';
/** What the box hears, so that a lost letter can be found. */
const SPY = `(() => { window.heard = []; const from = performance.now(); for (const type of ['focusin', 'focusout', 'compositionstart', 'compositionend', 'beforeinput', 'input', 'pointerdown']) addEventListener(type, (event) => { const box = event.target; heard.push([Math.round(performance.now() - from), type, event.inputType ?? '', event.data ?? '', String(box.value ?? box.tagName ?? '').slice(-24), box.selectionStart ?? -1].join('|')); }, { capture: true }); visualViewport.addEventListener('resize', () => heard.push([Math.round(performance.now() - from), 'resize', Math.round(visualViewport.height)].join('|'))); })()`;
const same = (one, other) => one.toLowerCase() === other.toLowerCase();
const tally = {};
/** The keyboard takes its time, and what is typed before it listens is lost, whatever the page does. */
async function ready() { let times = 0; for (let n = 0; n < 40 && times < 3; n++) { times = isKeyboardUp() ? times + 1 : 0; await pause(250); } await pause(800); return times === 3; }
async function trial(name, page, times, place) {
  for (let n = 1; n <= times; n++) {
    try {
      await place(n); const up = await ready(); await page.evaluate('heard.length = 0'); await type(WORDS); await pause(500);
      const [text, heard] = await page.evaluate(() => [document.activeElement?.value ?? '', window.heard]);
      // What the keyboard has handed over, whatever has become of it in the box.
      let done = ''; let open = ''; for (const line of heard) { const [, type, kind, data] = line.split('|'); if (type === 'beforeinput') { if (kind === 'insertCompositionText') open = data; else if (kind === 'insertText') done += data; } else if (type === 'compositionend') { done += open; open = ''; } }
      const came = done + open; const isRight = same(text.trim(), WORDS); (tally[name] ??= []).push(isRight ? 'right' : same(came.trim(), text.trim()) ? 'keyboard' : 'PAGE');
      console.log(`  ${name} ${n}: ${JSON.stringify(text)}${isRight ? '' : ` WRONG, the keyboard gave ${JSON.stringify(came)}`}${up ? '' : ' (no keyboard)'}`);
      if (!isRight) { console.log(heard.slice(0, 70).map((line) => `      ${line}`).join('\n')); await shot(`${name}-${n}`); }
    } catch (error) { (tally[name] ??= []).push('failed'); console.log(`  ${name} ${n}: FAILED ${String(error).slice(0, 200).replace(/\s+/g, ' ')}`); }
  }
}
const away = async (page) => { await page.evaluate(() => document.activeElement?.blur()); await pause(900); };
for (let round = 1; round <= 4; round++) {
  try {
    const plain = await open('/licenses.txt').catch(() => open('/diff')); await plain.page.evaluate(() => { document.body.innerHTML = '<main style="height: 2000px"></main>'; }); await plain.page.evaluate(SPY);
    await trial('plain', plain.page, 3, async (n) => { await away(plain.page); await plain.page.evaluate((n) => { document.querySelector('textarea')?.remove(); const box = document.createElement('textarea'); box.autocomplete = 'off'; box.spellcheck = false; box.style.cssText = `position: absolute; top: ${100 + n * 90}px; left: 20px; width: 300px; height: 80px; font-size: 16px`; document.body.append(box); }, n); await plain.hand.tap([150, 140 + n * 90]); });
    await plain.page.close();
    const { page, hand } = await open('/pdf-sign'); await page.evaluate(SPY); await give(page, 'form-styles.pdf'); await page.locator('.paper canvas').first().waitFor();
    const beside = async (share) => { await hand.tap(tool(page, 'text')); const paper = await page.locator('.paper').first().boundingBox(); const innerH = await page.evaluate(() => innerHeight); await hand.tap([paper.x + paper.width * 0.55, Math.min(paper.y + paper.height * share, innerH - 120)]); };
    await trial('draft, first', page, 1, () => beside(0.86));
    await trial('draft, next', page, 2, async (n) => { await away(page); await page.evaluate(() => scrollTo(0, 0)); await pause(300); await beside(0.86 + n * 0.04); });
    await trial('field', page, 2, async (n) => { await away(page); await hand.tap(tool(page, 'select')); await hand.tap(page.locator('input[data-field], textarea[data-field], [data-field] input').nth(n + round)); });
    await page.close();
    const other = await open('/annotate'); await other.page.evaluate(SPY); await give(other.page, 'photo.jpg'); await other.page.locator('canvas').first().waitFor(); await pause(1500);
    await trial('annotate', other.page, 2, async (n) => { await away(other.page); await other.hand.tap(tool(other.page, 'text')); const { x, y, width, height } = await other.page.locator('canvas').first().boundingBox(); await other.hand.tap([x + width * 0.15, y + height * (0.1 + n * 0.2)]); });
    await other.page.close();
    const texts = await open('/diff'); await texts.page.evaluate(SPY);
    await trial('diff', texts.page, 2, async (n) => { await away(texts.page); const box = texts.page.getByRole('textbox').nth(n - 1); await texts.hand.tap(box); });
    await texts.page.close();
  } catch (error) { console.log(`round ${round}: STOPPED ${String(error).slice(0, 300)}`); }
}
for (const [name, all] of Object.entries(tally)) console.log(`TALLY ${name}: ${all.filter((one) => one === 'right').length} of ${all.length}; lost by the keyboard ${all.filter((one) => one === 'keyboard').length}, by the page ${all.filter((one) => one === 'PAGE').length}, failed ${all.filter((one) => one === 'failed').length}`);
console.log('errors', errors);
process.exit(0);
