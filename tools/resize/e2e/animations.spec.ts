import { crc32, deflateSync } from 'node:zlib';
import { expect, test, type TestFile } from '@jackofsome/e2e';

test('only a picture that moves is said to come out still', async ({ page, site }) => {
  await site.open('/resize');
  await site.drop([...films('moving', 2), ...films('still', 1)]);
  // What is in a file is known once it has been worked on. The button waits for all of them.
  await expect(page.getByRole('button', { name: 'Download all' })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);

  const told = page.getByRole('listitem').filter({ hasText: 'An animation becomes a still image.' });
  await expect(told).toHaveText([/moving\.gif/, /moving\.png/, /moving\.webp/, /moving\.avif/]);
});

test('a film in AVIF opens, whatever else it says it is', async ({ page, site, looks }) => {
  // Firefox opens only one that lists `avif`, and shows the others all the same.
  await site.open('/resize');
  await site.drop({ name: 'film.avif', type: 'image/avif', bytes: avif(2, ['avis', 'msf1', 'miaf']) });
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  const saved = await looks.picture(await site.download(page.getByRole('button', { name: 'Download', exact: true })));
  expect([saved.width, saved.height]).toEqual([16, 16]);
  expect(saved.at(8, 8)).toBeColor('#e61919', 6);
});

// Films that all the browsers play: a red frame, and half a second later a blue one.
// With the red one alone they are a still picture, stored as a film all the same.

const RED = [230, 25, 25];
const BLUE = [25, 50, 230];

function films(name: string, frames: 1 | 2): TestFile[] {
  return Object.entries({ gif, png, webp, avif }).map(([kind, film]) => ({ name: `${name}.${kind}`, type: `image/${kind}`, bytes: film(frames) }));
}

type Part = string | number[] | Uint8Array;
const join = (...parts: Part[]) => Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
const u16 = (value: number) => [value >> 8, value & 255];
const u32 = (value: number) => [...u16(value >>> 16), ...u16(value & 0xffff)];
const zeros = (length: number) => new Uint8Array(length);

/** One pixel, whose colour is in the third byte of its data. */
function gif(frames: number): Uint8Array {
  const data = [[2, 2, 0x44, 1, 0], [2, 2, 0x4c, 1, 0]].slice(0, frames);
  return join('GIF89a', [1, 0, 1, 0, 0x80, 0, 0], RED, BLUE, ...data.map((pixel) => join([0x21, 0xf9, 4, 0, 50, 0, 0, 0], [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0], pixel)), [0x3b]);
}

function png(frames: number): Uint8Array {
  const chunk = (type: string, ...content: Part[]) => {
    const body = join(type, ...content);
    return join(u32(body.length - 4), body, u32(crc32(body)));
  };
  /** One pixel in its place, for half a second. */
  const frame = (order: number) => chunk('fcTL', u32(order), u32(1), u32(1), zeros(8), u16(1), u16(2), [0, 0]);
  const pixel = (color: number[]) => deflateSync(join([0], color));
  return join(
    '\x89PNG\r\n\x1a\n', chunk('IHDR', u32(1), u32(1), [8, 2, 0, 0, 0]), chunk('acTL', u32(frames), u32(0)),
    frame(0), chunk('IDAT', pixel(RED)), ...(frames > 1 ? [frame(1), chunk('fdAT', u32(2), pixel(BLUE))] : []), chunk('IEND'),
  );
}

/** One pixel, as cwebp packs it. */
function webp(frames: number): Uint8Array {
  const chunk = (type: string, ...content: Part[]) => {
    const body = join(...content);
    return join(type, u32(body.length).reverse(), body, zeros(body.length & 1));
  };
  const data = ['2f000000004533da1cfd0f', '2f00000000a84c336adeff00'].slice(0, frames);
  return chunk('RIFF', 'WEBP', chunk('VP8X', [2], zeros(9)), chunk('ANIM', zeros(6)), ...data.map((pixel) => chunk('ANMF', zeros(12), [244, 1, 0, 0], chunk('VP8L', Buffer.from(pixel, 'hex')))));
}

/** 16 by 16 pixels, as macOS packs them. The first frame is there as a picture too, which is how such files are made, and Firefox asks for it. */
function avif(count: number, kinds = ['avis', 'avif', 'msf1', 'mif1', 'miaf']): Uint8Array {
  const frames = ['12000a0d000000019ff9fff0204040d08032111001d800d34d342000a98e987d7e7a23c8', '12000a0d000000019ff9fff0204040d08032111001d800d34d342000a98e66ce7295e734']
    .slice(0, count).map((data) => Buffer.from(data, 'hex'));
  const box = (type: string, ...content: Part[]) => {
    const body = join(...content);
    return join(u32(body.length + 8), type, body);
  };
  const [version, side, length] = [zeros(4), 16, u32(count * 500)];
  const handler = box('hdlr', version, zeros(4), 'pict', zeros(13));
  const config = box('av1C', [0x81, 0, 0x0c, 0]);
  const picture = (start: number) => box(
    'meta', version, handler, box('pitm', version, u16(1)),
    box('iloc', version, [0x44, 0], u16(1), u16(1), u16(0), u16(1), u32(start), u32(frames[0]!.length)),
    box('iinf', version, u16(1), box('infe', [2, 0, 0, 0], u16(1), u16(0), 'av01', [0])),
    box('iprp', box('ipco', box('ispe', version, u32(side), u32(side)), box('pixi', version, [3, 8, 8, 8]), config), box('ipma', version, u32(1), u16(1), [3, 1, 2, 0x83])),
  );
  const film = (start: number) => box(
    'moov', box('mvhd', version, zeros(8), u32(1000), length, u32(0x10000), zeros(76)),
    box('trak', box('tkhd', [0, 0, 0, 1], zeros(8), u32(1), zeros(4), length, zeros(52), u32(side << 16), u32(side << 16)), box(
      'mdia', box('mdhd', version, zeros(8), u32(1000), length, zeros(4)), handler,
      box('minf', box('vmhd', [0, 0, 0, 1], zeros(8)), box('dinf', box('dref', version, u32(1), box('url ', [0, 0, 0, 1]))), box(
        'stbl', box('stsd', version, u32(1), box('av01', zeros(7), [1], zeros(16), u16(side), u16(side), zeros(46), u16(24), u16(0xffff), config)),
        box('stts', version, u32(1), u32(count), u32(500)), box('stsc', version, u32(1), u32(1), u32(count), u32(1)),
        box('stsz', version, u32(0), u32(count), ...frames.map((frame) => u32(frame.length))), box('stco', version, u32(1), u32(start)),
      )),
    )),
  );
  const kind = box('ftyp', 'avis', version, ...kinds);
  const start = kind.length + picture(0).length + film(0).length + 8;
  return join(kind, picture(start), film(start), box('mdat', ...frames));
}
