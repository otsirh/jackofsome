// One process: takes the files of a list through the engines of all four PDF tools, in Node, and says what comes of each. ROOT, LIST (path<TAB>password), FROM, STEP (every n-th), OUT (a folder), ONLY (names of steps).
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'; import { createHash } from 'node:crypto'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const { ROOT, LIST, OUT } = process.env as Record<string, string>; const [FROM, STEP] = [Number(process.env.FROM ?? 0), Number(process.env.STEP ?? 1)]; const ONLY = process.env.ONLY?.split(',');

const { createServer } = await import(`${ROOT}/node_modules/vite/dist/node/index.js`);
const PDFJS = `${ROOT}/node_modules/pdfjs-dist`;
// The site's addresses of fonts, tables and decoders lead to the files themselves. pdf.js reads them with this.
const { readFile } = fs.promises; fs.promises.readFile = ((path: any, ...more: any[]) => (readFile as any)(typeof path === 'string' && path.startsWith('file://') ? fileURLToPath(path).replace('/pdfjs-dist/pdf/', '/pdfjs-dist/') : path, ...more)) as any;
const { createCanvas: nodeCanvas } = await import(`${ROOT}/node_modules/@napi-rs/canvas/index.js`);
const server = await createServer({ root: ROOT, configFile: false, define: { 'import.meta.env.TOOL_ASSETS': JSON.stringify(PDFJS.slice(1)) }, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
const at = (path: string) => server.ssrLoadModule(path);
Object.assign(globalThis, { document: { baseURI: 'file:///', documentElement: { lang: 'en' }, createElement: (name: string) => { if (name !== 'canvas') throw new Error(`no <${name}> here`); return nodeCanvas(1, 1); } }, addEventListener() {}, postMessage() {} });
const { REFUSING } = await at('/packages/pdf/src/endless.ts'); const { tellLanguages, tellUnknown } = await at('/packages/pdf/src/letters.ts'); const { areCounted, markUnnamed } = await at('/packages/pdf/src/unnamed.ts');
const BEHIND = `(${tellLanguages})(PartialEvaluator);\n(${markUnnamed})(PartialEvaluator, IdentityToUnicodeMap, ${areCounted}, FontRendererFactory);\n(${tellUnknown})(PartialEvaluator);\n${REFUSING}`;
await import(`data:text/javascript;base64,${Buffer.from(`${readFileSync(`${PDFJS}/legacy/build/pdf.worker.min.mjs`, 'utf8')}\n${BEHIND}\n//# sourceURL=worker`).toString('base64')}`);
const pdfjs = await import(`${PDFJS}/legacy/build/pdf.mjs`); pdfjs.setVerbosityLevel?.(0);
const { load, save } = await at('/packages/pdf/src/write.ts'); const { openDocument, checkSaving, OpenError } = await at('/packages/pdf/src/open.ts');
const { assemble } = await at('/tools/pdf-pages/src/engine/assemble.ts'); const { StillThereError } = await at('/tools/pdf-pages/src/engine/pages.ts');
const { exportPdf, LeftOutError } = await at('/tools/pdf-sign/src/engine/export.ts'); const { readPage } = await at('/tools/pdf-sign/src/engine/read.ts'); const { loadFont } = await at('/tools/pdf-sign/test/font-files.ts');
const out = (...words: unknown[]) => process.stdout.write(`${words.join(' ')}\n`); const plain = (text: unknown) => (JSON.stringify(text) ?? 'undefined').replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const { OPS } = pdfjs; const original = readFileSync(LIST, 'utf8').trim().split('\n')[0]!.split('\t')[0]!; const made = `${OUT}/0-redact.pdf`;
for (const [which, file] of Object.entries({ original, made })) for (const order of [[3], [1, 2, 3], [3, 3]]) {
  out(`\n######## ${which}, pages ${order.join(', ')}`); const opened = await openDocument(new Uint8Array(readFileSync(file)), '');
  for (const number of order) {
    const page = await opened.doc.getPage(number); const { items } = await page.getTextContent(); if (number !== 3) { out('page', number, items.length, 'items'); await page.getOperatorList(); continue; }
    const near = items.findIndex((item: any) => item.str?.includes('2022 Ama')); for (const item of items.slice(Math.max(0, near - 1), near + 3)) out('  item', plain(item.str), item.fontName, 'w', item.width, plain(item.transform));
    out('  unknown in the text:', items.filter((item: any) => item.str?.includes('\ufffd')).map((item: any) => `${plain(item.str.slice(0, 60))} ${item.fontName}`).slice(0, 12).join(' ; '));
    const { fnArray, argsArray } = await page.getOperatorList(); let font = ''; const glyphs: any[] = [];
    for (const [i, code] of fnArray.entries()) { if (code === OPS.setFont) font = argsArray[i][0]; const list = [argsArray[i]?.[0], argsArray[i]?.[2]].find((one) => Array.isArray(one) && one.some((g: any) => g && typeof g === 'object' && 'fontChar' in g)); if (list && code !== OPS.setFont) { glyphs.push({ i, font, unicode: '|' }); for (const g of list) glyphs.push(typeof g === 'object' ? { ...g, font, i } : { unicode: '', gap: g }); } }
    const text = glyphs.map((g) => (g.unicode === '' ? '\u0001' : g.unicode[0] ?? '\u0002')).join(''); for (let from = text.indexOf('2022'), many = 0; from >= 0 && many < 4; from = text.indexOf('2022', from + 1), many++) out('  drawn', plain(text.slice(from, from + 46)), glyphs[from].font, glyphs.slice(from, from + 46).filter((g) => /[zn\ufffd]/.test(g.unicode)).map((g) => `${plain(g.unicode)} char ${plain(g.fontChar)} w${g.width} in ${g.font} at ${g.i}`).join(' ; '));
    out('  letters z drawn:', glyphs.filter((g) => g.unicode === 'z').length, 'unknown:', glyphs.filter((g) => g.unicode === '\ufffd').length, 'fonts of z:', [...new Set(glyphs.filter((g) => g.unicode === 'z').map((g) => g.font))].join(' '));
    for (const name of new Set(glyphs.map((g) => g.font))) { if (!name) continue; const f = page.commonObjs.get(name); out('   font', name, f.name, f.loadedName, 'missing', f.missingFile, 'composite', f.composite); }
  }
  opened.close();
}
// The dictionaries of the fonts on page 3, before and after.
const { PDFDocument, PDFName, PDFDict, PDFRef } = await import(`${ROOT}/node_modules/@cantoo/pdf-lib/es/index.js`).catch(() => import(`${ROOT}/node_modules/@cantoo/pdf-lib/cjs/index.js`));
for (const [which, file] of Object.entries({ original, made })) { const doc = await PDFDocument.load(readFileSync(file), { updateMetadata: false, ignoreEncryption: true, throwOnInvalidObject: false } as any); const page = doc.getPage(2).node; const fonts = (page.Resources() as any)?.lookup(PDFName.of('Font')); out(`\n######## fonts of ${which}, page 3`); if (!fonts) { out('none in the page itself'); continue; }
  for (const [key, value] of fonts.entries()) { const font: any = doc.context.lookup(value); out('  ', key, String(value), String(font).replace(/\s+/g, ' ').slice(0, 1500)); const unicode: any = font.lookup(PDFName.of('ToUnicode')); if (unicode?.contents) { const { unpacked } = await at('/packages/pdf/src/content.ts').catch(() => ({ unpacked: null })); out('     table', plain(unpacked ? Buffer.from(unpacked(unicode)).toString('latin1').replace(/\s+/g, ' ').slice(0, 2500) : 'not read')); } } }
process.exit(0);
