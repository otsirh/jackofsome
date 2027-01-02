// One process: takes the files of a list through the engines of all four PDF tools, in Node, and says what comes of each. ROOT, LIST (path<TAB>password), FROM, STEP (every n-th), OUT (a folder), ONLY (names of steps).
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'; import { createHash } from 'node:crypto'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const { ROOT, LIST, OUT } = process.env as Record<string, string>; const [FROM, STEP] = [Number(process.env.FROM ?? 0), Number(process.env.STEP ?? 1)]; const ONLY = process.env.ONLY?.split(',');
mkdirSync(OUT, { recursive: true });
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
const compressor = await at('/tools/pdf-compress/src/engine/compress.ts'); const { encodeJpeg } = await at('/tools/pdf-compress/src/engine/encode.ts'); const { shrink } = await at('/tools/pdf-compress/src/engine/shrink.ts');
const { alsoPictures, loadOriginal, redact } = await at('/tools/pdf-redact/src/engine/redact.ts'); const { jpeg } = await at('/packages/image/test/files.ts'); const { unpackPdf } = await at('/packages/e2e/src/readPdf.ts');
const PHOTO = jpeg({ width: 20, height: 20 });
process.on('unhandledRejection', () => {}); process.on('uncaughtException', (error) => { say({ step: 'uncaught', what: short(error) }); });
console.warn = console.error = console.log = () => {};
const say = (line: object) => process.stdout.write(`${JSON.stringify(line)}\n`);
const short = (error: any) => `${error?.name ?? typeof error}: ${String(error?.reason ?? error?.message ?? error).slice(0, 200)}${error?.cause ? ` < ${short(error.cause)}` : ''}`;
const own = (error: any) => (error instanceof TypeError || error instanceof RangeError || error instanceof ReferenceError ? `\n${String(error.stack).split('\n').slice(1, 5).map((line) => line.trim().replace(ROOT, '')).join(' | ')}` : '');

