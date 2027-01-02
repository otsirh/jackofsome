import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

const COMMAND = resolve(import.meta.dirname, '../src/newest.ts');
const REPOSITORY = 'somebody/jackofsome';

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'jackofsome-newest-'));
  mkdirSync(join(folder, REPOSITORY), { recursive: true });
  git('init', '--quiet', '--initial-branch=main');
});
afterEach(() => rmSync(folder, { recursive: true }));

const git = (...command: string[]) => execFileSync('git', command, { cwd: join(folder, REPOSITORY), encoding: 'utf8' }).trim();
/** One more commit in main. */
function commit(): string {
  const person = ['-c', 'user.name=Somebody', '-c', 'user.email=somebody@example.com', '-c', 'commit.gpgSign=false'];
  git(...person, 'commit', '--quiet', '--allow-empty', '--message=Another one');
  return git('rev-parse', 'HEAD');
}
/** Runs the command as the run of this commit does, for the first time or again. */
function run(sha: string, attempt: number, repository = REPOSITORY) {
  const env = { ...process.env, GITHUB_SERVER_URL: pathToFileURL(folder).href, GITHUB_REPOSITORY: repository, GITHUB_SHA: sha, GITHUB_RUN_ATTEMPT: String(attempt) };
  const { status, stdout, stderr } = spawnSync(process.execPath, [COMMAND], { env, encoding: 'utf8' });
  return { isLetThrough: status === 0, says: stdout + stderr };
}

test('the newest commit goes live, also if its run was started again', () => {
  commit();
  const newest = commit();
  for (const attempt of [1, 2, 10]) expect(run(newest, attempt)).toMatchObject({ isLetThrough: true });
});

test('the run of an older commit that is started again does not take its site back live', () => {
  const older = commit();
  const newest = commit();
  const { isLetThrough, says } = run(older, 2);
  expect(isLetThrough).toBe(false);
  expect(says).toContain(`::error::Nothing was uploaded: main has gone on since, to ${newest}.`);
});

test('a commit whose turn has come goes live, also if the next one waits already', () => {
  const older = commit();
  commit();
  expect(run(older, 1)).toMatchObject({ isLetThrough: true });
});

test('nothing goes live if nobody can say which commit is the newest', () => {
  const only = commit();
  expect(run(only, 2, 'somebody/else')).toMatchObject({ isLetThrough: false });
});
