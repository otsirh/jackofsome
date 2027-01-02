/**
 * Fetches one of the oldest browsers that the site is made for, for the job `oldest` on GitHub:
 *
 *   node packages/e2e/src/fetchOldest.ts chrome      or firefox, or safari
 *
 * Each of them comes with the Playwright of its time, which `npm ci --prefix packages/e2e/oldest` installs. From then on
 * OLDEST_CHROME, or whichever it is, says to the next steps where it is.
 *
 * One day nobody will have a browser from 2023 any more. That is no reason to keep a mended site from going live, so it only
 * says so then, in a warning on the page of the run, and the next steps are left out. Whatever else goes wrong stops the run.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { ENGINES, engineOf, folderOf, OLDEST } from './oldBrowser.ts';

const browser = process.argv[2] as keyof typeof OLDEST;
const engine = ENGINES[browser];
const folder = folderOf(browser);

// The address that these versions know is gone.
process.env.PLAYWRIGHT_DOWNLOAD_HOST = 'https://cdn.playwright.dev/dbazure/download/playwright';
const install = (...options: string[]) => [join(folder, 'cli.js'), 'install', ...options, engine];

const { browserVersion } = createRequire(import.meta.url)(join(folder, 'browsers.json')).browsers.find(({ name }: { name: string }) => name === engine);
if (parseFloat(browserVersion) !== OLDEST[browser]) throw new Error(`This is ${browser} ${browserVersion}, and the oldest one is ${OLDEST[browser]}`);

const plan = execFileSync(process.execPath, install('--dry-run'), { encoding: 'utf8' });
const addresses = [...plan.matchAll(/Download url: +(\S+)/g)].map(([, address]) => address!);
if (addresses.length === 0) throw new Error(`It does not say where it comes from: ${plan}`);
const gone = (await Promise.all(addresses.map(whyGone))).find(Boolean);
if (gone) {
  console.log(`::warning title=Not tried in ${browser} ${OLDEST[browser]}::This browser cannot be fetched any more: ${gone}. README says what to do ("Which browsers").`);
} else {
  execFileSync(process.execPath, install('--with-deps'), { stdio: 'inherit' });
  const found = `OLDEST_${browser.toUpperCase()}=${engineOf(browser).executablePath()}`;
  console.log(`${browserVersion}: ${found}`);
  if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `${found}\n`);
}

/** Nothing if there is an archive at this address. It asks three times, because a network has its bad moments. */
async function whyGone(address: string): Promise<string | undefined> {
  let why: string | undefined;
  for (const pause of [0, 5000, 20_000]) {
    await setTimeout(pause);
    try {
      const { ok, status } = await fetch(address, { method: 'HEAD' });
      if (ok) return undefined;
      why = `${address} answers with ${status}`;
    } catch (error) {
      why = `${address} does not answer (${(error as Error).cause ?? error})`;
    }
  }
  return why;
}