const DETAIL = process.env.DETAIL === '1'; const NAMES = Object.fromEntries(Object.entries(pdfjs.OPS).map(([name, code]) => [code, name]));
type Seen = { ops?: string[]; pieces?: string[]; text: string; width: number; height: number; w: number; h: number; commands: string; notes: string; dots: Uint8ClampedArray } | null;
const hash = (value: unknown) => createHash('md5').update(JSON.stringify(value)).digest('hex').slice(0, 10);
/** What pdf.js shows of the first pages of a document. */
async function look(doc: any, { turns = [], most = 6 }: { turns?: number[]; most?: number } = {}) {
  const pages: Seen[] = [], refs: any[] = []; const count = doc.numPages;
  for (let number = 1; number <= Math.min(count, 400); number++) {
    try {
      const times = [performance.now()]; const page = await doc.getPage(number); refs.push(page.ref); if (number > most) continue; times.push(performance.now());
      const { items } = await page.getTextContent(); times.push(performance.now()); if (DETAIL) say({ step: 'progress', number, had: 'text', ms: Math.round(times[2]! - times[0]!) }); const turn = turns[number - 1] ?? 0; const one = page.getViewport({ scale: 1, rotation: page.rotate - turn });
      const scale = Math.min(1, 700 / Math.max(one.width, one.height)); const viewport = page.getViewport({ scale, rotation: page.rotate - turn });
      const [w, h] = [Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height))]; const { fnArray, argsArray } = await page.getOperatorList(); times.push(performance.now()); if (DETAIL) say({ step: 'progress', number, had: 'commands', many: fnArray.length, ms: Math.round(times[3]! - times[2]!) }); const notes = await page.getAnnotations();
      const { canvas } = doc.canvasFactory.create(w, h); await page.render({ canvas, viewport }).promise; if (DETAIL) say({ step: 'progress', number, had: 'drawing', ms: Math.round(performance.now() - times[3]!) });
      const fontOf = (name: string) => { try { return page.commonObjs.get(name)?.name ?? name; } catch { return name; } };
      pages.push({ ...(DETAIL && { ops: fnArray.slice(0, 60_000).map((code: number, i: number) => `${NAMES[code]}(${(JSON.stringify(argsArray[i], (_, one) => (ArrayBuffer.isView(one) ? `#${(one as any).length}` : one)) ?? '').slice(0, 240)})`), pieces: items.map((item: any) => `${JSON.stringify(item.str)} ${fontOf(item.fontName)} w${item.width?.toFixed(2)}`) }), text: items.map((item: any) => item.str ?? '').join('|'), width: Math.round(one.width * 10) / 10, height: Math.round(one.height * 10) / 10, w, h, commands: hash(fnArray), notes: notes.map((note: any) => `${note.subtype}${note.fieldType ?? ''}${note.fieldName ?? ''}${note.rect?.map(Math.round)}`).join(';'), dots: canvas.getContext('2d').getImageData(0, 0, w, h).data });
      page.cleanup();
    } catch (error) { say({ step: 'page', number, what: short(error) }); pages.push(null); if (number <= most) refs.push(null); }
  }
  return { pages, refs, count };
}
type Area = { x: number; y: number; width: number; height: number };
function dots(a: NonNullable<Seen>, b: NonNullable<Seen>, except: Area[] = [], from = 60) {
  if (a.dots.length !== b.dots.length) return -1; let count = 0;
  for (let i = 0; i < a.dots.length; i += 4) {
    if (Math.abs(a.dots[i]! - b.dots[i]!) + Math.abs(a.dots[i + 1]! - b.dots[i + 1]!) + Math.abs(a.dots[i + 2]! - b.dots[i + 2]!) <= from) continue;
    const [x, y] = [(i / 4) % a.w, Math.floor(i / 4 / a.w)]; if (!except.some((area) => x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height)) count++;
  }
  return count;
}
/** What is different between two looks at the same pages, in words. */
function compare(before: Seen[], after: Seen[], { except = () => [], notes = true, clean = (text: string) => text, from = 60, few = 12, commands = false }: { except?: (index: number) => Area[]; notes?: boolean; clean?: (text: string) => string; from?: number; few?: number; commands?: boolean } = {}) {
  const wrong: string[] = []; if (before.length !== after.length) wrong.push(`${before.length} pages looked at, then ${after.length}`);
  for (const [index, old] of before.entries()) {
    const now = after[index]; if (!old || !now) { if (old && now === null) wrong.push(`page ${index + 1} cannot be shown any more`); continue; }
    if (old.width !== now.width || old.height !== now.height) { wrong.push(`page ${index + 1}: ${old.width}x${old.height}, then ${now.width}x${now.height}`); continue; }
    const [was, is] = [clean(old.text), clean(now.text)]; if (was !== is) { let i = 0; while (was[i] === is[i]) i++; wrong.push(`page ${index + 1}, text: "${was.slice(Math.max(0, i - 20), i + 40)}", then "${is.slice(Math.max(0, i - 20), i + 40)}"`); }
    if (DETAIL && old.ops && now.ops && old.ops.join() !== now.ops.join()) { let i = 0; while (old.ops[i] === now.ops[i]) i++; wrong.push(`\n   COMMANDS of page ${index + 1}, ${old.ops.length} then ${now.ops.length}, other from ${i} on:\n    ${old.ops.slice(Math.max(0, i - 2), i + 6).join(' ').slice(0, 900)}\n    -> ${now.ops.slice(Math.max(0, i - 2), i + 6).join(' ').slice(0, 900)}`); }
    if (DETAIL && old.pieces && now.pieces && was !== is) { let i = 0; while (old.pieces[i] === now.pieces[i]) i++; wrong.push(`\n   PIECES from ${i} on: ${old.pieces.slice(i, i + 4).join(' ; ')} -> ${now.pieces.slice(i, i + 5).join(' ; ')}`); }
    if (DETAIL) { let [x0, y0, x1, y1] = [1e9, 1e9, -1, -1]; for (let i = 0; i < old.dots.length && old.dots.length === now.dots.length; i += 4) if (Math.abs(old.dots[i]! - now.dots[i]!) + Math.abs(old.dots[i + 1]! - now.dots[i + 1]!) + Math.abs(old.dots[i + 2]! - now.dots[i + 2]!) > from) { const [x, y] = [(i / 4) % old.w, Math.floor(i / 4 / old.w)]; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } if (x1 >= 0) wrong.push(`page ${index + 1}: other dots in ${x0},${y0} - ${x1},${y1} of ${old.w}x${old.h}`); }
    const count = dots(old, now, except(index), from); if (count > few || count < 0) wrong.push(`page ${index + 1}: ${count} of ${old.w * old.h} dots`);
    if (notes && old.notes !== now.notes) { const gone = old.notes.split(';').filter((one) => !now.notes.split(';').includes(one)), more = now.notes.split(';').filter((one) => !old.notes.split(';').includes(one)); wrong.push(`page ${index + 1}, notes: without "${gone.slice(0, 2).join(';').slice(0, 90)}", with "${more.slice(0, 2).join(';').slice(0, 90)}"`); }
    if (commands && old.commands !== now.commands) wrong.push(`page ${index + 1}: other commands`);
  }
  return wrong;
}
/** Opens what was made, as the site would. */
async function again(bytes: Uint8Array, turns?: number[]) { const opened = await openDocument(bytes, ''); try { return await look(opened.doc, { turns }); } finally { opened.close(); } }

const files = readFileSync(LIST, 'utf8').trim().split('\n').map((line) => line.split('\t') as [string, string?]);
for (let n = FROM; n < files.length; n += STEP) {
  const [path, password = ''] = files[n]!; const bytes = new Uint8Array(readFileSync(path)); const kept = (name: string, made: Uint8Array) => process.env.KEEP !== '0' && writeFileSync(`${OUT}/${n}-${name}.pdf`, made);
  say({ n, path, step: 'open', begins: true }); let opened: any; let t = performance.now(); const took = () => { const ms = Math.round(performance.now() - t); t = performance.now(); return ms; };
  try { opened = await openDocument(bytes.slice(), password); } catch (error) { say({ n, step: 'open', closed: error instanceof OpenError ? (error as any).reason : short(error), why: short(error), ms: took() }); continue; }
  try {
    const before = await look(opened.doc); const whole = before.refs.length === before.count && before.refs.every(Boolean); const refs = whole ? before.refs : undefined; const first = before.pages[0];
    say({ n, step: 'open', pages: before.count, lacks: opened.lacksPages, whole, isMended: opened.bytes.length !== bytes.length || undefined, locked: opened.password !== null || undefined, ms: took(), kb: Math.round(bytes.length / 1024) });
    const steps: Record<string, () => Promise<object>> = {
      async same() { const made = await save(await checkSaving(opened.bytes, opened.password, refs)); kept('same', made); const after = await again(made); return { wrong: [...(after.count === before.count ? [] : [`${before.count} pages, then ${after.count}`]), ...compare(before.pages, after.pages, { commands: true })] }; },
      async pages() {
        if (!first) return { skipped: 'page 1 cannot be shown' }; const last = Math.min(before.pages.length, before.count) - 1; const chosen = [...(last > 0 && before.pages[last] ? [{ index: last, turn: 0 }] : []), { index: 0, turn: 90 }].map((page, i) => ({ id: `${i}`, source: 'a', ...page }));
        let asked = false; const made = await assemble(new Map([['a', { kind: 'pdf', bytes: opened.bytes, password: opened.password, ...(refs && { pages: refs }) }]]), chosen).catch((error: any) => { if (!(error instanceof StillThereError)) throw error; asked = true; return error.bytes; });
        kept('pages', made); const after = await again(made, chosen.map(({ turn }) => turn)); return { asked, wrong: [...(after.count === chosen.length ? [] : [`${chosen.length} pages chosen, ${after.count} there`]), ...compare(chosen.map(({ index }) => before.pages[index]!), after.pages)] };
      },
      async sign() {
        if (!first || before.count > 60 || before.pages.includes(null)) return { skipped: 'not all pages can be shown, or too many' }; const widgets: any[] = [], values: Record<string, any> = {}, pages = []; for (let i = 0; i < before.count; i++) pages.push(await readPage(await opened.doc.getPage(i + 1), i, widgets, values));
        if (first.width < 60 || first.height < 24) return { skipped: 'too small a page' }; const [x, y] = [Math.min(first.width * 0.3, first.width - 52), Math.min(first.height * 0.4, first.height - 18)]; const field = widgets.find((widget) => widget.kind === 'text' && !widget.readOnly && widget.page < 6); const changes = field ? { [field.name]: 'ZAGZIG' } : {}; let warned = false;
        const made = await exportPdf({ bytes: opened.bytes, password: opened.password, pages, widgets, changes, items: [{ id: 'text', kind: 'text', page: 0, x, y, size: 10, text: 'ZIGZAG' }], loadFont, lang: 'en' }).catch((error: any) => { if (!(error instanceof LeftOutError)) throw error; warned = true; return error.bytes; });
        kept('sign', made); const after = await again(made); const scale = (index: number) => before.pages[index]!.w / before.pages[index]!.width; const same = field ? widgets.filter((widget) => widget.name === field.name) : [];
        const around = (index: number): Area[] => [...(index === 0 ? [{ x: x - 4, y: y - 6, width: 56, height: 22 }] : []), ...same.filter((widget) => widget.page === index).map(({ rect }) => ({ x: rect.x - 2, y: rect.y - 2, width: rect.width + 4, height: rect.height + 4 }))].map((area) => ({ x: area.x * scale(index), y: area.y * scale(index), width: area.width * scale(index), height: area.height * scale(index) }));
        const old = field ? String(values[field.name] ?? '') : ''; const clean = (text: string) => text.split('|').filter((word) => word.trim() && !/ZIGZAG|ZAGZIG/.test(word) && word !== old).join('|'); const all = after.pages.map((page) => page?.text ?? '').join('|');
        return { warned, fields: widgets.length, wrong: [...(after.count === before.count ? [] : [`${before.count} pages, then ${after.count}`]), ...(all.includes('ZIGZAG') ? [] : ['the text is not there']), ...compare(before.pages, after.pages, { except: around, clean, notes: false })] };
      },
      async redact() {
        if (!first || !whole || before.pages.includes(null)) return { skipped: 'not all pages can be shown' }; const page = await opened.doc.getPage(1); const view = page.getViewport({ scale: 1 }); const { items } = await page.getTextContent(); const item = items.find((one: any) => /[\p{L}\d]{4}/u.test(one.str ?? ''));
        const box = item ? (() => { const [a, b, , , left, foot] = pdfjs.Util.transform(view.transform, item.transform); const size = Math.hypot(a, b) || 10; return { x: left - 1, y: foot - size, width: Math.max(item.width, 4) + 2, height: size * 1.3 }; })() : { x: first.width / 3, y: first.height / 3, width: 60, height: 20 };
        const original = await loadOriginal({ bytes: opened.bytes, password: opened.password, pages: before.refs }); const others: number[] = await alsoPictures(original, opened.doc, new Map([[0, [box]]]));
        const sizes = new Map<number, any>(); for (const index of [0, ...others]) { const { width, height } = (await opened.doc.getPage(index + 1)).getViewport({ scale: 1 }); sizes.set(index, { width, height, parts: [{ bytes: PHOTO, x: 0, y: 0, width, height }] }); }
        const made = await redact(original, sizes); const file = made.bytes ?? made; kept('redact', file); const after = await again(file); const wrong = [...(after.count === before.count ? [] : [`${before.count} pages, then ${after.count}`]), ...compare(before.pages.map((one, index) => (sizes.has(index) ? null : one)), after.pages.map((one, index) => (sizes.has(index) ? null : one)))];
        const words = new Set(first.text.split(/[|\s]+/).filter((word) => /^[A-Za-z]{6,}$/.test(word))); for (let i = 2; i <= Math.min(before.count, 60) && words.size; i++) if (!sizes.has(i - 1)) { const text = (await (await opened.doc.getPage(i)).getTextContent()).items.map((one: any) => one.str ?? '').join(' '); for (const word of words) if (text.includes(word)) words.delete(word); }
        const inside = before.count <= 60 && file.length < 4e6 && words.size ? unpackPdf({ bytes: file }) : ''; const still = [...words].filter((word) => inside.includes(word)); return { others: others.length, wrong, still: still.slice(0, 8), words: words.size };
      },
      async compress() {
        const doc = await compressor.load(opened.bytes, opened.password, opened.isRelisted); const { createCanvas, loadImage, ImageData } = await import(`${ROOT}/node_modules/@napi-rs/canvas/index.js`);
        const recode = async (pixels: any, size: any, quality: number) => { let samples = pixels; if (pixels.form !== 'samples') { const image = await loadImage(Buffer.from(pixels.bytes)); if (image.width !== pixels.width || image.height !== pixels.height) return null; const c = createCanvas(pixels.width, pixels.height).getContext('2d'); c.drawImage(image, 0, 0); const { data } = c.getImageData(0, 0, pixels.width, pixels.height); const bare = new Uint8Array(pixels.width * pixels.height * pixels.components); for (let i = 0, to = 0; i < data.length; i += 4) for (let part = 0; part < pixels.components; part++) bare[to++] = data[i + part]; samples = { ...pixels, form: 'samples', bytes: bare }; }
          const fit = { width: Math.min(size.width, pixels.width), height: Math.min(size.height, pixels.height) }; const small = shrink(samples, fit); if (pixels.components !== 3) return encodeJpeg(small, fit.width, fit.height, pixels.components, quality);
          const canvas = createCanvas(fit.width, fit.height); const data = new Uint8ClampedArray(fit.width * fit.height * 4).fill(255); for (let from = 0, to = 0; from < small.length; to++) for (let part = 0; part < 3; part++) data[to * 4 + part] = small[from++]; canvas.getContext('2d').putImageData(new ImageData(data, fit.width, fit.height), 0, 0); return new Uint8Array(await canvas.encode('jpeg', Math.round(quality * 100))); };
        const outcome = await compressor.compress(doc, opened.bytes.length, { limit: Math.round(opened.bytes.length * 0.6), recode }); if (!outcome.bytes) return { gained: 0 }; kept('compress', outcome.bytes); const after = await again(outcome.bytes);
        const rough = outcome.recoded > 0; return { gained: Math.round(100 - outcome.bytes.length / opened.bytes.length * 100), recoded: outcome.recoded, failed: outcome.failed, broken: outcome.broken, wrong: [...(after.count === before.count ? [] : [`${before.count} pages, then ${after.count}`]), ...compare(before.pages, after.pages, rough ? { from: 240, few: 700 } : {})] };
      },
    };
    for (const [step, run] of Object.entries(steps)) {
      if (ONLY && !ONLY.includes(step)) continue; say({ n, path, step, begins: true }); took();
      try { const result: any = await run(); say({ n, step, ...result, wrong: result.wrong?.length ? result.wrong.slice(0, 6) : undefined, ms: took() }); } catch (error) { say({ n, step, threw: short(error) + own(error), ms: took() }); }
    }
  } catch (error) { say({ n, step: 'look', threw: short(error) + own(error) }); } finally { opened.close(); }
}
say({ over: true }); process.exit(0);
