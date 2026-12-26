import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

const COMMAND = resolve(import.meta.dirname, '../src/live.ts');

const page = (script: string, title = 'jackofsome') => `<!doctype html>
<html>
  <head>
    <title>${title}</title>
    <script type="module" crossorigin src="/assets/${script}.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index.css">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;
const BUILT: Record<string, string> = {
  'index.html': page('index-new'), 'assets/index-new.js': 'start();', 'assets/index.css': 'body {}', 'service-worker.js': 'keep();',
};
/** What a site answers that has all of the build but the home page. */
const withPage = (html: string) => (file: string) => (file === 'index.html' ? html : BUILT[file]);

let folder: string;
let server: Server;
let site: string;
/** What the site answers for a file, or nothing if it does not have it. */
let answer: (file: string) => string | undefined;
let asked: { file: string; by: string | undefined }[];

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'jackofsome-live-'));
  for (const [file, content] of Object.entries(BUILT)) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), content);
  }
  answer = (file) => BUILT[file];
  asked = [];
  server = createServer((request, response) => {
    const file = request.url!.slice(1) || 'index.html';
    asked.push({ file, by: request.headers['user-agent'] });
    const content = answer(file);
    response.writeHead(content === undefined ? 404 : 200).end(content);
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((closed) => server.close(closed));
  rmSync(folder, { recursive: true });
});

/** Runs the command as the deploy does, only without its long pauses. */
const look = () =>
  new Promise<{ code: number; said: string }>((done) => {
    const child = execFile(process.execPath, [COMMAND, site, folder, '0.01'], (_error, out, errors) => {
      done({ code: child.exitCode!, said: out + errors });
    });
  });
const timesAskedFor = (wanted: string) => asked.filter(({ file }) => file === wanted).length;

test('a site that answers with the build is live at the first try', async () => {
  expect(await look()).toMatchObject({ code: 0, said: expect.stringContaining('answers with this build') });
  expect(asked.map(({ file }) => file)).toEqual(['index.html', 'assets/index-new.js', 'assets/index.css', 'service-worker.js']);
  // Cloudflare may turn away a program that does not say what it is.
  for (const { by } of asked) expect(by).toMatch(/jackofsome/);
});

test('the old page is no reason to give up, until it has had the time to change', async () => {
  answer = (file) => (file === 'index.html' && timesAskedFor(file) < 4 ? page('index-old') : BUILT[file]);
  expect(await look()).toMatchObject({ code: 0 });
  expect(timesAskedFor('index.html')).toBe(4);
});

test.each<[string, typeof answer, RegExp]>([
  ['the page of an older build', withPage(page('index-old')), /The home page/],
  // The script has the same name in both, because nothing has changed in it.
  ['a page that differs only in its title', withPage(page('index-new', 'old')), /The home page/],
  // This is how some hosts answer for a file that they do not have.
  ['the home page in place of a script', (file) => BUILT[file.endsWith('.js') ? 'index.html' : file], /index-new\.js/],
  ['nothing in place of the styles', (file) => (file.endsWith('.css') ? undefined : BUILT[file]), /index\.css.*404/],
  // Nobody would notice: the page is the new one, and the worker that people have stays with them.
  ['an older service worker', (file) => (file === 'service-worker.js' ? 'keepOlder();' : BUILT[file]), /service-worker\.js/],
])('a site that goes on answering with %s fails the deploy', async (_what, answers, says) => {
  answer = answers;
  expect(await look()).toMatchObject({ code: 1, said: expect.stringMatching(says) });
  expect(timesAskedFor('index.html')).toBe(12);
});

test('a site that does not answer at all fails the deploy', async () => {
  await new Promise((closed) => server.close(closed));
  expect(await look()).toMatchObject({ code: 1, said: expect.stringContaining('ECONNREFUSED') });
});

test('what Cloudflare adds to the page does not make it another one', async () => {
  const beacon = '<script defer src="https://static.cloudflareinsights.com/beacon.min.js"></script>';
  answer = withPage(BUILT['index.html']!.replace('</body>', `${beacon}</body>`));
  expect(await look()).toMatchObject({ code: 0 });
});

test('a build that names no files is not taken for one that was found', async () => {
  answer = () => '<!doctype html>';
  writeFileSync(join(folder, 'index.html'), '<!doctype html>');
  expect(await look()).toMatchObject({ code: 1, said: expect.stringContaining('names no files') });
});
