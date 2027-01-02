// Where other readers draw or read a page otherwise once the fonts were cut: pictures (before, after, what differs), texts, and what the page says of its fonts.
// ROOT, LIST (path, step, page before, page after, draw|read|page, reader), OUT (the folder of drive.mjs; file n-<step>.pdf), SHOTS.
import { execFileSync } from 'node:child_process'; import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const { ROOT, LIST, OUT, SHOTS } = process.env as Record<string, string>; mkdirSync(SHOTS, { recursive: true });
const { createRequire } = await import('node:module'); const sharp = createRequire(`${ROOT}/package.json`)('sharp'); const lib = await import(`${ROOT}/node_modules/@cantoo/pdf-lib/es/index.js`);
const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFStream, decodePDFRawStream } = lib as any; const say = (...words: unknown[]) => process.stdout.write(`${words.join(' ')}\n`);
const clean = (text: string) => text.replace(/[^\x0a\x20-\x7e]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`); const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most)}… (${text.length})` : text);
const run = (command: string, args: string[], encoding: any = 'utf8') => { try { return execFileSync(command, args, { timeout: 60_000, maxBuffer: 2 ** 27, encoding, stdio: ['ignore', 'pipe', 'pipe'] }) as any; } catch (error: any) { return `!! ${String(error.stderr ?? error).slice(0, 300)}`; } };
function show(context: any, value: any, depth: number, seen = new Set<any>()): string {
  let name = ''; if (value instanceof PDFRef) { name = `${value.objectNumber}R:`; if (seen.has(value)) return `${name}…`; if (depth < 0) return name; seen.add(value); value = context.lookup(value); } if (value === undefined) return `${name}nothing`;
  const inner = (one: any) => show(context, one, depth - 1, seen);
  if (value instanceof PDFStream) return `${name}stream(${(value as any).contents?.length ?? '?'})${show(context, value.dict, depth, seen)}`;
  if (value instanceof PDFDict) { if (depth < 0) return `${name}<<…>>`; return `${name}<<${value.entries().filter(([key]: any) => !['/Parent', '/P', '/Popup'].includes(String(key))).map(([key, one]: any) => `${key} ${inner(one)}`).join(' ')}>>`; }
  if (value instanceof PDFArray) { const all = value.asArray(); return `${name}[${all.slice(0, 300).map(inner).join(' ')}${all.length > 300 ? ` …${all.length}` : ''}]`; } return name + cut(clean(String(value)), 160);
}
const text = (stream: any) => { try { return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1'); } catch (error) { return `!! ${error}`; } };
async function fontsOf(path: string, number: number) {
  const doc = await PDFDocument.load(new Uint8Array(readFileSync(path)), { updateMetadata: false, ignoreEncryption: true, throwOnInvalidObject: false }); const { context } = doc; const page = doc.getPages()[number - 1]; if (!page) return say('   no such page');
  say(`   page: ${cut(show(context, page.node, 0), 700)}`); const resources = page.node.Resources?.(); const fonts = resources?.lookup(PDFName.of('Font')); if (!(fonts instanceof PDFDict)) return say('   no fonts');
  for (const [key, ref] of fonts.entries()) {
    const font = context.lookup(ref); if (!(font instanceof PDFDict)) continue; say(`   ${key} ${cut(show(context, font, 2), 1500)}`);
    const table = font.lookup(PDFName.of('ToUnicode')); if (table instanceof PDFRawStream) { const said = text(table); const from = said.search(/begin(?:bf|codespace)/); say(`      table: ${cut(clean(said.slice(Math.max(0, from - 6))).replace(/\n/g, ' '), 700)}`); }
  }
}
function ppm(bytes: Buffer) { const head = /^P([56])\s+(?:#[^\n]*\n\s*)?(\d+)\s+(\d+)\s+(\d+)\s/.exec(bytes.subarray(0, 120).toString('latin1')); if (!head) return null; return { parts: head[1] === '6' ? 3 : 1, width: Number(head[2]), height: Number(head[3]), dots: bytes.subarray(head[0].length) }; }
function draw(reader: string, file: string, page: number, dpi: number) {
  const folder = mkdtempSync(join(tmpdir(), 'look-')); try {
    const said = reader === 'pdfkit' ? run(process.env.KIT!, ['draw', file, `${page}`, `${dpi}`, join(folder, 'p.ppm')]) : reader === 'pdfium' ? run(process.env.PY!, ['trial/corpus/pdfium_page.py', 'draw', file, `${page}`, `${dpi}`, join(folder, 'p.ppm')]) : reader === 'poppler' ? run('pdftoppm', ['-r', `${dpi}`, '-f', `${page}`, '-l', `${page}`, file, join(folder, 'p')])
      : reader === 'mupdf' ? run('mutool', ['draw', '-q', '-r', `${dpi}`, '-o', join(folder, 'p.ppm'), file, `${page}`])
      : run('gs', ['-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-sDEVICE=ppmraw', `-r${dpi}`, `-dFirstPage=${page}`, `-dLastPage=${page}`, '-o', join(folder, 'p.ppm'), file]);
    if (String(said).trim()) say(`   ${reader} says: ${cut(clean(String(said)), 400)}`); const [made] = readdirSync(folder); return made ? ppm(readFileSync(join(folder, made))) : null;
  } finally { rmSync(folder, { recursive: true, force: true }); }
}
const read = (reader: string, file: string, page: number) => (reader === 'pdfkit' ? run(process.env.KIT!, ['read', file, `${page}`]) : reader === 'pdfium' ? run(process.env.PY!, ['trial/corpus/pdfium_page.py', 'read', file, `${page}`]) : reader === 'poppler' ? run('pdftotext', ['-f', `${page}`, '-l', `${page}`, file, '-']) : run('mutool', ['draw', '-q', '-F', 'txt', '-o', '-', file, `${page}`]));
const files = readFileSync(LIST, 'utf8').trim().split('\n').map((line) => line.split('\t')); const order = [...new Set(files.map(([path]) => path!))];
for (const [i, [path, step, from, to, what, reader]] of files.entries()) {
  const made = `${OUT}/${order.indexOf(path!)}-${step}.pdf`; const name = path!.replace(/^.*?corpora\//, ''); say(`\n#### ${name} ${step} page ${from} -> ${to}, ${reader} ${what}`); if (!existsSync(made)) { say('NOT THERE', made); continue; }
  try {
    if (what === 'draw') {
      const [a, b] = [draw(reader!, path!, Number(from), 100), draw(reader!, made, Number(to), 100)]; if (!a || !b) { say('   drawn:', a ? 'only before' : b ? 'only after' : 'neither'); if (!a && !b) continue; }
      const one = (a ?? b)!; const two = (b ?? a)!; if (one.width !== two.width || one.height !== two.height || one.parts !== two.parts) say(`   SIZE ${one.width}x${one.height} ${two.width}x${two.height}`);
      else {
        let [x0, y0, x1, y1, count] = [1e9, 1e9, -1, -1, 0]; const off = Buffer.alloc(one.width * one.height * 3, 255);
        for (let k = 0; k < one.dots.length; k += one.parts) { let d = 0; for (let p = 0; p < one.parts; p++) d += Math.abs(one.dots[k + p]! - two.dots[k + p]!); const at = k / one.parts; const gray = 200 + Math.round(one.dots[k]! * 55 / 255); off.fill(gray, at * 3, at * 3 + 3); if (d <= 120 / (one.parts === 3 ? 1 : 3)) continue; count++; off[at * 3] = 255; off[at * 3 + 1] = 0; off[at * 3 + 2] = 0; const x = at % one.width; const y = Math.floor(at / one.width); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        say(`   ${count} dots of ${one.width}x${one.height} differ, in ${x0},${y0}-${x1},${y1}`);
        const box = { left: Math.max(0, x0 - 10), top: Math.max(0, y0 - 10), width: 0, height: 0 }; box.width = Math.min(one.width - box.left, x1 - x0 + 20, 900); box.height = Math.min(one.height - box.top, y1 - y0 + 20, 700);
        if (count) { const part = async (dots: Buffer, channels: 1 | 3) => sharp(dots, { raw: { width: one.width, height: one.height, channels } }).extract(box).toColourspace('srgb').png().toBuffer(); const parts = [await part(Buffer.from(one.dots), one.parts as 1 | 3), await part(Buffer.from(two.dots), two.parts as 1 | 3), await part(off, 3)];
          const wide = box.width > box.height; await sharp({ create: { width: wide ? box.width : box.width * 3 + 20, height: wide ? box.height * 3 + 20 : box.height, channels: 3, background: '#4060ff' } }).composite(parts.map((input, n) => ({ input, left: wide ? 0 : n * (box.width + 10), top: wide ? n * (box.height + 10) : 0 }))).png().toFile(join(SHOTS, `${String(i).padStart(2, '0')}-${name.split('/').pop()}-${step}-${to}-${reader}.png`)); }
      }
    }
    if (what === 'read') {
      const [a, b] = [read(reader!, path!, Number(from)), read(reader!, made, Number(to))].map((one) => String(one)); let at = 0; while (at < a!.length && a![at] === b![at]) at++; const codes = (t: string) => JSON.stringify(t).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
      say(`   before: ${codes(a!.slice(Math.max(0, at - 40), at + 260))}`); say(`   after:  ${codes(b!.slice(Math.max(0, at - 40), at + 260))}`);
      for (const [when, file, page] of [['before', path!, from!], ['after', made, to!]]) { const qdf = String(run('qpdf', ['--qdf', '--object-streams=disable', '--warning-exit-0', file!, '-'], 'latin1')); say(`   ${when}: StructTreeRoot ${qdf.split('/StructTreeRoot').length - 1}, ActualText ${qdf.split('/ActualText').length - 1}, Alt ${qdf.split(/\/Alt[ (<]/).length - 1}; content: ${cut(clean(String(run('mutool', ['show', '-b', file!, `pages/${page}/Contents`], 'latin1')).slice(0, 900)).replace(/\n/g, ' '), 900)}`); }
    }
    if (what === 'page') for (const [when, file, page] of [['before', path!, from!], ['after', made, to!]]) { say(`   ${when}: ${clean(String(run('pdfinfo', ['-f', page!, '-l', page!, file!]))).replace(/\n/g, ' | ').slice(0, 700)}`); say(`   mutool: ${clean(String(run('mutool', ['show', file!, `pages/${page}`]))).replace(/\n/g, ' ').slice(0, 900)}`); const raw = readFileSync(file!).toString('latin1'); say(`   start: ${clean(raw.slice(0, 300)).replace(/\n/g, ' ')}`); say(`   end: ${clean(raw.slice(-700)).replace(/\n/g, ' ')}`); const numbers = [...raw.matchAll(/(\d+) \d+ R\b/g)].map((m) => Number(m[1])); say(`   size ${raw.length}, largest number ${numbers.length ? numbers.reduce((a, b) => Math.max(a, b)) : '-'}, check: ${clean(String(run('qpdf', ['--check', file!]))).replace(/\n/g, ' | ').slice(0, 900)}`); if (raw.length < 6000) say(`   BASE64 ${when} ${Buffer.from(raw, 'latin1').toString('base64')}`); say(`   table: ${clean(String(run('qpdf', ['--show-xref', file!]))).split('\n').slice(-6).join(' | ').slice(0, 600)}`); }
    for (const [when, file, page] of [['BEFORE', path!, from!], ['AFTER', made, to!]]) { say(`  ${when}: ${clean(String(run('pdffonts', ['-f', page!, '-l', page!, file!]))).split('\n').slice(2, 14).map((line) => line.replace(/\s+/g, ' ')).join(' ; ')}`); await fontsOf(file!, Number(page)); }
  } catch (error) { say('!!', String((error as Error)?.stack ?? error).split('\n').slice(0, 3).join(' | ')); }
}
process.exit(0);
