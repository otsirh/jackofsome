import { resolve } from 'node:path';
import { build, type Rolldown } from 'vite';

/** What the tools have their pictures written with, for the page itself: one of the files in `src`. No tool asks it for all that it has to get right. */
export async function writer(file: string): Promise<string> {
  const [{ output }] = (await build({
    configFile: false,
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, target: 'es2023', lib: { entry: resolve(import.meta.dirname, '../src', file), name: 'writer', formats: ['iife'] } },
  })) as [Rolldown.RolldownOutput];
  return `${output[0].code}; void (globalThis.writer = writer);`;
}
