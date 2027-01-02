// Prints what is inside a few files of the collections, before and after one of our tools, to find out why something came out differently. LIST: path<TAB>step<TAB>what (all|form|notes|fonts|content|ops|time|bytes)<TAB>page (from 1)<TAB>password. ROOT, OUT (of drive.mjs, run with the same LIST2).
import { existsSync, readFileSync } from 'node:fs';
const { ROOT, LIST, OUT } = process.env as Record<string, string>; const { createServer } = await import(`${ROOT}/node_modules/vite/dist/node/index.js`);
const server = await createServer({ root: ROOT, configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
const { unpackPdf } = await server.ssrLoadModule('/packages/e2e/src/readPdf.ts'); const lib = await import(`${ROOT}/node_modules/@cantoo/pdf-lib/cjs/index.js`).catch(() => import('@cantoo/pdf-lib'));
const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFStream } = lib as any;
const say = (...words: unknown[]) => process.stdout.write(`${words.join(' ')}\n`); const clean = (text: string) => text.replace(/[^\x0a\x20-\x7e]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most)}… (${text.length})` : text);
async function open(bytes: Uint8Array) { return PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true, throwOnInvalidObject: false }); }
/** An object in one line, with what it points to up to a depth. */
function show(context: any, value: any, depth: number, seen = new Set<any>()): string {
  let name = ''; if (value instanceof PDFRef) { name = `${value.objectNumber}R:`; if (seen.has(value)) return `${name}…`; if (depth < 0) return name; seen.add(value); value = context.lookup(value); } if (value === undefined || value === null) return `${name}null`;
  const inner = (one: any) => show(context, one, depth - 1, seen);
  if (value instanceof PDFStream) return `${name}stream${show(context, value.dict, depth, seen)}`; if (value instanceof PDFDict) { if (depth < 0) return `${name}<<…>>`; return `${name}<<${value.entries().filter(([key]: any) => !['/Parent', '/P', '/StructParent', '/StructParents'].includes(String(key))).map(([key, one]: any) => `${key} ${inner(one)}`).join(' ')}>>`; }
  if (value instanceof PDFArray) { const all = value.asArray(); return `${name}[${all.slice(0, 40).map(inner).join(' ')}${all.length > 40 ? ` …${all.length}` : ''}]`; } return name + cut(clean(String(value)), 160);
}
const files = readFileSync(LIST, 'utf8').trim().split('\n').map((line) => line.split('\t'));
for (const [n, [path, step, what, number = '1']] of files.entries()) {
  const index = Number(number) - 1; say(`\n################ ${path.replace(/^.*?corpora\//, '')} ${step} ${what} page ${number}`); const made = `${OUT}/${n}-${step}.pdf`;
  for (const [when, file] of [['BEFORE', path], ['AFTER', made]]) {
    if (!existsSync(file!)) { say(`--- ${when}: not there`); continue; } const bytes = new Uint8Array(readFileSync(file!)); say(`--- ${when}: ${bytes.length} bytes`);
    try {
      if (what === 'raw') { say(cut(clean(Buffer.from(bytes).toString('latin1')), 5000)); continue; } if (what === 'all') { say(cut(clean(unpackPdf({ bytes })), 7000)); continue; }
      const doc = await open(bytes); const { context } = doc; const pages = doc.getPages(); const page = pages[Math.min(index, pages.length - 1)]!;
      if (what === 'form') { const form = doc.catalog.get(PDFName.of('AcroForm')); say('FORM', cut(show(context, form, 5), 6000)); say('NOTES', cut(show(context, page.node.get(PDFName.of('Annots')), 3), 4000)); }
      if (what === 'tree') { say('PAGES', pages.length, 'MARKED', show(context, doc.catalog.get(PDFName.of('MarkInfo')), 2), 'STRUCTPARENTS', String(page.node.get(PDFName.of('StructParents')))); say('TREE', cut(show(context, doc.catalog.get(PDFName.of('StructTreeRoot')), 9), 7000)); say('PAGE', cut(show(context, page.ref, 1), 1500)); say('NOTES', cut(show(context, page.node.get(PDFName.of('Annots')), 1), 2500)); }
      if (what === 'notes') say('NOTES', cut(show(context, page.node.get(PDFName.of('Annots')), 3), 4500));
      if (what === 'fonts' || what === 'content') { const resources = page.node.Resources?.() ?? context.lookup(page.node.get(PDFName.of('Resources'))); say('RESOURCES', cut(show(context, resources, what === 'fonts' ? 5 : 3), what === 'fonts' ? 9000 : 3500)); }
      if (what === 'content') { const text = unpackPdf({ bytes }); const contents = page.node.get(PDFName.of('Contents')); const refs = contents instanceof PDFRef ? (context.lookup(contents) instanceof PDFArray ? context.lookup(contents).asArray() : [contents]) : contents?.asArray?.() ?? []; for (const ref of refs.slice(0, 6)) { const at = text.indexOf(`\n${ref.objectNumber} ${ref.generationNumber} obj`); say(`CONTENT ${ref}`, cut(clean(text.slice(at, text.indexOf('\nendobj', at + 1))), 2600)); } }
    } catch (error) { say('cannot be read here:', String((error as Error)?.stack ?? error).split('\n').slice(0, 3).join(' | ')); }
  }
}
process.exit(0);
