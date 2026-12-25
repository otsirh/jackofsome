import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createTestHarness } from 'wrangler';

const ROOT = resolve(import.meta.dirname, '../../..');

/**
 * Serves a build as people get it: by the very code that answers for static files at Cloudflare, so with the headers
 * from `_headers`, and with 404 for what is not there. It runs on this computer, needs no network and asks for none.
 */
export function likeCloudflare(build: string) {
  // Otherwise it asks Cloudflare where this computer is, and keeps a record of every start in the home folder.
  process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  process.env.WRANGLER_WRITE_LOGS = 'false';
  const { assets, ...config } = readConfig();
  return createTestHarness({ workers: [{ config: { ...config, assets: { ...assets, directory: build } } }] });
}

/** What wrangler.jsonc says. Its comments have lines of their own. */
export function readConfig() {
  return JSON.parse(readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8').replaceAll(/^\s*\/\/.*$/gm, ''));
}
