// Writes photos for HDR with the writer of the tests: node write-for-safari.mjs <folder>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const { heic } = await import(`${process.cwd()}/packages/e2e/src/samples/pictures.ts`);
const folder = process.argv[2]; mkdirSync(folder, { recursive: true });
const COLORS = ['#e61e1e', '#1ec828', '#1e32dc', '#f0961e', '#808080', '#c87864', '#5aa03c', '#fafafa'];
const paint = (x, y, w, h) => COLORS[Math.floor((y * 2) / h) * 4 + Math.floor((x * 4) / w)];
/** The orange twice as bright as its color, and the white four times. */
const times = (x, y, w, h) => [1, 1, 1, 2, 1, 1, 1, 4][Math.floor((y * 2) / h) * 4 + Math.floor((x * 4) / w)];
const files = { 'plain-p3': { displayP3: true }, pq: { hdr: 'pq' }, hlg: { hdr: 'hlg' }, 'pq-p3': { hdr: 'pq', displayP3: true }, 'pq-bright': { hdr: 'pq', times }, 'hlg-bright': { hdr: 'hlg', times }, far: { says: [[9, 13, 6]] } };
for (const [name, options] of Object.entries(files)) writeFileSync(join(folder, `${name}.heic`), heic(name, 256, 128, paint, options).bytes);
