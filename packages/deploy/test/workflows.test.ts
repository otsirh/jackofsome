import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import browserTests from '../../../playwright.config.ts';
import { OLDEST } from '../../e2e/src/oldBrowser.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const WORKFLOWS = join(ROOT, '.github/workflows');
const deploy = readFileSync(join(WORKFLOWS, 'deploy.yml'), 'utf8');
const random = readFileSync(join(WORKFLOWS, 'random.yml'), 'utf8');

const UPLOAD = 'node_modules/.bin/wrangler deploy';
/** All that the job with the key does. Whatever is added here can reach the key, and with it the live site. */
const BESIDE_THE_KEY = [
  'actions/checkout',
  'actions/setup-node',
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
/** In whatever way: `secrets.NAME`, `Secrets['NAME']`, or all of them at once. */
const isKey = (value: string) => /secrets/i.test(value);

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
  }
  for (const [job, jobSteps] of Object.entries(steps)) {
    const does = jobSteps.map(what);
    found.push(...does.filter((each) => each.includes('${{')).map((each) => `runs text from outside: ${each}`));
    found.push(...does.filter(isOtherNpm).map((each) => `a package past the lock file or with its scripts: ${each}`));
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
  for (const job of ['browsers', 'oldest']) {
    expect(stepOf(workflow, job, 'actions/download-artifact')).toEqual(into('stored-site'));
    const tests = workflow.steps[job]!.filter((step) => what(step).includes('npm run e2e'));
    expect(tests.map((step) => step['env.E2E_SITE'])).toEqual(tests.map(() => 'stored-site'));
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

test('once a week the promises are tried with inputs of their own, and only that', () => {
  const { settings, steps } = read(random);
  const when = Object.entries(settings).filter(([place]) => place.startsWith('on.'));
  expect(when).toEqual([[expect.stringMatching(/^on\.schedule\.\d+\.cron$/), expect.stringMatching(/^\d+ \d+ \* \* \d$/)]]);
  expect(random).toMatch(/^ {2}workflow_dispatch:$/m);
  expect(Object.keys(steps)).toEqual(['promises']);
  expect(steps.promises!.map(what)).toEqual(['actions/checkout', 'actions/setup-node', 'npm ci --ignore-scripts', 'npm test -- random left-out']);
  // The number of the run goes up by one, and that of an input within a run, too. The zeros keep them apart.
  expect(steps.promises!.at(-1)).toMatchObject({ 'env.SEED': '${{ github.run_number }}0000000', 'env.SECONDS': expect.stringMatching(/^\d+$/) });
});

test('the oldest browsers are tried as well, and only one that nobody has any more is passed over', () => {
  const workflow = read(deploy);
  const run = workflow.steps.oldest!.filter((step) => step.run);
  const listed = workflow.settings['jobs.oldest.strategy.matrix.browser']!.slice(1, -1).split(', ');
  const parts = listed.filter((browser) => browser.startsWith('chrome_'));
  expect(listed).toEqual([...parts.map((_, index) => `chrome_${index + 1}`), ...Object.keys(OLDEST).filter((browser) => browser !== 'chrome')]);
  const env = { 'env.BROWSER': '${{ matrix.browser }}' };
  expect(run.slice(2)).toEqual([
    { run: 'node packages/e2e/src/fetchOldest.ts "${BROWSER%_*}"', ...env },
    // `fetchOldest.ts` sets these. One that is misspelled here would pass over the tests for good.
    { run: `npm run e2e -- --project=chrome109 --shard="\${BROWSER#chrome_}/${parts.length}"`, if: 'env.OLDEST_CHROME', ...env, 'env.E2E_SITE': 'stored-site' },
    { run: 'npm run e2e -- --project=firefox115', if: 'env.OLDEST_FIREFOX', 'env.E2E_SITE': 'stored-site' },
    { run: 'xvfb-run -a -s "-screen 0 4000x4000x24" npm run e2e -- --project=safari16', if: 'env.OLDEST_SAFARI', 'env.E2E_SITE': 'stored-site' },
  ]);
});

const CHECKOUT = /- uses: actions\/checkout@.*/;
const KEY = '        env:\n          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}';
const LAST_STEP = / {6}- run: node packages\/deploy.*/;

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
