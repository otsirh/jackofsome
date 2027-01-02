/**
 * The oldest browsers that the site is made for need a system of their time. Microsoft keeps an image for every version of
 * Playwright, with its browsers in such a system, and the tests run in a container made of one (`tryOldest.ts`).
 *
 * Nothing else in this project starts a container. It could bring in any code and see whatever it is shown, so the tests in
 * packages/deploy watch over what docker is told here, as they do over the workflows.
 */
import { spawnSync } from 'node:child_process';
import { userInfo } from 'node:os';
import { resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { IMAGES, OLDEST, type Oldest } from './oldBrowser.ts';

const ROOT = resolve(import.meta.dirname, '../../..');

/** Chrome goes through all tests, and so many computers share them. The other two have few. */
export const CHROME_PARTS = 3;

/** What docker is told, to run the tests in one of these browsers. */
export function testsIn(browser: Oldest, part?: string): string[] {
  const { uid, gid } = userInfo();
  return [
    'run', '--rm', '--init', '--ipc=host',
    // The tests serve the site themselves, and nothing may be asked for outside. Chrome and Safari tell a page then that there is
    // no connection (`navigator.onLine`), but this site never asks.
    '--network=none',
    // What the tests leave behind belongs to whoever has started them. In there that one has no home folder, and would be given
    // `/`, where it may not write.
    `--user=${uid}:${gid}`, '--env=HOME=/tmp',
    `--volume=${ROOT}:${ROOT}`, `--workdir=${ROOT}`,
    // The one in the image is too old for them.
    `--volume=${process.execPath}:/usr/local/bin/node:ro`,
    // The letters that Linux has in the other browser tests. In the image Arabic has only those of a typewriter.
    `--volume=${ROOT}/packages/e2e/oldest/node_modules/dejavu-fonts-ttf/ttf:/usr/share/fonts/truetype/dejavu:ro`,
    // Without a language, Chrome neither takes nor saves a file that has other letters in its name than English has.
    '--env=LANG=C.UTF-8', '--env=CI', '--env=E2E_SITE', `--env=E2E_OLDEST=${browser}`,
    IMAGES[browser],
    // With a window on a screen that is not there. Without a window it writes no JPEG. The mouse of such a screen rests in its middle.
    // The screen is so large that this is outside the window, or the page would hear of that mouse, too, now and then.
    ...(browser === 'safari' ? ['xvfb-run', '-a', '-s', '-screen 0 4000x4000x24'] : []),
    'node_modules/.bin/playwright', 'test', `--project=${browser}${Math.floor(OLDEST[browser])}`,
    ...(part ? [`--shard=${part}/${CHROME_PARTS}`] : []),
  ];
}

/** What docker says goes where our own words go. Returns how it ended, and with `run` that is how the command in the container did. */
export function startDocker(args: string[]): number {
  const { status, error } = spawnSync('docker', args, { stdio: 'inherit' });
  if (error) throw error;
  return status ?? 1;
}

/** False if the registry does not have this image any more. It tries three times, because a network has its bad moments. */
export async function fetchImage(image: string): Promise<boolean> {
  for (const pause of [0, 5000, 20_000]) {
    await setTimeout(pause);
    if (startDocker(['pull', '--quiet', image]) === 0) return true;
  }
  // Docker has said why, but in words that can change. The registry has a number for it.
  const [, registry, name, digest] = /^([^/]+)\/([^:]+):[^@]+@(.+)$/.exec(image)!;
  const { status } = await fetch(`https://${registry}/v2/${name}/manifests/${digest}`, { method: 'HEAD' });
  if (status === 404) return false;
  throw new Error(`Docker could not fetch ${image}, and the registry does not say that it is gone: it answers with ${status}`);
}
