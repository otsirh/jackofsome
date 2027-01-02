// As readers-cut.mjs, with the readers that most people have: READER=pdfium (Chrome, Edge) or pdfkit (Preview, Safari), each a program that looks at two pages and compares them.
import { execFile } from 'node:child_process'; import { existsSync, readFileSync, writeFileSync } from 'node:fs'; import { cpus } from 'node:os'; import { join } from 'node:path';
const { LIST, OUT, READER, PROGRAM } = process.env; const [command, ...first] = PROGRAM.split(' '); const files = readFileSync(LIST, 'utf8').trim().split('\n').map((line) => line.split('\t')); const name = (n) => files[n][0].replace(/^.*?corpora\//, '');
const results = readFileSync(join(OUT, 'results.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)); const counts = new Map(results.filter((line) => line.step === 'open' && line.pages).map(({ n, pages }) => [n, pages])); const others = new Map(results.filter((line) => line.step === 'redact').map(({ n, notes }) => [n, notes?.length ?? 0]));
const look = (args) => new Promise((done) => execFile(command, [...first, ...args], { timeout: 60_000, killSignal: 'SIGKILL', maxBuffer: 2 ** 27 }, (error, stdout) => { try { done(JSON.parse(stdout)); } catch { done({ broken: `${error?.signal ?? ''} ${String(error?.stderr ?? error ?? stdout).trim().split('\n').at(-1).slice(0, 120)}` }); } }));
const bare = (text) => (text ?? '').replace(/[\s\0\u0002\ufffe\u00ad]+/g, ''); const stats = {}; const add = (key) => { stats[key] = (stats[key] ?? 0) + 1; }; const lines = [];
function words(a, b) { let at = 0; while (at < a.length && a[at] === b[at]) at++; return JSON.stringify(a.slice(Math.max(0, at - 12), at + 30)) + ' then ' + JSON.stringify(b.slice(Math.max(0, at - 12), at + 30)) + ` (${a.length}, ${b.length})`; }
async function one(n) {
  const [path, password = ''] = files[n]; const count = counts.get(n); if (!count || count < 2) return; const pairs = [];
  const moved = join(OUT, `${n}-pages.pdf`); if (existsSync(moved)) pairs.push(['pages', moved, Math.min(6, count), 1, true], ['pages', moved, 1, 2, false]);
  const covered = join(OUT, `${n}-redact.pdf`); if (existsSync(covered)) for (let page = 2; page <= Math.min(3, count); page++) pairs.push(['redact', covered, page, page, true]);
  for (const [step, file, from, to, isDrawn] of pairs) {
    const said = await look([path, password, `${from}`, file, `${to}`, isDrawn ? '1' : '0']); const where = `${step} ${name(n)} page ${from}`;
    if (said.broken || said.before || said.after) { const same = said.before && said.after; add(`${READER} ${step}: ${same ? 'neither is opened' : said.broken ? 'the reader broke' : said.before ? 'only the new one is opened' : 'the new one is not opened'}`); if (!same) lines.push(`BROKE ${READER} ${where}: ${said.broken ?? said.after ?? said.before}`); continue; }
    const [was, now] = [bare(said.a), bare(said.b)]; add(`${READER} reads ${step}: ${was === now ? 'the same' : 'other'}`); if (was !== now) lines.push(`READS ${READER} ${where}: ${words(was, now)}`);
    if (isDrawn) { add(`${READER} draws ${step}: ${said.draw ? 'other' : 'the same'}`); if (said.draw) lines.push(`DRAWS ${READER} ${where}: ${said.draw}`); }
  }
}
const todo = files.map((_, n) => n); await Promise.all(Array.from({ length: cpus().length }, async () => { while (todo.length) { const n = todo.shift(); try { await one(n); } catch (error) { lines.push(`SCRIPT ${name(n)}: ${error}`); } } }));
console.log(`\n### ${READER}, where fonts were cut`); for (const key of Object.keys(stats).sort()) console.log(`  ${key}: ${stats[key]}`); for (const line of lines.sort()) console.log(`  ${line.slice(0, 330)}`); writeFileSync(join(OUT, 'readers.txt'), `${lines.join('\n')}\n`);
