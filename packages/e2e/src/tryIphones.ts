/**
 * Takes every tool once from a file to what is saved in the Safari of iPhones, for the workflow `iphones` on GitHub, and for a Mac with Xcode:
 *
 *   node packages/e2e/src/tryIphones.ts          in every iOS that the Xcode there has
 *   node packages/e2e/src/tryIphones.ts 26.5     in those with this in their name, such as "iPhone 17 with iOS 26.5"
 *   node packages/e2e/src/tryIphones.ts 26.5 -g "through resize"      What follows picks some of the tests, as with `npm run e2e --`.
 *
 * An iOS that does not come up on that computer says nothing about the site, so it only gets a warning. Whatever goes wrong in the
 * others, and if none comes up, ends in a failure.
 */
import { spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { findIos, iphoneFor, Simulator } from './simulators.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const [version = '', ...picked] = process.argv.slice(2);

// One build for all of them. It ends with this process.
const server = spawn(process.execPath, ['packages/e2e/src/serve.ts'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'inherit'] });
let E2E_ORIGIN: string | undefined;
for await (const line of createInterface(server.stdout)) {
  E2E_ORIGIN = /Serving the site at (\S+)/.exec(line)?.[1];
  if (E2E_ORIGIN) break;
}

const outcomes: string[] = [];
for (const ios of await findIos()) {
  const name = `${iphoneFor(ios).name} with ${ios.name}`;
  if (!name.includes(version)) continue;
  const start = Date.now();
  const minutes = () => `${((Date.now() - start) / 60_000).toFixed(1)} minutes`;
  let iphone: Simulator;
  try {
    iphone = await Simulator.start(ios);
  } catch (error) {
    console.log(`::warning title=Not tried on ${name}::It did not come up. ${String(error).replaceAll(/\s+/g, ' ')}`);
    continue;
  }
  console.log(`\n${name} is up after ${minutes()}`);
  // Where so many go wrong, the others say nothing new, and each of them can take its full five minutes.
  const tests = ['node_modules/.bin/playwright', 'test', '--project=iphone', '--workers=1', '--max-failures=4', ...picked];
  const { status } = spawnSync(process.execPath, tests, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, E2E_ORIGIN, E2E_IPHONE: iphone.id } });
  await iphone.end();
  outcomes.push(`${name}: ${status === 0 ? 'every tool works' : 'something does not work'}, after ${minutes()}`);
  if (status !== 0) process.exitCode = 1;
}
console.log(`\n${outcomes.join('\n') || 'Not one came up'}`);
if (outcomes.length === 0) process.exitCode = 1;
server.stdin.end();
