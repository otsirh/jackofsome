// Archives that need the longer fields (ZIP64), made by the site's own writer: more than 4 GB, and more than 65,535 files. SHA-256 of what went in is beside them.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, openAsBlob, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
const ROOT = process.env.ROOT; const OUT = process.env.OUT; const { zip } = await import(`${ROOT.startsWith('/') ? '' : 'file:///'}${ROOT.replaceAll('\\', '/')}/packages/kit/src/zip.ts`);
const GB = 2 ** 30; const names = ['Снимка от морето.bin', 'Ξενοδοχείο.bin', 'plain name.bin', 'малък.txt']; const sizes = [1.5 * GB, 2.25 * GB, 0.75 * GB + 12345, 11];
const sums = {}; const files = [];
for (const [index, name] of names.entries()) {
  const file = await open(`${OUT}/in-${index}`, 'w'); const hash = createHash('sha256'); let left = sizes[index]; let n = 0;
  while (left > 0) { const part = Buffer.alloc(Math.min(left, 2 ** 24), index + 1); for (let at = 0; at + 8 < part.length; at += 65536) part.writeUInt32LE((n += 1), at); hash.update(part); await file.write(part); left -= part.length; }
  await file.close(); sums[name] = hash.digest('hex'); files.push({ name, blob: await openAsBlob(`${OUT}/in-${index}`) });
}
const write = async (name, blob) => { await pipeline(Readable.fromWeb(blob.stream()), createWriteStream(`${OUT}/${name}`)); console.log(name, blob.size); };
const when = new Date(2026, 11, 26, 9, 30); let from = Date.now();
await write('large.zip', await zip(files, when)); console.log('made in', Date.now() - from, 'ms');
await write('many.zip', await zip(Array.from({ length: 70000 }, (_, i) => ({ name: `Снимка ${i + 1}.txt`, blob: new Blob([`no ${i + 1}`]) })), when));
await write('usual.zip', await zip([{ name: 'Договор.pdf', blob: new Blob(['a contract']) }, { name: 'снимка 2.jpg', blob: new Blob(['a picture']) }], when));
writeFileSync(`${OUT}/sums.json`, JSON.stringify(sums));
