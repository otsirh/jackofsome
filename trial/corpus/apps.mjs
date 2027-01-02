// Two things that README says nobody has tried on a real Android: sharing files of every type from Chrome, and the site inside another app (a WebView).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { _android as android } from '@playwright/test';
const { ADDRESS, OUT } = process.env;
mkdirSync(OUT, { recursive: true });
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 2 ** 26 });
const shot = (name) => writeFileSync(`${OUT}/${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 2 ** 26 }));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const step = async (what, act) => { const from = Date.now(); try { const said = await act(); console.log(`${what}: ${JSON.stringify(said ?? 'done')} (${Date.now() - from} ms)`); return said; } catch (error) { console.log(`${what}: FAILED ${String(error).slice(0, 500)}`); shot(`failed-${what.replace(/\W+/g, '-').slice(0, 40)}`); } };
const front = () => (/mCurrentFocus=Window\{\S+ \S+ ([^}]+)\}/.exec(adb('shell', 'dumpsys window')) ?? [])[1] ?? 'unknown';
const words = () => { try { adb('shell', 'uiautomator dump /sdcard/ui.xml'); return [...adb('shell', 'cat /sdcard/ui.xml').matchAll(/ (?:text|content-desc)="([^"]+)"/g)].map(([, text]) => text).slice(0, 30); } catch (error) { return [`no words: ${String(error).slice(0, 80)}`]; } };
const back = async () => { adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await wait(1500); };
const aPdf = async () => { const { PDFDocument, StandardFonts } = await import('@cantoo/pdf-lib'); const doc = await PDFDocument.create(); const sheet = doc.addPage([595, 842]); sheet.drawText('A contract', { x: 50, y: 750, size: 20, font: await doc.embedFont(StandardFonts.Helvetica) }); return { name: 'contract.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }; };
const [device] = await android.devices();
console.log('device', device.model(), device.serial(), 'Android', adb('shell', 'getprop ro.build.version.release').trim());
adb('shell', 'echo "chrome --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line; am set-debug-app --persistent com.android.chrome');
const context = await device.launchBrowser({ acceptDownloads: true, viewport: null, hasTouch: true });
console.log('Chrome', context.browser()?.version());
const page = await context.newPage();
await step('open', async () => { await page.goto(`${ADDRESS}/pdf-sign`); await page.locator('[data-files-from]').first().waitFor({ state: 'attached', timeout: 60000 }); await page.locator('input[type=file]').first().setInputFiles(await aPdf()); await page.getByRole('region').first().waitFor({ timeout: 60000 }); });
await step('the buttons of the tool', () => page.locator('button').evaluateAll((all) => all.filter((one) => one.offsetParent).map((one) => one.getAttribute('aria-label') || one.textContent).slice(-6)));
await step('a cross on the page, so that there is work', async () => { await page.locator('[data-tool=cross]').tap(); await page.locator('.paper').first().tap({ position: { x: 100, y: 100 } }); return page.locator('[data-item]').count(); });
await step('Share', async () => { await page.getByRole('button', { name: 'Share', exact: true }).first().tap(); await wait(4000); shot('sheet'); return [front(), words()]; });
await step('the sheet is closed', async () => { await back(); return [front(), await page.locator('.notice, [role=alert]').allInnerTexts()]; });
// Every type that the tools make, and a few beside them.
await page.goto(`${ADDRESS}/robots.txt`); await page.goto(ADDRESS);
const types = [['a.pdf', 'application/pdf'], ['a.png', 'image/png'], ['a.jpg', 'image/jpeg'], ['a.webp', 'image/webp'], ['a.json', 'application/json'], ['a.txt', 'text/plain'], ['a.csv', 'text/csv'], ['a.zip', 'application/zip']];
for (const [name, type] of types) {
  await step(`share ${name} (${type})`, async () => {
    await page.evaluate(([name, type]) => { document.querySelector('#try')?.remove(); window.said = 'nothing yet'; const button = Object.assign(document.createElement('button'), { id: 'try', textContent: 'try' }); button.style.cssText = 'position:fixed;inset:0 0 auto 0;height:120px;z-index:9999'; button.onclick = () => { const file = new File([new Uint8Array(2000)], name, { type }); navigator.share({ files: [file] }).then(() => { window.said = 'taken'; }, (error) => { window.said = `${error.name}: ${error.message}`; }); }; document.body.append(button); }, [name, type]);
    const can = await page.evaluate(([name, type]) => navigator.canShare({ files: [new File([], name, { type })] }), [name, type]);
    await page.locator('#try').tap(); await wait(2500); const where = front(); const isSheet = !/chrome\/(org|com)\.(chromium|google)\.\S*(ChromeTabbedActivity|Main)/.test(where); if (isSheet) { if (name === 'a.json') shot('sheet-json'); await back(); }
    return { can, where: where.split('/').pop(), said: await page.evaluate(() => window.said) };
  });
}
await context.close();
// The site in a view inside another app.
console.log('\nviews:', adb('shell', 'pm list packages').split('\n').filter((line) => /webview/i.test(line)).join(' ').trim());
await step('the site in an app', async () => { adb('shell', `am start -W -a android.intent.action.VIEW -d ${ADDRESS}/pdf-sign -n org.chromium.webview_shell/.WebViewBrowserActivity`); await wait(6000); return front(); });
const view = await step('its view', async () => { const found = await device.webView({ pkg: 'org.chromium.webview_shell' }, { timeout: 60000 }); globalThis.inside = await found.page(); return found.pkg(); });
if (view) {
  const inside = globalThis.inside; const log = []; inside.on('console', (message) => message.type() === 'error' && log.push(message.text().slice(0, 200))); inside.on('pageerror', (error) => log.push(`PAGEERROR ${String(error).slice(0, 200)}`));
  await step('what it is called', () => inside.evaluate(() => [navigator.userAgent, 'canShare' in navigator, 'serviceWorker' in navigator, innerWidth]));
  await step('what the site says', async () => { await inside.locator('.shell-notice').first().waitFor({ timeout: 15000 }); shot('inside'); return inside.locator('.shell-notice').allInnerTexts(); });
  await step('the button that copies the address', async () => { await inside.locator('.shell-notice button').first().tap(); await wait(800); return inside.locator('.shell-notice').allInnerTexts(); });
  await step('a PDF is opened', async () => { await inside.locator('input[type=file]').first().setInputFiles(await aPdf()); await inside.getByRole('region').first().waitFor({ timeout: 60000 }); });
  await step('a cross', async () => { await inside.locator('[data-tool=cross]').tap(); await inside.locator('.paper').first().tap({ position: { x: 100, y: 100 } }); return inside.locator('[data-item]').count(); });
  await step('the notice is closed', async () => { await inside.locator('.shell-notice button').last().tap(); await wait(500); return inside.locator('.shell-notice').count(); });
  await step('Download', async () => { await inside.getByRole('button', { name: 'Download PDF' }).tap(); await wait(5000); shot('inside-download'); return { front: front(), says: await inside.locator('.shell-notice, [role=alert]').allInnerTexts(), address: inside.url(), stillThere: await inside.locator('[data-item]').count(), files: adb('shell', 'ls -la /sdcard/Download').trim().split('\n').slice(1) }; });
  console.log('said', [...new Set(log)].slice(0, 10));
}
await device.close();
process.exit(0);
