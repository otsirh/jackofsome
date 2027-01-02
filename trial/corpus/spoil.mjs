// Spoils the code in one place at a time and says what no unit test and no type notices. Only for a branch that is thrown away.
//   node spoil.mjs list                     how many places there are, by kind and folder
//   node spoil.mjs reach <how many>         draws a fair sample, and finds out which test files come by each place: reach.json
//   node spoil.mjs run <part> <of>          spoils the places of this part, four at a time, and prints what nobody noticed
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, globSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const ROOT = process.cwd();
const { parseAst } = await import(createRequire(join(ROOT, 'package.json')).resolve('rolldown/parseAst'));
const FILES = [
  ...globSync(['packages/{kit,pdf,image}/src/**/*.ts', 'tools/*/src/engine/**/*.ts', 'tools/{json,diff,resize}/src/*.ts'], { cwd: ROOT }),
].filter((file) => !/\/locales\/|messages\.ts$|\.d\.ts$/.test(file)).sort();

/** Every place of a file that can be spoiled, and with what. Found by its syntax tree. */
function placesIn(file) {
  const code = readFileSync(join(ROOT, file), 'utf8');
  const places = [];
  const text = ({ start, end }) => code.slice(start, end);
  const add = (kind, node, into, probe = node, isStatement = false, isListed = true) => {
    const line = code.slice(0, node.start).split('\n').length;
    places.push({ file, kind, start: node.start, end: node.end, into, line, probe: [probe.start, probe.end], isStatement, isListed, code: text(node).replace(/\s+/g, ' ').slice(0, 130) });
  };
  const isNothing = (node) => (node.type === 'Literal' && node.value === null && node.raw === 'null') || (node.type === 'Identifier' && node.name === 'undefined');
  const visit = (node, parent) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach((one) => visit(one, parent));
    if (typeof node.type !== 'string') return;
    if (/^TS(?!AsExpression|NonNull|Satisfies|ParameterProperty)/.test(node.type)) return;
    const isListed = ['BlockStatement', 'Program', 'SwitchCase', 'StaticBlock'].includes(parent?.type);
    const statement = (kind, into, at = node) => add(kind, at, into, node, true, isListed);
    switch (node.type) {
      case 'ExpressionStatement': {
        const callee = node.expression.type === 'CallExpression' && node.expression.callee;
        if (!node.directive && !(callee && text(callee).startsWith('console.'))) statement('drop', ';');
        break;
      }
      case 'ThrowStatement': case 'ContinueStatement': statement('drop', ';'); break;
      case 'ReturnStatement':
        if (!node.argument) statement('drop', ';');
        else if (node.argument.type === 'Literal' && typeof node.argument.value === 'boolean') statement('flip', String(!node.argument.value), node.argument);
        else if (!isNothing(node.argument)) statement('nothing', 'undefined as never', node.argument);
        break;
      case 'IfStatement': case 'ConditionalExpression': add('negate', node.test, `!(${text(node.test)})`); break;
      case 'LogicalExpression':
        if (node.operator !== '??') add('swap', node, `((${text(node.left)}) ${node.operator === '&&' ? '||' : '&&'} (${text(node.right)}))`);
        break;
      case 'BinaryExpression': {
        const other = { '<': '<=', '<=': '<', '>': '>=', '>=': '>' }[node.operator];
        const isTest = ['IfStatement', 'ConditionalExpression'].includes(parent?.type) && parent.test === node;
        if (other) add('edge', node, `((${text(node.left)}) ${other} (${text(node.right)}))`);
        else if (['===', '!=='].includes(node.operator) && !isTest) add('equal', node, `((${text(node.left)}) ${node.operator === '===' ? '!==' : '==='} (${text(node.right)}))`);
        else if (['+', '-'].includes(node.operator) && node.right.type === 'Literal' && node.right.value === 1) add('one', node, `(${text(node.left)})`);
        break;
      }
      case 'ArrowFunctionExpression':
        if (node.expression && !isNothing(node.body) && !(node.body.type === 'UnaryExpression' && node.body.operator === 'void') && node.body.type !== 'AssignmentExpression') add('nothing', node.body, '(undefined as never)');
        break;
    }
    for (const [key, child] of Object.entries(node)) {
      if (['typeAnnotation', 'typeParameters', 'typeArguments', 'returnType', 'superTypeArguments', 'implements'].includes(key)) continue;
      if (child && typeof child === 'object') visit(child, node);
    }
  };
  visit(parseAst(code, { lang: file.endsWith('x') ? 'tsx' : 'ts' }), null);
  return places;
}

