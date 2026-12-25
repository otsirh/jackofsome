/**
 * Gets the site ready for one run of the browser tests: builds it, and serves the build as Cloudflare does.
 * Every run has a build of its own, on a port of its own. So the tests never see an older build, and neither
 * a second run beside this one nor a change to the code in the middle of it gets in the way.
 *
 * If E2E_SITE names a folder, that build is served instead. A deploy tests the very files it uploads.
 */
import { existsSync, mkdtempSync, readdirSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { likeCloudflare } from './cloudflare.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const SITE = join(ROOT, 'apps/web');
const RESULTS = join(ROOT, 'test-results');

// Whoever started this may be killed, and then nobody asks it to stop. But the pipe between them closes.
process.stdin.on('end', () => process.exit()).resume();
process.on('SIGTERM', () => process.exit());

forgetEarlierRuns();
const site = process.env.E2E_SITE ? resolve(ROOT, process.env.E2E_SITE) : await buildForThisRun();
if (!existsSync(join(site, 'index.html'))) throw new Error(`There is no build in ${site}`);
const { url } = await likeCloudflare(site).listen();
// playwright.config.ts waits for this line, and takes the address from it.
console.log(`Serving the site at ${url.href}`);

async function buildForThisRun(): Promise<string> {
  const outDir = mkdtempSync(join(tmpdir(), 'jackofsome-e2e-'));
  process.on('exit', () => rmSync(outDir, { recursive: true, force: true }));
  // The result has to be the same, byte for byte, as what `npm run build` makes. It would not be from another folder,
  // and under a NODE_ENV of the tests' own it would be the development version of React.
  process.chdir(SITE);
  process.env.NODE_ENV = 'production';
  await build({ root: SITE, logLevel: 'warn', build: { outDir, emptyOutDir: true } });
  return outDir;
}

/** A run keeps the traces of its failed tests in `test-results/<its process>`. Those of finished runs are out of date. */
function forgetEarlierRuns(): void {
  const isOver = (run: string) => {
    try {
      process.kill(Number(run), 0);
      return false;
    } catch {
      return true;
    }
  };
  if (!existsSync(RESULTS)) return;
  for (const run of readdirSync(RESULTS)) if (isOver(run)) rmSync(join(RESULTS, run), { recursive: true, force: true });
}

// A run in which nothing failed leaves empty folders behind. One with something in it does not let itself be removed.
process.on('exit', () => {
  for (const folder of [join(RESULTS, process.env.E2E_RUN ?? ''), RESULTS]) {
    try {
      rmdirSync(folder);
    } catch {
      return;
    }
  }
});
