// Which names of letters that are shown pdf.js does not know. Writes [name, code, kind of font, has a table, file]. LIST, OUT, FROM, STEP. With KNOWN=<file of names, one a line> it says which of them pdf.js lacks.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { ROOT, LIST, OUT, FROM = '0', STEP = '1', KNOWN } = process.env as Record<string, string>;
const at = (path: string) => import(pathToFileURL(path).href); const all = globalThis as any; all.addEventListener = () => {}; all.NAMES = [];
const PROBE = `((Evaluator) => {
  const { prototype } = Evaluator; const factsOf = new WeakMap(); const { extractDataStructures, translateFont } = prototype;
  globalThis.lettersOf = (names) => prototype._simpleFontToUnicode({ composite: false, defaultEncoding: [], baseEncodingName: null, differences: new Map(names.entries()) });
  prototype.extractDataStructures = async function (...given) { const facts = await extractDataStructures.apply(this, given); factsOf.set(facts.differences, facts); return facts; };
  prototype.translateFont = async function (given) {
    const font = await translateFont.call(this, given); const facts = factsOf.get(font.differences); if (!facts || font.composite) return font;
    const names = new Map(); const add = (name, code) => (name === '' || name === '.notdef' ? names.delete(code) : names.set(code, name));
    (facts.builtInEncoding ?? []).forEach(add); if (facts.baseEncodingName) font.defaultEncoding.forEach(add); font.differences.forEach(add);
    const { _charToGlyph } = font; const seen = new Set();
    font._charToGlyph = function (code, isSpace) {
      if (!seen.has(code)) { seen.add(code); const name = names.get(code); if (name && !font.toUnicode.has(code)) globalThis.NAMES.push([name, code, font.isType3Font ? 'Type3' : (font.missingFile ? 'missing ' : '') + font.type, facts.hasIncludedToUnicodeMap]); }
      return _charToGlyph.call(this, code, isSpace);
    };
    return font;
  };
})(PartialEvaluator);`;
await import(`data:text/javascript;base64,${Buffer.from(`${readFileSync(`${ROOT}/node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs`, 'utf8')}\n${PROBE}\n//# sourceURL=worker.js`).toString('base64')}`);
Reflect.deleteProperty(all, 'addEventListener');
if (KNOWN) {
  const names = [...new Set(readFileSync(KNOWN, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean))]; const said = all.lettersOf(names);
  process.stdout.write(names.filter((_, i) => !said.has(i)).join('\n') + '\n'); process.exit(0);
}
const { getDocument } = await at(`${ROOT}/node_modules/pdfjs-dist/legacy/build/pdf.mjs`);
const files = readFileSync(LIST, 'utf8').split('\n').filter(Boolean).map((line) => line.split('\t')).filter((_, index) => index % Number(STEP) === Number(FROM)); writeFileSync(OUT, '');
for (const [file = '', password] of files) {
  all.NAMES.length = 0;
  try {
    const task = getDocument({ data: new Uint8Array(readFileSync(file)), password, verbosity: 0, standardFontDataUrl: `${ROOT}/node_modules/pdfjs-dist/standard_fonts/`, cMapUrl: `${ROOT}/node_modules/pdfjs-dist/cmaps/`, useSystemFonts: false }); const doc = await task.promise;
    for (let number = 1; number <= Math.min(doc.numPages, 60); number++) { const page = await doc.getPage(number); await page.getTextContent().catch(() => {}); page.cleanup(); }
    await task.destroy();
  } catch {}
  const lines = new Set(all.NAMES.map((one: unknown[]) => JSON.stringify([...one, file.replace(/^.*?corpora\//, '')]))); if (lines.size) appendFileSync(OUT, `${[...lines].join('\n')}\n`);
}
process.exit(0);
