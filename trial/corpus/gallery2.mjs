// Every tool with something in it, as a person sees it. BASE, ENGINE, LANGS (bg), VARIANTS (desktop-light …), ONLY (tool), OUTDIR
import { launch, open, give, LAB, pause } from './lab.mjs'; import { mkdirSync } from 'node:fs';
const { ENGINE = 'chromium', SITE_LANG = 'bg', VARIANTS = 'desktop-light desktop-dark phone-light phone-dark', ONLY, OUTDIR = `${LAB}/out/gallery` } = process.env; mkdirSync(OUTDIR, { recursive: true });
const S = (n) => `${LAB}/samples/${n}`; const browser = await launch(ENGINE);
const region = (page, n = 1) => page.locator('[role=region]').nth(n - 1);
const press = async (page, name) => { const b = page.getByRole('button', { name, exact: true }).first(); if (await b.count()) await b.click({ timeout: 4000 }).catch(() => {}); };
const click = async (page, area, x, y) => { const b = await area.boundingBox(); await page.mouse.click(b.x + b.width * x, b.y + b.height * y); };
const drag = async (page, area, a, b) => { const r = await area.boundingBox(); await page.mouse.move(r.x + r.width * a[0], r.y + r.height * a[1]); await page.mouse.down(); for (let i = 1; i <= 6; i++) await page.mouse.move(r.x + r.width * (a[0] + (b[0] - a[0]) * i / 6), r.y + r.height * (a[1] + (b[1] - a[1]) * i / 6)); await page.mouse.up(); };
const work = {
  home: async () => {},
  annotate: async (page) => { await give(page, S('corners.png')); await pause(900); const image = page.locator('main canvas').first(); await page.locator('main button').nth(1).click().catch(() => {}); await drag(page, image, [.2, .2], [.6, .5]); },
  diff: async (page) => { const t = page.locator('main textarea'); await t.nth(0).fill('Наем: 500 лв.\nПлаща се до 5-о число.\nДепозит: два наема\nСрок: една година'); await t.nth(1).fill('Наем: 550 лв.\nПлаща се до 10-о число.\nДепозит: два наема\nСрок: две години\nЖивотни: не'); await pause(700); },
  json: async (page) => { await page.locator('main textarea').first().fill('{"name":"Иван","tags":["a","b",{"c":1.50}],"ok":true,"none":null,"text":"ред\\nред"}'); await pause(700); },
  'json-wrong': async (page) => { await page.locator('main textarea').first().fill('{"name":"Иван",\n "tags":["a","b",}'); await pause(700); },
  'pdf-compress': async (page) => { await give(page, S('c-jpeg.pdf')); await pause(3000); },
  'pdf-pages': async (page) => { await give(page, S('three.pdf'), S('corners.png')); await pause(2500); },
  'pdf-redact': async (page) => { await give(page, S('three.pdf')); await region(page).waitFor(); await pause(1500); await drag(page, region(page), [.1, .04], [.5, .1]); },
  'pdf-sign': async (page) => { await give(page, S('form-styles.pdf')); await region(page).waitFor(); await pause(1800); const field = region(page).locator('input[type=text], textarea').first(); if (await field.count()) await field.fill('Мария Петрова'); },
  resize: async (page) => { await give(page, S('photo.jpg'), S('corners.png')); await pause(1800); },
};
for (const variant of VARIANTS.split(' ')) for (const [tool, run] of Object.entries(work)) {
  if (ONLY && !ONLY.split(' ').includes(tool)) continue; const [size, scheme] = variant.split('-'); const phone = size === 'phone'; const low = size === 'low';
  const page = await open(browser, tool === 'home' ? '/' : `/${tool.split('-wrong')[0]}`, { lang: SITE_LANG, colorScheme: scheme, viewport: phone ? { width: 390, height: 760 } : low ? { width: 844, height: 390 } : { width: 1280, height: 860 }, deviceScaleFactor: phone || low ? 2 : 1, ...(ENGINE !== 'firefox' && (phone || low) ? { isMobile: true, hasTouch: true } : {}) });
  page.setDefaultTimeout(12000);
  try { if (tool !== 'home') await page.locator('main input[type=file], main textarea').first().waitFor({ state: 'attached' }); await run(page); } catch (e) { console.log(`${variant} ${tool}: ${String(e.message).split('\n')[0]}`); }
  await page.screenshot({ path: `${OUTDIR}/${ENGINE}-${variant}-${tool}.png` }); if (page.log.length) console.log(`${variant} ${tool} LOG`, page.log.slice(0, 3)); await page.context().close();
}
await browser.close();
