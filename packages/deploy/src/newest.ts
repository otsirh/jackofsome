/**
 * Fails if an older site would take the place of a newer one:
 *
 *   node packages/deploy/src/newest.ts
 *
 * The runs on main wait for each other and come in their order. But each of them can be started again by hand, also days
 * later, and uploads what it has built back then.
 */
import { execFileSync } from 'node:child_process';

const { GITHUB_RUN_ATTEMPT, GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_SHA } = process.env;

if (GITHUB_RUN_ATTEMPT === '1') {
  console.log('This run has its turn.');
} else {
  const [newest] = execFileSync('git', ['ls-remote', `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}`, 'refs/heads/main'], { encoding: 'utf8' }).split('\t');
  if (newest !== GITHUB_SHA) {
    // GitHub shows a line that begins like this at the top of the run as well.
    console.error(`::error::Nothing was uploaded: main has gone on since, to ${newest || 'nothing'}. Start the run of that commit again instead.`);
    process.exit(1);
  }
  console.log('This is still the newest commit in main.');
}
