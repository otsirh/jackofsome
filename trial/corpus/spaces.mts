// Reads the text of every page, and writes a line for each: the file, the page, a sum of the text. With WANTED (file<TAB>page) the texts themselves.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { ROOT, LIST, OUT, FROM = '0', STEP = '1', BEHIND_AT, WANTED } = process.env as Record<string, string>;
const at = (path: string) => import(pathToFileURL(path).href);
const hearing: unknown[] = [];
globalThis.addEventListener = ((_: string, hear: unknown) => void hearing.push(hear)) as never;
const BEHIND = readFileSync(BEHIND_AT!, 'utf8');
const script = `${readFileSync(`${ROOT}/node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs`, 'utf8')}\n${BEHIND}\n//# sourceURL=worker.js`;
await import(`data:text/javascript;base64,${Buffer.from(script).toString('base64')}`);
Reflect.deleteProperty(globalThis, 'addEventListener');
const { getDocument } = await at(`${ROOT}/node_modules/pdfjs-dist/legacy/build/pdf.mjs`);
const files = readFileSync(LIST, 'utf8').split('\n').filter(Boolean).map((line) => line.split('\t')).filter((_, index) => index % Number(STEP) === Number(FROM));
const wanted = WANTED ? new Set(readFileSync(WANTED, 'utf8').split('\n').filter(Boolean)) : undefined;
writeFileSync(OUT, '');
for (const [file = '', password] of files) {
  if (wanted && ![...wanted].some((one) => one.startsWith(`${file}\t`))) continue;
  try {
    const task = getDocument({ data: new Uint8Array(readFileSync(file)), password, verbosity: 0, standardFontDataUrl: `${ROOT}/node_modules/pdfjs-dist/standard_fonts/`, cMapUrl: `${ROOT}/node_modules/pdfjs-dist/cmaps/`, useSystemFonts: false });
    const doc = await task.promise;
    const lines: string[] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const key = `${file}\t${number}`;
      if (wanted && !wanted.has(key)) continue;
      const { items } = await (await doc.getPage(number)).getTextContent({ disableNormalization: true });
      const text = items.map((item: { str?: string; hasEOL?: boolean }) => (item.str ?? '') + (item.hasEOL ? '\n' : '')).join('');
      lines.push(wanted ? JSON.stringify([file, number, text]) : `${key}\t${createHash('sha1').update(text).digest('hex').slice(0, 16)}`);
      (await doc.getPage(number)).cleanup();
    }
    await task.destroy();
    if (lines.length > 0) appendFileSync(OUT, `${lines.join('\n')}\n`);
  } catch (error) {
    appendFileSync(OUT, `${file}\t0\t${String(error).slice(0, 80).replaceAll('\n', ' ')}\n`);
  }
}
