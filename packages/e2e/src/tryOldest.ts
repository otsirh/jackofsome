/**
 * Tries the site in one of the oldest browsers that it is made for, for the job `oldest` on GitHub:
 *
 *   node packages/e2e/src/tryOldest.ts chrome_1      or another part of its tests, or firefox, or safari
 *
 * One day nobody will have an image from 2023 any more. That is no reason to keep a mended site from going live, so it only says
 * so then, in a warning on the page of the run, and passes. Whatever else goes wrong stops the run.
 */
import { fetchImage, startDocker, testsIn } from './container.ts';
import { IMAGES, OLDEST, type Oldest } from './oldBrowser.ts';

const [browser, part] = process.argv[2]!.split('_') as [Oldest, string?];

if (await fetchImage(IMAGES[browser])) {
  process.exitCode = startDocker(testsIn(browser, part));
} else {
  console.log(`::warning title=Not tried in ${browser} ${OLDEST[browser]}::Nobody has ${IMAGES[browser]} any more. README says what to do ("Which browsers").`);
}
