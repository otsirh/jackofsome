// drive.mjs: runs child.mts over a list in several processes, and begins anew after a file that one of them never ends with, or dies of. Writes results.jsonl and prints a summary.
import { spawn } from 'node:child_process'; import { createInterface } from 'node:readline'; import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'; import { cpus } from 'node:os';
const { ROOT, LIST, OUT } = process.env; const HERE = import.meta.dirname; const files = readFileSync(LIST, 'utf8').trim().split('\n'); const MANY = Number(process.env.MANY ?? cpus().length); const PATIENCE = Number(process.env.PATIENCE ?? 90) * 1000;
mkdirSync(OUT, { recursive: true }); const RESULTS = `${OUT}/results.jsonl`; writeFileSync(RESULTS, ''); const all = []; const keep = (line) => { all.push(line); appendFileSync(RESULTS, `${JSON.stringify(line)}\n`); };
const name = (n) => files[n]?.split('\t')[0].replace(process.env.BARE ?? /^.*?corpora\//, ''); const began = Date.now(); const LIMIT = Number(process.env.LIMIT ?? 60) * 60_000;
async function lane(first) {
  for (let from = first; from < files.length;) {
    if (Date.now() - began > LIMIT) { keep({ n: from, step: 'lane', threw: 'no time left' }); return; }
    from = await new Promise((done) => {
      const child = spawn(process.execPath, ['--max-old-space-size=3500', '--experimental-transform-types', '--no-warnings', `${HERE}/child.mts`], { env: { ...process.env, FROM: String(from), STEP: String(MANY) }, stdio: ['ignore', 'pipe', 'pipe'] });
      let now = { n: from, step: 'start' }, timer, errors = '', isOver = false; const wait = () => { clearTimeout(timer); timer = setTimeout(() => { keep({ n: now.n, step: now.step, noEnd: PATIENCE / 1000 }); child.kill('SIGKILL'); }, PATIENCE); }; wait();
      child.stderr.on('data', (data) => { errors = (errors + data).slice(-600); });
      createInterface({ input: child.stdout }).on('line', (line) => { let said; try { said = JSON.parse(line); } catch { return; } wait(); if (said.over) { isOver = true; return; } if (said.begins) now = said; else if (said.step === 'progress') console.log(`   ${name(now.n)} ${now.step} page ${said.number}: ${said.had}${said.many ? ` (${said.many})` : ''} ${said.ms} ms`); else keep(said); });
      child.on('close', (code, signal) => { clearTimeout(timer); if (isOver) return done(Infinity); if (signal !== 'SIGKILL' || !all.at(-1)?.noEnd) keep({ n: now.n, step: now.step, died: `${code ?? signal} ${errors.split('\n').filter((line) => /rror|FATAL|heap/.test(line)).slice(0, 2).join(' ').slice(0, 300)}` }); done(now.step === 'start' ? Infinity : now.n + MANY); });
    });
  }
}
await Promise.all(Array.from({ length: MANY }, (_, index) => lane(index)));
const steps = ['open', 'same', 'pages', 'sign', 'redact', 'compress']; const count = (list) => { const by = {}; for (const one of list) by[one] = (by[one] ?? 0) + 1; return Object.entries(by).sort((a, b) => b[1] - a[1]).map(([key, many]) => `${many}x ${key}`).join(', '); };
console.log(`\n${files.length} files in ${Math.round((Date.now() - began) / 60000)} min`); const opened = all.filter((line) => line.step === 'open' && line.pages); console.log(`opened ${opened.length}; not: ${count(all.filter((line) => line.closed).map((line) => line.closed))}`);
for (const step of steps) { const own = all.filter((line) => line.step === step); console.log(`\n### ${step}: ${own.length} tried, ${own.filter((line) => !line.wrong && !line.threw && !line.noEnd && !line.died && !line.skipped && !line.closed).length} right, ${own.filter((line) => line.skipped).length} left out`);
  for (const line of own.filter((line) => line.noEnd || line.died)) console.log(`  ${line.noEnd ? `NO END in ${line.noEnd} s` : `DIED ${line.died}`}: ${name(line.n)}`); for (const line of own.filter((line) => line.threw)) console.log(`  THREW ${name(line.n)}: ${line.threw}`); for (const line of own.filter((line) => line.wrong)) console.log(`  OTHER ${name(line.n)}: ${line.wrong.join(' // ').slice(0, Number(process.env.CUT ?? 420))}`); for (const line of own.filter((line) => line.still?.length)) console.log(`  STILL ${name(line.n)}: ${line.still.join(' ')}`); }
console.log('\n### slow'); for (const line of all.filter((line) => line.ms > 8000).sort((a, b) => b.ms - a.ms).slice(0, 40)) console.log(`  ${(line.ms / 1000).toFixed(1)} s ${line.step}: ${name(line.n)}`); for (const line of all.filter((line) => !steps.includes(line.step))) console.log(`  ${line.step}: ${name(line.n)} ${line.threw ?? line.what ?? line.died ?? ''}`);
