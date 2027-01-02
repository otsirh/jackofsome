// Drives the site in a real, hidden browser. Nothing here goes into the project.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { chromium, firefox, webkit } from 'playwright-core';

export const ROOT = process.env.ROOT;
export const LAB = process.env.LAB;
export const OUT = `${LAB}/out`;
export const BASE = process.env.BASE ?? 'http://localhost:4173';
export const req = createRequire(`${ROOT}/tools/pdf-sign/package.json`);
mkdirSync(OUT, { recursive: true });

const ENGINES = { chromium, firefox, webkit };
const MIME = {
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.json': 'application/json', '.txt': 'text/plain', '.heic': 'image/heic', '.svg': 'image/svg+xml', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export async function launch(engine = process.env.ENGINE ?? 'chromium', options = {}) {
  return ENGINES[engine].launch({ headless: true, ...options });
}

export async function open(browser, path = '/', { lang = 'en', viewport = { width: 1200, height: 900 }, storage = {}, base = BASE, ...context } = {}) {
  // What goes through a service worker, `page.route` does not see. WORKER=1 lets it work.
  const ctx = await browser.newContext({ viewport, acceptDownloads: true, locale: 'en-US', serviceWorkers: process.env.WORKER ? 'allow' : 'block', ...context });
  await ctx.addInitScript(([lang, storage]) => {
    try {
      if (lang) for (const key of ['lang', 'jackofsome:shell:lang']) if (!localStorage.getItem(key)) localStorage.setItem(key, lang);
      for (const [key, value] of Object.entries(storage)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    } catch {}
  }, [lang, storage]);
  const page = await ctx.newPage();
  page.log = [];
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) page.log.push(`${message.type()}: ${message.text().slice(0, 400)}`); });
  page.on('pageerror', (error) => page.log.push(`PAGEERROR: ${String(error?.stack ?? error).slice(0, 600)}`));
  page.on('dialog', (dialog) => { page.log.push(`DIALOG ${dialog.type()}: ${dialog.message()}`); void dialog.accept().catch(() => {}); });
  await page.goto(base + path, { waitUntil: 'load' });
  return page;
}

export function payload(path, name = basename(path)) {
  return { name, mimeType: MIME[extname(name).toLowerCase()] ?? 'application/octet-stream', buffer: readFileSync(path) };
}

/** Gives files to the visible drop zone's hidden input. */
export async function give(page, ...paths) {
  const input = page.locator('input[type=file]').first();
  await input.setInputFiles(paths.map((path) => (typeof path === 'string' ? payload(path) : path)));
}

/** Drops files on an element, as a drag from Finder does. */
export async function drop(page, selector, files) {
  const data = files.map((file) => (typeof file === 'string' ? payload(file) : file)).map(({ name, mimeType, buffer }) => ({ name, mimeType, base64: buffer.toString('base64') }));
  const transfer = await page.evaluateHandle((data) => {
    const transfer = new DataTransfer();
    for (const { name, mimeType, base64 } of data) transfer.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type: mimeType }));
    return transfer;
  }, data);
  await page.dispatchEvent(selector, 'dragenter', { dataTransfer: transfer });
  await page.dispatchEvent(selector, 'dragover', { dataTransfer: transfer });
  await page.dispatchEvent(selector, 'drop', { dataTransfer: transfer });
}

export async function download(page, click, name) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click()]);
  const path = `${OUT}/${name ?? file.suggestedFilename()}`;
  await file.saveAs(path);
  return { path, name: file.suggestedFilename() };
}

export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const shot = (page, name, options = {}) => page.screenshot({ path: `${OUT}/${name}.png`, ...options });

/** Text and positions of a PDF, read with the project's own pdf.js in Node. */
export async function readPdf(path, options = {}) {
  const { getDocument } = await import(createRequire(`${ROOT}/packages/pdf/package.json`).resolve('pdfjs-dist/legacy/build/pdf.mjs'));
  const doc = await getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0, ...options }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const text = await page.getTextContent();
    const ops = await page.getOperatorList();
    pages.push({ view: page.view, rotate: page.rotate, items: text.items.filter((i) => i.str?.trim()).map((i) => ({ str: i.str, x: Math.round(i.transform[4]), y: Math.round(i.transform[5]), size: Math.round(Math.hypot(i.transform[2], i.transform[3])) })), images: ops.fnArray.filter((fn) => fn === 85 || fn === 86).length });
  }
  return pages;
}
export { readFileSync, writeFileSync };