/** Always the same numbers, so that every computer draws the same. */
function shuffled(list, seed) {
  const all = [...list];
  for (let at = all.length - 1; at > 0; at--) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const other = (seed >>> 8) % (at + 1);
    [all[at], all[other]] = [all[other], all[at]];
  }
  return all;
}

const everywhere = () => FILES.flatMap(placesIn);
const count = (list, by) => Object.entries(Object.groupBy(list, by)).map(([key, { length }]) => `${key} ${length}`).join(', ');
const folderOf = ({ file }) => file.replace(/^((packages|tools)\/[^/]+).*/, '$1');

/** Lets every place of the sample tell when somebody comes by. Nothing else changes in what the code does. */
function probed(file, places) {
  const code = readFileSync(join(ROOT, file), 'utf8');
  const opens = new Map();
  const closes = new Map();
  const put = (map, at, value) => map.set(at, [...(map.get(at) ?? []), value]);
  const sorted = [...places].sort((a, b) => a.probe[0] - b.probe[0] || b.probe[1] - a.probe[1] || Number(b.isStatement) - Number(a.isStatement));
  for (const { id, probe: [start, end], isStatement, isListed } of sorted) {
    const call = `globalThis.__came?.(${id})`;
    put(opens, start, isStatement ? (isListed ? `${call};` : `{${call};`) : `(${call},`);
    const close = isStatement ? (isListed ? '' : '}') : ')';
    closes.set(end, [close, ...(closes.get(end) ?? [])]);
  }
  let out = '';
  let last = 0;
  for (const at of [...new Set([...opens.keys(), ...closes.keys()])].sort((a, b) => a - b)) {
    out += code.slice(last, at) + (closes.get(at) ?? []).join('') + (opens.get(at) ?? []).join('');
    last = at;
  }
  return out + code.slice(last);
}

