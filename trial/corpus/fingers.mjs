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

const PARTS = {
  async 'pdf-sign'() {
    const { page, hand } = await open('/pdf-sign'); await give(page, 'form-styles.pdf'); await page.locator('.paper canvas').first().waitFor();
    const field = page.locator('input[data-field], textarea[data-field], [data-field] input').first();
    await step('sign: a tap on a field', async () => { await hand.tap(field); await pause(1500); return { up: isKeyboardUp(), view: await fits(page), on: await page.evaluate(() => document.activeElement?.tagName) }; });
    await step('sign: words with the keyboard of the phone', async () => { await type('hello world<<'); return field.inputValue().catch((error) => String(error).slice(0, 80)); });
    await step('sign: the keyboard away', async () => { sh('input keyevent 111'); await pause(800); return { up: isKeyboardUp(), view: await fits(page) }; });
    await step('sign: a text on the page', async () => {
      await hand.tap(tool(page, 'text')); const innerH = await page.evaluate(() => innerHeight); const paper = await page.locator('.paper').first().boundingBox();
      await hand.tap([paper.x + paper.width * 0.6, Math.min(paper.y + paper.height * 0.86, innerH - 90)]); await pause(1500);
      const up = isKeyboardUp(); await type('signed here'); return { up, draft: await page.locator('[data-draft]').count(), text: await page.evaluate(() => document.activeElement?.value ?? document.activeElement?.textContent), view: await fits(page) };
    });
    await step('sign: a tap beside it', async () => { sh('input keyevent 111'); await pause(600); const paper = await page.locator('.paper').first().boundingBox(); await hand.tap([paper.x + paper.width * 0.15, Math.min(paper.y + paper.height * 0.93, (await page.evaluate(() => innerHeight)) - 40)]); await pause(600); return { items: await page.locator('[data-item]').count(), draft: await page.locator('[data-draft]').count(), up: isKeyboardUp() }; });
    await step('sign: it goes along with the finger', async () => { await hand.tap(tool(page, 'select')); const item = page.locator('[data-item]').first(); const before = await item.boundingBox(); const from = await hand.middle(item); await hand.drag(from, [from[0] - 40, from[1] + 90]); const after = await item.boundingBox(); return [Math.round(after.x - before.x), Math.round(after.y - before.y)]; });
    await step('sign: two fingers enlarge the page', async () => { await hand.pinch([200, 420], 40, 120); const view = await fits(page); await hand.pinch([200, 420], 150, 30); return [view, await fits(page)]; });
    await step('sign: download', async () => { await hand.tap(page.getByRole('button', { name: 'Download PDF' })); await pause(5000); await shot('opened'); return [sh('ls /sdcard/Download'), await front()]; });
    await step('sign: on its side', async () => { sh('settings put system user_rotation 1'); await pause(2500); const view = await fits(page); const items = await page.locator('[data-item]').count(); return { view, items }; });
    sh('settings put system user_rotation 0'); await pause(1500);
    await page.close();
  },
  async annotate() {
    const { page, hand } = await open('/annotate'); await give(page, 'photo.jpg'); await page.locator('canvas').first().waitFor(); await pause(1500);
    const area = async () => page.locator('canvas').first().boundingBox();
    await step('annotate: an arrow', async () => { const { x, y, width, height } = await area(); const before = await fits(page); await hand.drag([x + width * 0.2, y + height * 0.3], [x + width * 0.7, y + height * 0.6]); return { shapes: await page.locator('[data-shape]').count(), moved: (await fits(page))[4] - before[4] }; });
    await step('annotate: a box', async () => { await hand.tap(tool(page, 'box')); const { x, y, width, height } = await area(); await hand.drag([x + width * 0.3, y + height * 0.5], [x + width * 0.6, y + height * 0.85]); return page.locator('[data-shape]').count(); });
    await step('annotate: a text', async () => { await hand.tap(tool(page, 'text')); const { x, y, width, height } = await area(); await hand.tap([x + width * 0.3, y + height * 0.2]); await pause(1500); const up = isKeyboardUp(); await type('look at this'); return { up, says: await page.evaluate(() => document.activeElement?.value ?? document.activeElement?.textContent), view: await fits(page) }; });
    await step('annotate: done with it', async () => { sh('input keyevent 111'); await pause(600); const { x, y, width, height } = await area(); await hand.tap([x + width * 0.9, y + height * 0.95]); return { shapes: await page.locator('[data-shape]').count(), up: isKeyboardUp() }; });
    await step('annotate: two fingers', async () => { const { x, y, width, height } = await area(); await hand.pinch([x + width / 2, y + height / 2], 30, 100); return { view: await fits(page), shapes: await page.locator('[data-shape]').count() }; });
    await step('annotate: download', async () => { await hand.tap(page.getByRole('button', { name: 'Download', exact: true })); await pause(5000); await shot('opened'); return [sh('ls /sdcard/Download'), await front()]; });
    await page.close();
  },
  async 'pdf-redact'() {
    const { page, hand } = await open('/pdf-redact'); await give(page, 'three.pdf'); await page.locator('.paper canvas').first().waitFor(); await pause(1000);
    await step('redact: a box', async () => { const paper = await page.locator('.paper').first().boundingBox(); const top = Math.max(paper.y, 130); const before = await fits(page); await hand.drag([paper.x + 40, top + 60], [paper.x + 220, top + 160]); return { boxes: await page.locator('[data-box]').count(), moved: (await fits(page))[4] - before[4] }; });
    await step('redact: after a rest', async () => { const paper = await page.locator('.paper').first().boundingBox(); const top = Math.max(paper.y, 130); await hand.drag([paper.x + 40, top + 200], [paper.x + 220, top + 260], { hold: 700 }); return { boxes: await page.locator('[data-box]').count(), view: await fits(page) }; });
    await step('redact: download', async () => { await hand.tap(page.getByRole('button', { name: 'Download PDF' })); await pause(7000); return [sh('ls /sdcard/Download'), await page.evaluate(() => [...document.querySelectorAll('[role=status], [role=alert], .notice')].map((one) => one.innerText.trim().replace(/\s+/g, ' ')).filter(Boolean).join(' | ').slice(0, 300))]; });
    await page.close();
  },
  async 'pdf-pages'() {
    const { page, hand } = await open('/pdf-pages'); await give(page, 'three.pdf'); await page.locator('li[data-number="3"]').waitFor(); await pause(1500);
    await step('pages: a page to another place', async () => { const names = () => page.locator('li[data-number]').evaluateAll((all) => all.map((one) => one.innerText.trim().replace(/\s+/g, ' ').slice(0, 24))); const before = await names(); const from = await hand.middle(page.locator('li[data-number="1"]')); const to = await page.locator('li[data-number="2"]').boundingBox(); await hand.drag(from, [to.x + to.width * 0.9, to.y + to.height / 2], { hold: 800, steps: 20 }); return [before, await names()]; });
    await step('pages: scrolled with a finger', async () => { const before = await fits(page); await hand.drag([200, 600], [200, 250], { steps: 8 }); return [(await fits(page))[4] - before[4]]; });
    await page.close();
  },
  async texts() {
    const { page, hand } = await open('/diff');
    await step('diff: words with the keyboard of the phone', async () => { const box = page.getByRole('textbox').first(); await hand.tap(box); await pause(1500); await type('the old one'); return [await box.inputValue(), await fits(page)]; });
    await page.close();
    const { page: other, hand: otherHand } = await open('/json');
    await step('json: words with the keyboard of the phone', async () => { const box = other.getByRole('textbox').first(); await otherHand.tap(box); await pause(1500); await type('true'); return [await box.inputValue(), await other.evaluate(() => [...document.querySelectorAll('[role=status], [role=alert], .notice, [aria-live]')].map((one) => one.innerText.trim()).filter(Boolean).join(' | ').slice(0, 200))]; });
    await other.close();
  },
  async picker() {
    const { page, hand } = await open('/pdf-sign');
    await step('picker: opens', async () => { await hand.tap(page.getByRole('button', { name: 'Choose a PDF' })); await pause(4000); return sh('dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"').slice(0, 160); });
    await step('picker: a file in it', async () => { const all = windows(); const file = all.find(({ text, says }) => /three\.pdf/.test(text + says)); if (!file) return ['not seen', all.map(({ text, says }) => text || says).filter(Boolean).slice(0, 40)]; pressAt(file); await pause(5000); return [await page.locator('.paper').count(), await page.evaluate(() => document.body.innerText.slice(0, 200).replace(/\s+/g, ' '))]; });
    await step('back with work on it', async () => { await hand.tap(tool(page, 'check')); await hand.tap([200, 400]); const items = await page.locator('[data-item]').count(); sh('input keyevent 4'); await pause(2500); return { items, top: sh('dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"').slice(0, 120), still: await Promise.race([page.locator('[data-item]').count(), pause(4000).then(() => 'no answer')]) }; });
    await step('away and here again', async () => { sh('input keyevent 3'); await pause(3000); sh('am start -a android.intent.action.MAIN -n com.android.chrome/com.google.android.apps.chrome.Main'); await pause(3000); return page.locator('[data-item]').count(); });
    await page.close();
  },
};
/** What Chrome and the phone ask of their own accord. */
async function clear() {
  for (let times = 0; times < 4; times++) {
    const button = windows().find(({ text }) => /^(No thanks|Don.t allow|Not now|Got it|Skip|No, thanks|Use without an account)$/i.test(text));
    if (!button) return; console.log(`    asked: “${button.text}”`); pressAt(button); await pause(1500);
  }
}
{ const { page } = await open('/'); await pause(6000); await clear(); await shot('begun'); await page.close(); }
for (const [name, act] of Object.entries(PARTS)) {
  if (ONLY && !ONLY.split(' ').includes(name)) continue;
  console.log(`=== ${name}`);
  try { await act(); } catch (error) { console.log(`  STOPPED: ${String(error).split('\n').slice(0, 3).join(' ').slice(0, 300)}`); await shot(`${name}-stopped`); }
}
console.log('errors', [...new Set(errors)].slice(0, 20));
await Promise.race([device.close(), pause(8000)]);
process.exit(0);
