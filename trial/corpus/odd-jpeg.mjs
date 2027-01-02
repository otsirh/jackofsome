// What is wrong with a JPEG that we call cut off: how it is built, how it ends, and how much of it a decoder fills.
import { readFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process'; import { createRequire } from 'node:module'; import { createServer } from 'vite';
const { FOLDER, WANTED } = process.env; const sharp = createRequire(`${process.cwd()}/package.json`)('sharp');
const site = await createServer({ root: process.cwd(), configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
const { wholeJpeg, segments, contentEnd } = await site.ssrLoadModule('/packages/image/src/jpeg.ts');
const files = execFileSync('find', [FOLDER, '-type', 'f'], { encoding: 'utf8', maxBuffer: 1e9 }).trim().split('\n').filter((file) => new RegExp(WANTED).test(file));
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' ');
for (const file of files) {
  const bytes = new Uint8Array(readFileSync(file)); console.log(`ODD === ${file.replace(FOLDER, '')} ${bytes.length}, content ends at ${contentEnd(bytes)}`);
  let at = 2; for (const { marker, from, to } of segments(bytes)) { console.log(`ODD   ${marker.toString(16)} ${from}–${to}`); at = to; }
  const ends = []; for (let i = at; i < bytes.length - 1; i++) if (bytes[i] === 0xff && bytes[i + 1] !== 0 && !(bytes[i + 1] >= 0xd0 && bytes[i + 1] <= 0xd7)) ends.push(`${bytes[i + 1].toString(16)}@${i}`);
  console.log(`ODD   markers behind the start of the data: ${ends.slice(0, 20).join(' ')} (${ends.length})`); console.log(`ODD   last bytes: ${hex(bytes.subarray(-64))}`);
  // Which pixels the last bytes are about: what changes if they are not there, and if zeros or ones follow them.
  const pixels = async (b) => (await sharp(b, { failOn: 'none' }).raw().toBuffer({ resolveWithObject: true }));
  const { data: all, info: { width: W, height: H, channels: C } } = await pixels(bytes);
  for (const [what, other] of [...[1, 2, 4, 8, 16, 64, 256, 1024].map((n) => [`without the last ${n}`, bytes.subarray(0, -n)]), ['with zeros and an end', Buffer.concat([bytes, Buffer.alloc(64), Buffer.from([255, 217])])], ['with an end', Buffer.concat([bytes, Buffer.from([255, 217])])], ['with ones and an end', Buffer.concat([bytes, Buffer.from([0x7f, 0x7f, 0x7f, 0x7f, 255, 217])])]]) {
    const { data } = await pixels(other); let [l, t, r, b, n] = [W, H, -1, -1, 0]; for (let i = 0; i < data.length; i += C) if (data[i] !== all[i] || data[i + 1] !== all[i + 1] || data[i + 2] !== all[i + 2]) { const x = (i / C) % W, y = Math.floor(i / C / W); l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); n++; }
    console.log(`ODD   ${what}: ${n} pixels differ, ${l},${t} – ${r},${b}`);
  }
  // How even each 16 by 16 block of the last row is, from the right.
  const even = []; for (let x = W - 16; x >= W - 320; x -= 16) { let most = 0; for (let c = 0; c < C; c++) { let lo = 255, hi = 0; for (let y = H - 8; y < H; y++) for (let dx = 0; dx < 16; dx++) { const v = all[(y * W + x + dx) * C + c]; lo = Math.min(lo, v); hi = Math.max(hi, v); } most = Math.max(most, hi - lo); } even.push(most); } console.log(`ODD   how much the last blocks vary, from the right: ${even.join(' ')}; 2160 / 16 = ${H / 16} rows`);
  const whole = wholeJpeg(bytes); console.log(`ODD   wholeJpeg: ${whole === null ? 'cut off' : whole === bytes ? 'whole' : `mended, ${whole.length}`}`);
  for (const failOn of ['none', 'truncated', 'error', 'warning']) {
    try { const { data, info } = await sharp(bytes, { failOn, limitInputPixels: false }).raw().toBuffer({ resolveWithObject: true }); const { width, height, channels } = info; const row = (y) => data.subarray(y * width * channels, (y + 1) * width * channels);
      let same = 0; for (let y = height - 1; y > 0 && Buffer.from(row(y)).equals(Buffer.from(row(y - 1))); y--) same++; let gray = 0; for (let y = height - 1; y >= 0 && row(y).every((v) => Math.abs(v - 128) < 3); y--) gray++;
      console.log(`ODD   sharp, ${failOn}: ${width}x${height}, ${same} last rows alike, ${gray} gray, last row ${[...row(height - 1).subarray(0, 9)].join()} … ${[...row(height - 1).subarray(-9)].join()}`); } catch (error) { console.log(`ODD   sharp, ${failOn}: ${error.message.replaceAll('\n', ' ')}`); }
  }
}
await site.close(); process.exit(0);