const HERE = import.meta.dirname;
const mode = process.argv[2];
if (mode === 'list') {
  const all = everywhere();
  console.log(`${FILES.length} files, ${all.length} places: ${count(all, ({ kind }) => kind)}`);
  console.log(count(all, folderOf));
} else if (mode === 'reach') {
  const all = everywhere();
  const sample = shuffled(all, 2027).slice(0, Number(process.argv[3])).map((place, id) => ({ ...place, id }));
  rmSync('came', { recursive: true, force: true });
  mkdirSync('came');
  const kept = new Map();
  for (const [file, places] of Object.entries(Object.groupBy(sample, ({ file }) => file))) {
    kept.set(file, readFileSync(file));
    writeFileSync(file, probed(file, places));
  }
  writeFileSync('came.setup.ts', `
    import { writeFileSync } from 'node:fs';
    import { afterAll, expect } from 'vitest';
    const came = new Set<number>();
    Object.assign(globalThis, { __came: (id: number) => void came.add(id) });
    afterAll(() => writeFileSync(${JSON.stringify(resolve('came'))} + '/' + crypto.randomUUID() + '.json', JSON.stringify({ test: expect.getState().testPath, came: [...came] })));`);
  writeFileSync('came.config.ts', `
    import { mergeConfig } from 'vitest/config';
    import base from './vitest.config.ts';
    export default mergeConfig(base, { test: { setupFiles: ['./came.setup.ts'] } });`);
  const { status } = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', 'came.config.ts', '--reporter=json', '--outputFile=came.json', ...process.argv.slice(4)], { stdio: 'ignore' });
  for (const [file, bytes] of kept) writeFileSync(file, bytes);
  const relative = (path) => path.replace(`${ROOT}/`, '');
  const { testResults } = JSON.parse(readFileSync('came.json', 'utf8'));
  const times = Object.fromEntries(testResults.map(({ name, startTime, endTime }) => [relative(name), Math.round(endTime - startTime)]));
  const failed = testResults.filter(({ status }) => status !== 'passed').map(({ name, message, assertionResults }) => `${relative(name)}: ${assertionResults.find(({ status }) => status === 'failed')?.fullName ?? message}`.slice(0, 200));
  for (const name of readdirSync('came')) {
    const { test, came } = JSON.parse(readFileSync(join('came', name), 'utf8'));
    for (const id of came) (sample[id].tests ??= []).push(relative(test));
  }
  writeFileSync('reach.json', JSON.stringify({ sample, times }));
  console.log(`Tests ended with ${status}. Of ${all.length} places ${sample.length} were drawn: ${count(sample, ({ kind }) => kind)}.`);
  console.log(`Test files: ${Object.keys(times).length}, together ${Math.round(Object.values(times).reduce((a, b) => a + b, 0) / 1000)} s. These did not pass with the probes in:\n${failed.join('\n')}`);
  const lost = sample.filter(({ tests }) => !tests);
  console.log(`No unit test comes by ${lost.length} of them:`);
  console.log(Object.entries(Object.groupBy(lost, ({ file }) => file)).map(([file, places]) => `UNREACHED ${file}: ${places.map(({ line, kind }) => `${line}${kind[0]}`).join(' ')}`).join('\n'));
} else if (mode === 'run') {
  const [part, parts] = process.argv.slice(3).map(Number);
  const end = Date.now() + Number(process.env.MINUTES ?? 30) * 60_000;
  const { sample, times } = JSON.parse(readFileSync('reach.json', 'utf8'));
  const own = sample.filter(({ tests }) => tests).filter((_, index) => index % parts === part - 1);
  // These read the code itself, so they can tell without coming by the place.
  const readers = globSync('{apps,packages,tools}/**/*.test.ts', { exclude: ['**/node_modules/**'] }).filter((file) => /\/code\.ts'/.test(readFileSync(file, 'utf8')));
  const results = [];
  const vitest = (cwd, tests, limit) => new Promise((done) => {
    const child = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--bail', '1', '--maxWorkers=1', '--reporter=dot', ...tests], { cwd, stdio: 'ignore', detached: true, env: { ...process.env, CI: '1' } });
    const timer = setTimeout(() => {
      try { process.kill(-child.pid, 'SIGKILL'); } catch {}
      done('hangs');
    }, limit);
    child.on('exit', (status) => {
      clearTimeout(timer);
      done(status === 0 ? null : 'noticed');
    });
  });
  const queue = own[Symbol.iterator]();
  const work = async (number) => {
    const copy = join(ROOT, '..', `copy-${number}`);
    rmSync(copy, { recursive: true, force: true });
    mkdirSync(join(copy, 'node_modules'), { recursive: true });
    for (const name of readdirSync(ROOT)) if (!['node_modules', '.git', 'came'].includes(name)) cpSync(join(ROOT, name), join(copy, name), { recursive: true });
    for (const name of readdirSync(join(ROOT, 'node_modules'))) if (name !== '@jackofsome') symlinkSync(join(ROOT, 'node_modules', name), join(copy, 'node_modules', name));
    cpSync(join(ROOT, 'node_modules/@jackofsome'), join(copy, 'node_modules/@jackofsome'), { recursive: true, verbatimSymlinks: true });
    for (const place of queue) {
      if (Date.now() > end) break;
      const path = join(copy, place.file);
      const code = readFileSync(path, 'utf8');
      writeFileSync(path, code.slice(0, place.start) + place.into + code.slice(place.end));
      const tests = [...new Set(place.tests)].sort((a, b) => times[a] - times[b]);
      // The quick ones first. What they take is known, and what takes far longer has no end.
      let found = null;
      let left = [...tests];
      while (left.length > 0 && !found) {
        const now = left.splice(0, left.length > 12 ? 6 : 12);
        found = await vitest(copy, now, 45_000 + 5 * now.reduce((sum, test) => sum + (times[test] ?? 1000), 0));
      }
      if (!found) {
        const tsc = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit'], { cwd: copy, encoding: 'utf8', timeout: 120_000 });
        if (tsc.status !== 0) found = 'types';
      }
      if (!found) found = await vitest(copy, readers, 300_000);
      writeFileSync(path, code);
      results.push({ ...place, found });
      if (!found) console.log(`UNNOTICED ${place.file}:${place.line} ${place.kind} [${tests.length}] ${place.code}`);
    }
  };
  await Promise.all([1, 2, 3, 4].map(work));
  console.log(`RESULT ${JSON.stringify({ part, own: own.length, tried: results.length, by: Object.fromEntries(Object.entries(Object.groupBy(results, ({ found }) => found ?? 'unnoticed')).map(([how, { length }]) => [how, length])) })}`);
}
