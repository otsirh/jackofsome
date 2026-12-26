/**
 * Checks that the live site answers with the build that was uploaded, and fails if it does not:
 *
 *   node packages/deploy/src/live.ts https://jackofsome.com apps/web/dist
 *
 * After an upload Cloudflare has the files, but that does not say what the address answers. A new version also takes a
 * while to get everywhere, and until then a page and its script may come from two versions. So every try looks at both.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const TRIES = 12;
const [site, folder, seconds = '10'] = process.argv.slice(2) as [string, string, string?];

const page = await readFile(join(folder, 'index.html'), 'utf8');
/** What the site starts with: its first script and its styles. */
const files = Array.from(page.matchAll(/ (?:src|href)="\/(assets\/[^"]+)"/g), ([, file]) => file!);
if (files.length === 0) throw new Error(`The home page in ${folder} names no files.`);
// People keep the one that they have until this address gives them another, so it matters more than any other file.
files.push('service-worker.js');

for (let attempt = 1; ; attempt++) {
  const difference = await findDifference().catch((error: Error) => String(error.cause ?? error));
  if (!difference) break;
  console.log(`Try ${attempt} of ${TRIES}: ${difference}`);
  if (attempt === TRIES) {
    console.error(`${site} does not answer with this build.`);
    process.exit(1);
  }
  await pause(Number(seconds) * 1000);
}
console.log(`${site} answers with this build.`);

async function findDifference(): Promise<string | undefined> {
  if (!hasLinesOf(page, String(await get('')))) return 'The home page is not the one that was built.';
  for (const file of files) {
    if (!(await get(file)).equals(await readFile(join(folder, file)))) return `${file} is not the one that was built.`;
  }
}

/** Not whether the two are the same: Cloudflare may add a script for its statistics to a page, which our policy stops. */
function hasLinesOf(built: string, live: string): boolean {
  let end = 0;
  return built.split('\n').every((line) => {
    const start = live.indexOf(line.trim(), end);
    end = start + line.trim().length;
    return start !== -1;
  });
}

async function get(file: string): Promise<Buffer> {
  // Cloudflare may turn away a program that does not say what it is.
  const headers = { 'User-Agent': 'jackofsome-deploy' };
  const response = await fetch(new URL(file, site), { headers, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`${response.url} answers with ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}
