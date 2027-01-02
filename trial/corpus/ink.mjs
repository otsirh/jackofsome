// Holds against a real browser what the worker says of letters that nobody names: draws every letter of every font as pdf.js does, and looks for ink.
// A letter that is read as a space and has ink, or one that is read as "�" and has none, is told. ROOT, LIST, ENGINE, PAGES.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { ROOT, LIST, ENGINE = 'chromium', BEHIND_AT } = process.env; const PAGES = Number(process.env.PAGES ?? 12); const [FROM, STEP] = [Number(process.env.FROM ?? 0), Number(process.env.STEP ?? 1)];
const playwright = createRequire(`${ROOT}/package.json`)('@playwright/test');
const PDFJS = `${ROOT}/node_modules/pdfjs-dist`; const files = readFileSync(LIST, 'utf8').split('\n').filter(Boolean).map((line) => line.split('\t'));
const worker = `${readFileSync(`${PDFJS}/legacy/build/pdf.worker.min.mjs`, 'utf8')}\n${readFileSync(BEHIND_AT, 'utf8')}`;
const types = { mjs: 'text/javascript', js: 'text/javascript', html: 'text/html', pdf: 'application/pdf' };
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname); let body;
  try { body = path === '/' ? '<!doctype html><title>ink</title>' : path === '/worker.mjs' ? worker : path.startsWith('/file/') ? readFileSync(files[Number(path.slice(6))][0]) : readFileSync(`${PDFJS}${path.replace('/pdfjs', '')}`); } catch { response.writeHead(404); return response.end(); }
  response.writeHead(200, { 'content-type': types[path.split('.').at(-1)] ?? (path === '/' ? 'text/html' : 'application/octet-stream') }); response.end(body);
});
await new Promise((ready) => server.listen(0, ready)); const base = `http://localhost:${server.address().port}`;
const browser = await playwright[ENGINE].launch(); let page;
const fresh = async () => { await page?.close().catch(() => {}); page = await browser.newPage(); await page.goto(base); };
const look = async ({ index, password, pages }) => {
  const pdfjs = await import('/pdfjs/legacy/build/pdf.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = '/worker.mjs';
  const task = pdfjs.getDocument({ url: `/file/${index}`, password, verbosity: 0, cMapUrl: '/pdfjs/cmaps/', standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/' });
  const doc = await task.promise; const found = []; let letters = 0; const seen = new Set(); const SIZE = 120;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 400; const context = canvas.getContext('2d', { willReadFrequently: true });
  for (let number = 1; number <= Math.min(doc.numPages, pages); number++) {
    const sheet = await doc.getPage(number); const { fnArray, argsArray } = await sheet.getOperatorList();
    // Drawing it once brings its fonts into the page.
    const view = sheet.getViewport({ scale: 0.3 }); const paper = document.createElement('canvas'); paper.width = Math.ceil(Math.min(view.width, 900)); paper.height = Math.ceil(Math.min(view.height, 900));
    await sheet.render({ canvas: paper, viewport: view }).promise;
    let font;
    for (const [at, operation] of fnArray.entries()) {
      if (operation === pdfjs.OPS.setFont) { const name = argsArray[at][0]; font = sheet.commonObjs.has(name) ? sheet.commonObjs.get(name) : undefined; }
      if (operation !== pdfjs.OPS.showText || !font || font.isType3Font) continue;
      for (const glyph of argsArray[at][0]) {
        if (typeof glyph !== 'object' || !glyph) continue; const key = `${font.loadedName} ${glyph.fontChar} ${glyph.unicode}`; if (seen.has(key)) continue; seen.add(key); letters++;
        if (glyph.unicode !== ' ' && glyph.unicode !== '\ufffd') continue;
        let ink = 0;
        // What is not in a font that is in the file is not drawn.
        if (glyph.isInFont || font.missingFile) {
          context.fillStyle = '#fff'; context.fillRect(0, 0, 400, 400); context.fillStyle = '#000'; const face = font.systemFontInfo?.css ?? `"${font.loadedName}", ${font.fallbackName}`;
          context.font = `${font.italic ? 'italic' : 'normal'} ${font.black ? '900' : font.bold ? 'bold' : 'normal'} ${SIZE}px ${face}`; context.fillText(glyph.fontChar, 100, 250); if (glyph.accent) context.fillText(glyph.accent.fontChar, 100, 250);
          const { data } = context.getImageData(0, 0, 400, 400); for (let i = 0; i < data.length; i += 4) if (data[i] < 200) ink++;
        }
        if (glyph.unicode === ' ' ? ink > 0 : ink === 0) found.push([number, font.name, glyph.unicode === ' ' ? 'SPACE WITH INK' : 'unknown without ink', ink, [...glyph.fontChar].map((one) => one.codePointAt(0).toString(16)).join(), glyph.width, glyph.isInFont, Boolean(font.missingFile)]);
      }
    }
    sheet.cleanup();
  }
  await task.destroy(); return { found, letters };
};
let [opened, letters] = [0, 0]; await fresh();
for (const [index, [path, password]] of files.entries()) {
  if (index % STEP !== FROM) continue; const name = path.split('/').slice(-3).join('/');
  try {
    const result = await Promise.race([page.evaluate(look, { index, password, pages: PAGES }), new Promise((_, fail) => setTimeout(() => fail(new Error('NO END')), 40_000).unref())]);
    opened++; letters += result.letters; if (result.found.length) { console.log(`INK ${name}: ${result.found.length} of ${result.letters}`); for (const one of result.found.slice(0, 8)) console.log(`INK    ${JSON.stringify(one)}`); }
  } catch (error) { const text = String(error).split('\n')[0].slice(0, 110); if (/NO END|closed|crash/i.test(text)) { console.log(`INK ${name}: ${text}`); await fresh().catch(() => {}); } }
}
console.log(`INK DONE ${ENGINE} ${FROM}: opened ${opened}, letters ${letters}`); await browser.close(); server.close(); process.exit(0);
