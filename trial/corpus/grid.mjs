// A photo for HDR as large as one likes, from tiles that are all the same piece of the file: node grid.mjs <width> <height> <to>
import { writeFileSync } from 'node:fs';
const { heic } = await import(`${process.cwd()}/packages/e2e/src/samples/pictures.ts`);
const [width, height] = process.argv.slice(2, 4).map(Number); const SIDE = 512;
const u16 = (n) => [n >> 8, n & 255], u32 = (n) => [...u16(n >>> 16), ...u16(n & 0xffff)], none = [0, 0, 0, 0];
const join = (parts) => Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
const box = (type, ...parts) => { const content = join(parts); return join([u32(content.length + 8), type, content]); };
const one = Buffer.from(heic('tile.heic', SIDE, SIDE, (x, y) => `#${[x / 2, y / 2, (x + y) / 4].map((v) => Math.floor(v).toString(16).padStart(2, '0')).join('')}`, { hdr: 'hlg' }).bytes);
const settings = one.indexOf('hvcC') - 4, tile = one.subarray(one.indexOf('mdat') + 4);
const [across, down] = [Math.ceil(width / SIDE), Math.ceil(height / SIDE)]; const ids = Array.from({ length: across * down }, (_, n) => n + 2);
const grid = [0, 0, down - 1, across - 1, ...u16(width), ...u16(height)];
const about = (from) => join([box('ftyp', 'heix', none, 'mif1heix'), box('meta', none, box('hdlr', none, none, 'pict', none, none, none, [0]), box('pitm', none, u16(1)),
  box('iloc', none, [0x44, 0], u16(ids.length + 1), u16(1), u16(0), u16(1), u32(from), u32(grid.length), ...ids.map((id) => [...u16(id), 0, 0, 0, 1, ...u32(from + grid.length), ...u32(tile.length)])),
  box('iinf', none, u16(ids.length + 1), box('infe', [2, 0, 0, 0], u16(1), u16(0), 'grid', [0]), ...ids.map((id) => box('infe', [2, 0, 0, 1], u16(id), u16(0), 'hvc1', [0]))),
  box('iref', none, box('dimg', u16(1), u16(ids.length), ...ids.map(u16))),
  box('iprp', box('ipco', one.subarray(settings, settings + one.readUInt32BE(settings)), box('ispe', none, u32(SIDE), u32(SIDE)), box('ispe', none, u32(width), u32(height)), box('colr', 'nclx', u16(9), u16(18), u16(9), [0x80])),
    box('ipma', none, u32(ids.length + 1), u16(1), [2, 3, 4], ...ids.map((id) => [...u16(id), 3, 0x81, 2, 4]))))]);
const bytes = join([about(about(0).length + 8), box('mdat', grid, tile)]); writeFileSync(process.argv[4], bytes); console.log(`GRID ${width}x${height}: ${across * down} tiles, ${bytes.length} bytes`);
