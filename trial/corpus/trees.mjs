// The structure for screen readers of each page that was taken along, as PDFium finds it in the original and in the new file. LIST, OUT (as drive.mjs leaves it), PROGRAM
import { execFile } from 'node:child_process'; import { existsSync, readFileSync } from 'node:fs'; import { cpus } from 'node:os'; import { join } from 'node:path';
const { LIST, OUT, PROGRAM } = process.env; const [command, ...first] = PROGRAM.split(' ');
const files = readFileSync(LIST, 'utf8').trim().split('\n').map((line) => line.split('\t')); const name = (n) => files[n][0].split('/corpora/').pop();
const results = readFileSync(join(OUT, 'results.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)); const counts = new Map(results.filter((line) => line.step === 'open' && line.pages).map(({ n, pages }) => [n, pages]));
const look = (args) => new Promise((done) => execFile(command, [...first, ...args], { timeout: 90_000, killSignal: 'SIGKILL', maxBuffer: 2 ** 27 }, (error, stdout) => { try { done(JSON.parse(stdout)); } catch { done({ broken: String(error?.signal ?? error?.code) }); } }));
const stats = {}; const add = (key, by = 1) => { stats[key] = (stats[key] ?? 0) + by; }; const lines = [];
async function one(n) {
  const count = counts.get(n); const moved = join(OUT, `${n}-pages.pdf`); if (!count || !existsSync(moved)) return; const [path, password = ''] = files[n];
  for (const [from, to] of count > 1 ? [[Math.min(6, count), 1], [1, 2]] : [[1, 1]]) {
    const said = await look([path, password, `${from}`, moved, `${to}`]); const where = `${name(n)} page ${from}`;
    if (said.broken) { add('the reader broke'); lines.push(`BROKE ${where}: ${said.broken}`); continue; }
    if (said.before || said.after) { add(said.before && said.after ? 'neither is opened' : said.before ? 'only the new one is opened' : 'ONLY THE OLD ONE IS OPENED'); if (!said.before) lines.push(`LOST ${where}: ${said.after}`); continue; }
    const [had, has] = said.has; if (!had && !has) { add('pages without a structure'); continue; }
    if (!had || !has) { add(had ? 'STRUCTURE GONE' : 'structure only in the new one'); lines.push(`${had ? 'GONE' : 'NEW'} ${where}: ${said.only}`); continue; }
    add('elements in the originals', said.elements[0]); add('elements in the new files', said.elements[1]);
    if (!said.same) { add('another structure'); lines.push(`OTHER ${where} (${said.elements.join(' then ')}): ${said.where[0]}   THEN   ${said.where[1]}`); continue; }
    add('the same structure'); if (said.words) add('of these with fewer words', 1); if (said.more) { add('of these with OTHER words'); lines.push(`WORDS ${where}: ${said.more}, ${said.odd.join(' then ')}`); }
  }
}
const todo = files.map((_, n) => n); await Promise.all(Array.from({ length: cpus().length }, async () => { while (todo.length) { const n = todo.shift(); try { await one(n); } catch (error) { lines.push(`SCRIPT ${name(n)}: ${error.message}`); } } }));
console.log('\n### the structure as PDFium finds it'); for (const key of Object.keys(stats).sort()) console.log(`  ${key}: ${stats[key]}`); for (const line of lines.sort()) console.log(`  ${line.slice(0, 420)}`);
