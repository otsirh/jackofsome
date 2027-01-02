// Not part of the project: prints what each browser makes of photos for HDR. Lies here for one trial only.
import { heic, test, type TestFile } from '@jackofsome/e2e';
import sharp from 'sharp';
import { toHdr } from '../../../packages/e2e/src/samples/hdr.ts';

const COLORS = ['#e61e1e', '#1ec828', '#1e32dc', '#f0961e', '#808080', '#c87864', '#5aa03c', '#fafafa'];
const [WIDTH, HEIGHT] = [256, 128];
const paint = (x: number, y: number, width: number, height: number) => COLORS[Math.floor((y * 2) / height) * 4 + Math.floor((x * 4) / width)]!;
/** The orange twice as bright as its color, and the white four times. */
const times = (x: number, y: number) => [1, 1, 1, 2, 1, 1, 1, 4][Math.floor(y / 64) * 4 + Math.floor(x / 64)]!;
const say = (...words: unknown[]) => console.log('LOOK', ...words);

type Bytes = ArrayLike<number> | string;
const u16 = (number: number) => [number >> 8, number & 255];
const u32 = (number: number) => [...u16(number >>> 16), ...u16(number & 0xffff)];
const join = (parts: Bytes[]) => Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(Uint8Array.from(part)))));
const box = (type: string, ...parts: Bytes[]) => {
  const content = join(parts);
  return join([u32(content.length + 8), type, content]);
};

/** The picture is packed by sharp, which does not say what colors it has. So it gets a file around it that does. */
async function avif(name: string, [primaries, curve]: [number, number]): Promise<TestFile> {
  const pixels = Uint8Array.from({ length: WIDTH * HEIGHT * 4 }, (_, at) => {
    const pixel = Math.floor(at / 4);
    const color = paint(pixel % WIDTH, Math.floor(pixel / WIDTH), WIDTH, HEIGHT);
    return at % 4 === 3 ? 255 : parseInt(color.slice(1 + (at % 4) * 2, 3 + (at % 4) * 2), 16);
  });
  const signal = curve === 13 ? null : toHdr(pixels, curve === 16 ? 'pq' : 'hlg', primaries === 12, () => 1);
  const rgb = Uint8Array.from({ length: WIDTH * HEIGHT * 3 }, (_, at) => {
    const place = Math.floor(at / 3) * 4 + (at % 3);
    return signal ? signal[place]! >> 2 : pixels[place]!;
  });
  const packed = await sharp(rgb, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } }).avif({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer();
  const settings = packed.indexOf('av1C') - 4;
  const picture = packed.subarray(packed.indexOf('mdat') + 4);
  const none = [0, 0, 0, 0];
  const before = (from: number) => join([box('ftyp', 'avif', none, 'avifmif1miaf'), box(
    'meta', none, box('hdlr', none, none, 'pict', none, none, none, [0]), box('pitm', none, u16(1)),
    box('iloc', none, [0x44, 0], u16(1), u16(1), u16(0), u16(1), u32(from), u32(picture.length)),
    box('iinf', none, u16(1), box('infe', [2, 0, 0, 0], u16(1), u16(0), 'av01', [0])),
    box('iprp', box(
      'ipco', packed.subarray(settings, settings + packed.readUInt32BE(settings)), box('ispe', none, u32(WIDTH), u32(HEIGHT)), box('pixi', none, [3, 8, 8, 8]),
      box('colr', 'nclx', u16(primaries), u16(curve), u16(6), [0x80]),
    ), box('ipma', none, u32(1), u16(1), [4, 0x81, 2, 3, 0x84])),
  )]);
  return { name, bytes: new Uint8Array(join([before(before(0).length + 8), box('mdat', picture)])) };
}

test('a look at photos for HDR', async ({ page, site, looks, browserName }, { project }) => {
  test.setTimeout(240_000);
  const files = [
    heic('pq.heic', WIDTH, HEIGHT, paint, { hdr: 'pq' }), heic('hlg.heic', WIDTH, HEIGHT, paint, { hdr: 'hlg' }),
    heic('pq-bright.heic', WIDTH, HEIGHT, paint, { hdr: 'pq', times }), heic('hlg-bright.heic', WIDTH, HEIGHT, paint, { hdr: 'hlg', times }),
    heic('pq-p3.heic', WIDTH, HEIGHT, paint, { hdr: 'pq', displayP3: true }), heic('far.heic', WIDTH, HEIGHT, paint, { says: [[9, 13, 6]] }),
    await avif('plain.avif', [1, 13]), await avif('pq.avif', [9, 16]), await avif('hlg.avif', [9, 18]), await avif('pq-p3.avif', [12, 16]),
  ];
  await site.open('/resize');
  for (const file of files) {
    const about = `${project.name} ${file.name.padEnd(16)}`;
    for (const way of ['img', 'file'] as const) {
      const seen = await page.evaluate(async ({ bytes, type, way, width, height }) => {
        const blob = new Blob([new Uint8Array(bytes)], { type });
        try {
          const image = new Image();
          if (way === 'img') {
            image.src = URL.createObjectURL(blob);
            await image.decode();
          }
          const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')!;
          context.drawImage(way === 'img' ? image : await createImageBitmap(blob), 0, 0);
          return Array.from({ length: 8 }, (_, n) => [...context.getImageData((n % 4) * 64 + 32, n < 4 ? 32 : 96, 1, 1).data.subarray(0, 3)].join()).join('  ');
        } catch (error) {
          return `does not open: ${error}`;
        }
      }, { bytes: [...file.bytes], type: file.name.endsWith('avif') ? 'image/avif' : 'image/heic', way, width: WIDTH, height: HEIGHT });
      say(about, way.padEnd(5), seen);
    }
    await site.drop(file);
    await page.getByRole('button', { name: 'PNG', exact: true }).click();
    const saved = await looks.picture(await site.download(page.getByRole('button', { name: 'Download', exact: true })));
    say(about, 'saved', COLORS.map((_, n) => Buffer.from(saved.at((n % 4) * 64 + 32, n < 4 ? 32 : 96).slice(1, 7), 'hex').join()).join('  '));
    await page.getByRole('button', { name: `Remove: ${file.name}` }).click();
  }
  say(project.name, browserName, 'is through');
});
