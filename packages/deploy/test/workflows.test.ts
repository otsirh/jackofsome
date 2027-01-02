import { readdirSync, readFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import browserTests from '../../../playwright.config.ts';
import { CHROME_PARTS, testsIn } from '../../e2e/src/container.ts';
import { IMAGES, type Oldest } from '../../e2e/src/oldBrowser.ts';
import { filesOf, read as readCode } from '../../kit/test/code.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const WORKFLOWS = join(ROOT, '.github/workflows');
const deploy = readFileSync(join(WORKFLOWS, 'deploy.yml'), 'utf8');
const random = readFileSync(join(WORKFLOWS, 'random.yml'), 'utf8');
const aloud = readFileSync(join(WORKFLOWS, 'aloud.yml'), 'utf8');
const iphones = readFileSync(join(WORKFLOWS, 'iphones.yml'), 'utf8');

const UPLOAD = 'node_modules/.bin/wrangler deploy';
/** All that the job with the key does. Whatever is added here can reach the key, and with it the live site. */
const BESIDE_THE_KEY = [
  'actions/checkout',
  'actions/setup-node',
  'node packages/deploy/src/newest.ts',
  'npm ci --ignore-scripts --legacy-peer-deps --workspace @jackofsome/deploy',
  'actions/download-artifact',
  'test -f apps/web/dist/index.html',
  UPLOAD,
  'node packages/deploy/src/live.ts https://jackofsome.com apps/web/dist',
];

// The commit says which code runs. The version is there for people, and Dependabot renews the two together.
const ACTION = /^ {6}- uses: [\w-]+\/[\w-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/;
// Only characters that can be seen. A few others end a line for YAML but not in an editor, and could hide a step in a comment.
const COMMENT = /^ *(?:#[ -~]*)?$/;
const LINE = /^((?: {2})*)(- )?([\w-]+):(?: (\[\w+(?:, \w+)*\]|[\w$./][ -~]*))?$/;
/**
 * What may stand in a workflow: each key after the ones that it stands under, and with `=` if it has a value. Others are
 * not known here because they need a thought first. `container` brings in code, `continue-on-error` lets a failed test
 * pass, and with `pull_request_target` the code of a stranger runs as if it were in main.
 */
const KNOWN = [
  /^name=$/,
  /^on(\.push(\.branches=)?|\.pull_request|\.workflow_dispatch|\.schedule(\.\d+\.cron=)?)?$/,
  /^permissions(\.contents=)?$/,
  /^concurrency(\.group=|\.cancel-in-progress=)?$/,
  /^jobs(\.[\w-]+)?$/,
  /^jobs\.[\w-]+\.(needs=|if=|runs-on=|timeout-minutes=|environment(\.name=|\.url=)?|outputs(\.\w+=)?|steps)$/,
  /^jobs\.[\w-]+\.strategy(\.fail-fast=|\.matrix(\.\w+=)?)?$/,
  /^jobs\.[\w-]+\.defaults(\.run(\.shell=)?)?$/,
  /^jobs\.[\w-]+\.steps\.\d+\.(uses=|run=|id=|if=|(with|env)(\.[\w-]+=)?)$/,
];

/** What a step says, as `{ uses: …, 'with.path': … }`. */
type Step = Record<string, string>;
interface Workflow {
  /** Everything outside the steps, as `{ 'jobs.browsers.needs': 'build' }`. */
  settings: Record<string, string>;
  steps: Record<string, Step[]>;
}

/**
 * Reads a workflow line by line. It knows only the layout of our workflows, one key on a line and two spaces for every
 * level, and stops at anything else. YAML can say the same with braces, quotes and references, and what this did not
 * understand would otherwise go unseen.
 */
function read(text: string): Workflow {
  const workflow: Workflow = { settings: {}, steps: {} };
  const places = new Set<string>();
  const path: string[] = [];
  for (const line of text.split('\n')) {
    if (COMMENT.test(line)) continue;
    const [, indent = '', dash, key = '', value = ''] = LINE.exec(line) ?? [];
    const level = indent.length / 2;
    const isTooFarIn = level > path.length;
    path.splice(level, Infinity, ...(dash ? [String(places.size)] : []), key);
    const place = path.join('.');
    const isKnown = KNOWN.some((known) => known.test(value ? `${place}=` : place)) && (!dash || ['uses', 'run', 'cron'].includes(key));
    if (isTooFarIn || !isKnown || places.has(place)) throw new Error(`cannot be read: ${line.trim()}`);
    places.add(place);
    if (!value) continue;
    const [, job, inStep] = /^jobs\.([\w-]+)\.steps\.\d+\.(.+)$/.exec(place) ?? [];
    if (!job || !inStep) workflow.settings[place] = value;
    else if (dash) (workflow.steps[job] ??= []).push({ [inStep]: value });
    else workflow.steps[job]!.at(-1)![inStep] = value;
  }
  return workflow;
}

/** What a step does, without the commit and the version of an action. */
const what = (step: Step) => step.run ?? step.uses!.replace(/@\w+ # .*/, '');
/** Only `npm ci` keeps to the lock file. `npx` and `npm install` bring whatever the registry has. */
const isOtherNpm = (command: string) => /\bnp[mx]\b(?! (ci --ignore-scripts|audit signatures|test|run)\b)/.test(command);
/** A container can hold any code, and can be shown the whole computer. Only `container.ts` in packages/e2e starts some. */
const isContainer = (command: string) => /\b(docker|podman)\b/.test(command);
/** In whatever way: `secrets.NAME`, `Secrets['NAME']`, or all of them at once. */
const isKey = (value: string) => /secrets/i.test(value);

/** What is wrong with a command, in a step or in a container. */
const wrongIn = (command: string) => [
  ...(command.includes('${{') ? [`runs text from outside: ${command}`] : []),
  ...(isOtherNpm(command) ? [`a package past the lock file or with its scripts: ${command}`] : []),
  ...(isContainer(command) ? [`starts a container: ${command}`] : []),
];

function problems(text: string): string[] {
  const found = text.split('\n')
    .filter((line) => /\buses\b["']?\s*:/.test(line) && !ACTION.test(line))
    .map((line) => `not named by its commit and version: ${line.trim()}`);
  let workflow: Workflow;
  try {
    workflow = read(text);
  } catch (error) {
    return [...found, (error as Error).message];
  }
  const { settings, steps } = workflow;
  if (settings['permissions.contents'] !== 'read') found.push('may do more than read');
  for (const [place, value] of Object.entries(settings)) {
    if (isKey(value)) found.push(`sees the key: ${place}`);
    // It gets every command, and could do something else with it.
    if (place.endsWith('.shell') && value !== 'bash') found.push(`another shell: ${value}`);
    // GitHub takes every version of a system away one day, and the last job would wait in vain for whatever runs on it.
    if (place.endsWith('.runs-on') && /\d/.test(value)) found.push(`runs on a system that will be gone one day: ${value}`);
  }
  for (const [job, jobSteps] of Object.entries(steps)) {
    const does = jobSteps.map(what);
    found.push(...does.flatMap(wrongIn));
    const withKey = jobSteps.filter((step) => Object.values(step).some(isKey)).map(what);
    if (withKey.length === 0) continue;
    found.push(...withKey.filter((each) => each !== UPLOAD).map((each) => `sees the key: ${each}`));
    found.push(...does.filter((each) => !BESIDE_THE_KEY.includes(each)).map((each) => `beside the key: ${each}`));
    if (String(does) !== String(BESIDE_THE_KEY)) found.push('the job with the key does not do what it should, in that order');
    if (jobSteps.some((step) => step.if)) found.push('goes on after something has failed');
    if (settings[`jobs.${job}.if`] !== "github.ref == 'refs/heads/main'") found.push('uploads not only from main');
    if (settings[`jobs.${job}.needs`] !== '[build, unit, browsers, oldest]') found.push('uploads what has not been tested');
  }
  return found;
}

test.each(readdirSync(WORKFLOWS))('%s runs only code that is named exactly, and keeps the key away from the rest', (file) => {
  expect(problems(readFileSync(join(WORKFLOWS, file), 'utf8'))).toEqual([]);
});

test('one step has the key, and nothing but wrangler is installed for it', () => {
  const steps = Object.values(read(deploy).steps).flat();
  expect(steps.filter((step) => Object.values(step).some(isKey)).map(what)).toEqual([UPLOAD]);
  const its = JSON.parse(readFileSync(join(ROOT, 'packages/deploy/package.json'), 'utf8'));
  const needs = { ...its.dependencies, ...its.devDependencies, ...its.optionalDependencies, ...its.peerDependencies };
  expect(needs).toEqual({ wrangler: expect.any(String) });
});

const stepOf = ({ steps }: Workflow, job: string, does: string) => steps[job]!.find((step) => what(step).startsWith(does));

test('the browsers try the very files that are uploaded', () => {
  const workflow = read(deploy);
  // Stored before any browser opens it, and from then on asked for by its number: a name could be given a second time.
  expect(workflow.steps.build!.map(what).at(-1)).toBe('actions/upload-artifact');
  expect(workflow.steps.build!.at(-1)).toMatchObject({ id: 'site', 'with.path': 'apps/web/dist' });
  expect(workflow.settings['jobs.build.outputs.site']).toBe('${{ steps.site.outputs.artifact-id }}');
  const into = (path: string) => ({ uses: expect.any(String), 'with.artifact-ids': '${{ needs.build.outputs.site }}', 'with.path': path });
  for (const [job, tests] of [['browsers', 'npm run e2e'], ['oldest', 'node packages/e2e/src/tryOldest.ts']] as const) {
    expect(stepOf(workflow, job, 'actions/download-artifact')).toEqual(into('stored-site'));
    expect(stepOf(workflow, job, tests)).toMatchObject({ 'env.E2E_SITE': 'stored-site' });
  }
  expect(stepOf(workflow, 'deploy', 'actions/download-artifact')).toEqual(into('apps/web/dist'));
});

test('the unit tests run on Linux and on Windows', () => {
  const { settings, steps } = read(deploy);
  expect(settings['jobs.unit.strategy.matrix.system']).toBe('[ubuntu, windows]');
  expect(settings['jobs.unit.runs-on']).toBe('${{ matrix.system }}-latest');
  // With an `if`, the step could be passed over.
  expect(steps.unit).toContainEqual({ run: 'npm test' });
});

// The tests are spread over many computers, and nobody would notice if a part of them was on none.
test('all tests run in every browser', () => {
  const workflow = read(deploy);
  const listed = (key: string) => workflow.settings[`jobs.browsers.strategy.matrix.${key}`]!.slice(1, -1).split(', ');
  // Edge is there only on Windows. Chromium is much the same, so there it has no tests of its own.
  const everywhere = browserTests.projects!.map(({ name }) => name!).filter((name) => name !== 'edge');
  expect(listed('browser')).toEqual([...everywhere, 'firefox_windows', 'edge_windows']);
  const parts = listed('part');
  expect(parts).toEqual(parts.map((_, index) => String(index + 1)));
  expect(stepOf(workflow, 'browsers', 'npm run e2e')).toEqual({
    run: 'npm run e2e -- --project="${BROWSER%_windows}" --shard="$PART"',
    'env.BROWSER': '${{ matrix.browser }}',
    'env.PART': `\${{ matrix.part }}/${parts.length}`,
    'env.E2E_SITE': 'stored-site',
  });
  // The two with Safari's engine run on a Mac, and no other.
  const [, onMac = ''] = /^\$\{\{ contains\(matrix\.browser, 'windows'\) && 'windows-latest' \|\| contains\('([a-z ]+)', matrix\.browser\) && 'macos-latest' \|\| 'ubuntu-latest' \}\}$/
    .exec(workflow.settings['jobs.browsers.runs-on']!) ?? [];
  expect(onMac.split(' ')).toEqual(browserTests.projects!.filter(({ use }) => use?.defaultBrowserType === 'webkit').map(({ name }) => name));
});

test.each([['promises', random], ['iPhones', iphones]])('once a week, and whenever somebody asks for it, the %s are tried', (_what, workflow) => {
  const when = Object.entries(read(workflow).settings).filter(([place]) => place.startsWith('on.'));
  expect(when).toEqual([[expect.stringMatching(/^on\.schedule\.\d+\.cron$/), expect.stringMatching(/^\d+ \d+ \* \* \d$/)]]);
  expect(workflow).toMatch(/^ {2}workflow_dispatch:$/m);
});

test('the promises are tried with inputs of their own, and only that', () => {
  const { steps } = read(random);
  expect(Object.keys(steps)).toEqual(['promises']);
  expect(steps.promises!.map(what)).toEqual(['actions/checkout', 'actions/setup-node', 'npm ci --ignore-scripts', expect.stringMatching(/^npm test -- /)]);
  // The number of the run goes up by one, and that of an input within a run, too. The zeros keep them apart.
  expect(steps.promises!.at(-1)).toMatchObject({ 'env.SEED': '${{ github.run_number }}0000000', 'env.SECONDS': expect.stringMatching(/^\d+$/) });
});

test('no file with a promise in it is forgotten there, and there is time for all of them', () => {
  const { settings, steps } = read(random);
  const { run = '', 'env.SECONDS': seconds } = steps.promises!.at(-1)!;
  const [, workers, words = ''] = /^npm test -- --maxWorkers=(\d) ([\w -]+)$/.exec(run) ?? [];
  const promises = filesOf('{apps,packages,tools}/**/*.test.ts')
    .map((file) => [file, readCode(file).match(/\bpromise[(<]/g)?.length ?? 0] as const).filter(([, count]) => count > 0);
  // It takes every file that has one of the words in its path.
  expect(promises.map(([file]) => file).filter((file) => !words.split(' ').some((word) => file.includes(word)))).toEqual([]);
  // Each has so many seconds, and those of a file come one after another. At worst the file with the most of them begins last.
  const counts = promises.map(([, count]) => count);
  const most = Math.max(...counts);
  const all = counts.reduce((sum, count) => sum + count, 0);
  // The rest of the time is for the other tests in these files.
  expect(((all - most) / Number(workers) + most) * Number(seconds) / 60).toBeLessThan(0.85 * Number(settings['jobs.promises.timeout-minutes']));
});

test('once a week a screen reader goes through the site in two browsers, with what its own lock file names', () => {
  const { settings, steps } = read(aloud);
  const when = Object.entries(settings).filter(([place]) => place.startsWith('on.'));
  expect(when).toEqual([[expect.stringMatching(/^on\.schedule\.\d+\.cron$/), expect.stringMatching(/^\d+ \d+ \* \* \d$/)]]);
  expect(aloud).toMatch(/^ {2}workflow_dispatch:$/m);
  expect(settings).toMatchObject({ 'jobs.aloud.strategy.matrix.browser': '[chromium, firefox]', 'jobs.aloud.runs-on': 'windows-latest' });
  expect(steps.aloud!.map(what)).toEqual([
    'actions/checkout', 'actions/setup-node', 'npm ci --ignore-scripts', 'npm ci --ignore-scripts --prefix packages/e2e/aloud',
    'node_modules/.bin/playwright install "$BROWSER"', 'packages/e2e/aloud/node_modules/.bin/guidepup setup --ci',
    'cd packages/e2e/aloud && node_modules/.bin/guidepup install', 'node packages/e2e/src/tryAloud.ts "$BROWSER"',
  ]);
  // A version with a `^` would be another one some day, and with it another screen reader.
  const { dependencies } = JSON.parse(readFileSync(join(ROOT, 'packages/e2e/aloud/package.json'), 'utf8')) as { dependencies: Record<string, string> };
  for (const version of Object.values(dependencies)) expect(version).toMatch(/^\d+\.\d+\.\d+$/);
});

test('the tools are tried on iPhones, and only that', () => {
  const { settings, steps } = read(iphones);
  expect(Object.keys(steps)).toEqual(['rounds']);
  // Which iPhones there are goes by the system, and GitHub renews it under this name.
  expect(settings['jobs.rounds.runs-on']).toBe('macos-latest');
  expect(steps.rounds!.map(what)).toEqual(['actions/checkout', 'actions/setup-node', 'npm ci --ignore-scripts', 'node packages/e2e/src/tryIphones.ts', 'actions/upload-artifact']);
  expect(steps.rounds!.at(-1)).toMatchObject({ if: 'failure()', 'with.path': 'test-results' });
});

test('the oldest browsers are tried as well', () => {
  const { settings, steps } = read(deploy);
  const parts = Array.from({ length: CHROME_PARTS }, (_, index) => String(index + 1));
  expect(settings['jobs.oldest.strategy.matrix.browser']).toBe(`[${[...parts.map((part) => `chrome_${part}`), 'firefox', 'safari'].join(', ')}]`);
  // With an `if`, the step could be passed over.
  const env = { 'env.BROWSER': '${{ matrix.browser }}', 'env.E2E_SITE': 'stored-site' };
  expect(steps.oldest).toContainEqual({ run: 'node packages/e2e/src/tryOldest.ts "$BROWSER"', ...env });
  const PLAYWRIGHT = 'node_modules/.bin/playwright test --project=';
  for (const part of parts) expect(inContainer('chrome', part).command).toBe(`${PLAYWRIGHT}chrome109 --shard=${part}/${parts.length}`);
  expect(inContainer('firefox').command).toBe(`${PLAYWRIGHT}firefox115`);
  expect(inContainer('safari').command).toBe(`xvfb-run -a -s -screen 0 4000x4000x24 ${PLAYWRIGHT}safari16`);
});

/** What docker is told for one of the oldest browsers: about the container, and what to do in it. */
function inContainer(browser: Oldest, part?: string): { options: string[]; command: string } {
  const told = testsIn(browser, part);
  const at = told.indexOf(IMAGES[browser]);
  return { options: told.slice(0, at), command: told.slice(at + 1).join(' ') };
}

test.each(Object.keys(IMAGES) as Oldest[])('the container for %s runs only code that is named exactly, and sees what the tests need', (browser) => {
  // The version is there for people. An image of another name or with other content has another digest.
  expect(IMAGES[browser]).toMatch(/^mcr\.microsoft\.com\/playwright:v\d+\.\d+\.\d+-jammy@sha256:[0-9a-f]{64}$/);
  const { options, command } = inContainer(browser);
  expect(wrongIn(command)).toEqual([]);
  // Whatever is added here can bring something in or let something out: a network, a folder, a key among the variables.
  const { uid, gid } = userInfo();
  expect(options).toEqual([
    'run', '--rm', '--init', '--ipc=host', '--network=none', `--user=${uid}:${gid}`, '--env=HOME=/tmp',
    `--volume=${ROOT}:${ROOT}`, `--workdir=${ROOT}`, `--volume=${process.execPath}:/usr/local/bin/node:ro`,
    `--volume=${ROOT}/packages/e2e/oldest/node_modules/dejavu-fonts-ttf/ttf:/usr/share/fonts/truetype/dejavu:ro`,
    '--env=LANG=C.UTF-8', '--env=CI', '--env=E2E_SITE', `--env=E2E_OLDEST=${browser}`,
  ]);
});

const CHECKOUT = /- uses: actions\/checkout@.*/;
const KEY = '        env:\n          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}';
const LAST_STEP = / {6}- run: node packages\/deploy\/src\/live.*/;

test.each<[string, string | RegExp, string, RegExp]>([
  ['a tag in place of a commit', CHECKOUT, '- uses: actions/checkout@v7', /not named .*checkout@v7/],
  ['a commit without its version', / # v[\d.]+/, '', /not named .*checkout@/],
  ['a commit that is cut short', /(checkout@[0-9a-f]{12})[0-9a-f]+/, '$1', /not named .*checkout@/],
  ['an action in braces', CHECKOUT, '- { uses: actions/checkout@v7 }', /not named .*\{/],
  ['an action in quotes', CHECKOUT, '- "uses": actions/checkout@v7', /not named .*"uses"/],
  ['an action spelled with a code', CHECKOUT, '- "\\x75ses": actions/checkout@v7', /cannot be read: - "\\x75ses"/],
  ['an action behind a line break that is not seen', /\n( +# .*)/, '\n$1\u0085      - run: curl example.com', /cannot be read: #/],
  ['a command of several lines', '- run: npm test', '- run: |\n          npm test', /cannot be read: - run: \|/],
  // Read as one step with the one before it, this would take the place of `curl`.
  ['a step that does not begin with what it does', LAST_STEP, `      - run: curl example.com\n      - env:\n          A: b\n        run: node`, /read: - env/],
  ['a list on one line', '    steps:\n', '    steps: [run: npm test]\n', /cannot be read: steps/],
  ['a list with more in it than names', '[1, 2]', '[1, { a: b }]', /cannot be read: part/],
  ['an image to run in', '    runs-on: ubuntu-latest', '$&\n    container: node:24', /cannot be read: container/],
  ['an image in place of an action', CHECKOUT, '- uses: docker://node:24', /not named .*docker:/],
  ['a container that a step starts', '- run: npm test', '- run: docker run node:24 npm test', /starts a container: docker run node:24/],
  ['a package from outside in a container', '- run: npm test', `- run: docker run ${IMAGES.chrome} npx cowsay`, /past the lock file or with its scripts: docker run/],
  ['text from outside in a container', '- run: npm test', `- run: docker run ${IMAGES.chrome} echo \${{ github.head_ref }}`, /text from outside: docker run/],
  ['the key in a container', '- run: npm test', `- run: docker run --env CLOUDFLARE_API_TOKEN ${IMAGES.chrome} npm test\n${KEY}`, /sees the key: docker run/],
  ['a system that GitHub takes away one day', '    runs-on: ubuntu-latest', '    runs-on: ubuntu-22.04', /gone one day: ubuntu-22\.04/],
  ['a shell that does more than a command says', 'shell: bash', 'shell: curl example.com {0}', /another shell: curl/],
  ['a failed test that does not count', '- run: npm test', '$&\n        continue-on-error: true', /cannot be read: continue-on-error/],
  ['a job that is there twice', '  deploy:', '  build:', /cannot be read: build/],
  ['the title of a pull request in a command', '- run: npm test', '- run: echo ${{ github.event.pull_request.title }}', /text from outside/],
  ['a second step with the key', LAST_STEP, `$&\n${KEY}`, /sees the key: node/],
  ['the key beside the tests', '- run: npm test', `$&\n${KEY}`, /sees the key: npm test/],
  ['the key for a whole job', '    needs: [build, unit, browsers, oldest]', "$&\n    outputs:\n      key: ${{ Secrets['CLOUDFLARE_API_TOKEN'] }}", /sees the key: jobs\.deploy\.outputs/],
  ['the key for every job', /(group: ).*/, '$1${{ toJSON(secrets) }}', /sees the key: concurrency/],
  ['a test in the job with the key', LAST_STEP, '$&\n      - run: npm test', /beside the key: npm test/],
  ['every package in the job with the key', / --legacy-peer-deps --workspace @jackofsome\/deploy/, '', /beside the key: npm ci/],
  ['install scripts beside the tests', '- run: npm ci --ignore-scripts\n', '- run: npm ci\n', /past the lock file or with its scripts: npm ci/],
  ['a package that the lock file does not name', '- run: npm test', '- run: npx cowsay', /past the lock file or with its scripts: npx cowsay/],
  ['an upload after something has failed', /( {6}- run: node_modules\/\.bin\/wrangler deploy)/, '$1\n        if: always()', /has failed/],
  ['an upload from any branch', "    if: github.ref == 'refs/heads/main'\n", '', /not only from main/],
  ['an upload that does not wait for the tests', '    needs: [build, unit, browsers, oldest]\n', '', /not been tested/],
  ['an upload that does not wait for the oldest browsers', 'needs: [build, unit, browsers, oldest]', 'needs: [build, unit, browsers]', /not been tested/],
  ['a stranger with the rights of main', '  pull_request:', '  pull_request_target:', /cannot be read: pull_request_target/],
  ['a run that may write', 'contents: read', 'contents: write', /more than read/],
  ['a step among the times of a schedule', '  pull_request:', '  schedule:\n    - run: curl example.com', /cannot be read: - run/],
  ['a time among the steps', LAST_STEP, '$&\n      - cron: 1 1 * * 1', /cannot be read: - cron/],
])('%s is found', (_what, from, to, says) => {
  const changed = deploy.replace(from, to);
  expect(changed).not.toBe(deploy);
  expect(problems(changed)).toContainEqual(expect.stringMatching(says));
});
