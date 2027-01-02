/**
 * Builds the site as people have it in their browsers now, for the test that goes from that one to the new one:
 *
 *   node packages/e2e/src/buildEarlier.ts earlier-site
 *   E2E_EARLIER=earlier-site npm run e2e -- apps/web/e2e/upgrade.spec.ts
 *
 * It is the one in `main`. After a push to `main` that is the new one already, and BEFORE names the commit that was there.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../../..');
const [into] = process.argv.slice(2);
if (!into) throw new Error('Say into which folder the build goes');

const git = (...words: string[]) => execFileSync('git', words, { cwd: ROOT, maxBuffer: 2 ** 30 });
const commitOf = (name: string) => git('rev-parse', `${name}^{commit}`).toString().trim();
const main = commitOf('origin/main');
const earlier = commitOf(process.env.BEFORE || (main === commitOf('HEAD') ? 'HEAD~1' : main));
console.log(`The site of before is that of ${git('log', '-1', '--format=%h, "%s", %cs', earlier).toString().trim()}`);

const folder = mkdtempSync(join(tmpdir(), 'jackofsome-earlier-'));
try {
  execFileSync('tar', ['-x', '-C', folder], { input: git('archive', earlier) });
  // With the packages of its own time.
  for (const words of ['ci --ignore-scripts', 'run build']) execFileSync('npm', words.split(' '), { cwd: folder, stdio: 'inherit' });
  cpSync(join(folder, 'apps/web/dist'), resolve(ROOT, into), { recursive: true });
} finally {
  rmSync(folder, { recursive: true, force: true });
}
