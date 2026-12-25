import { deflateSync } from 'node:zlib';
import { displayP3, expect, jpeg, rawPages, rawPdf, stream, test, type Stream } from '@jackofsome/e2e';
import { encodeJpeg } from '../src/engine/encode.ts';

const [WIDTH, HEIGHT] = [480, 320];
/** Bars of a flat colour above a strip of noise. The noise is what takes the room, and the bars show whether the colours stay. */
const BARS = [[200, 48, 40], [46, 158, 72], [40, 72, 184], [232, 192, 32], [128, 128, 128], [240, 240, 232]];
const BAR = WIDTH / BARS.length;
const FLAT = 240;

let seed = 5;
const random = (below: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32) * below;

/** The bars and the noise, with as many samples a pixel as `sample` makes of a colour. */
function painted(sample: (color: number[], bar: number) => number[]): Uint8Array {
  const samples: number[] = [];
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const bar = y < FLAT ? Math.floor(x / BAR) : -1;
      samples.push(...sample(BARS[bar] ?? [random(255), random(255), random(255)], bar));
    }
  }
  return Uint8Array.from(samples, Math.round);
}

const same = (color: number[]) => color;
const grey = ([red, green, blue]: number[]) => 0.299 * red! + 0.587 * green! + 0.114 * blue!;
/** What can be printed in black is, and the rest in the other three. */
const inks = (color: number[]) => {
  const black = 255 - Math.max(...color);
  return [...color.map((value) => 255 - value - black), black];
};
const upsideDown = (samples: Uint8Array) => samples.map((value) => 255 - value);
/** Two samples of half a byte to a byte. */
const halves = (samples: Uint8Array) => Uint8Array.from({ length: samples.length / 2 }, (_, at) => (samples[at * 2]! << 4) | samples[at * 2 + 1]!);
/** Two bytes to a sample. */
const deep = (samples: Uint8Array) => Uint8Array.from({ length: samples.length * 2 }, (_, at) => (at % 2 ? random(256) : samples[at / 2]!));

/** A picture as it stands in a file. */
const image = (space: string, body: Uint8Array, more: string, [width, height] = [WIDTH, HEIGHT]): Stream =>
  stream(body, `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${space} ${more}`);
const packed = (space: string, samples: Uint8Array, more = '/BitsPerComponent 8', size?: [number, number]) => image(space, deflateSync(samples), `/Filter /FlateDecode ${more}`, size);
const photo = (space: string, bytes: Uint8Array, more: string) => image(space, bytes, `/Filter /DCTDecode /BitsPerComponent 8 ${more}`);

/** A page with pictures on it: 3 is what it may show by name, 5 what it does show, and from 6 on come the pictures and what they need. */
const pageOf = (names: Record<string, number>, content: string, objects: Record<number, Stream>) => rawPdf('pictures.pdf', {
  ...rawPages(['']),
  3: `<< /XObject << ${Object.entries(names).map(([name, number]) => `/${name} ${number} 0 R`).join(' ')} >> >>`,
  5: stream(content),
  ...objects,
});

/** A picture that holds places in a palette. It starts with the colours of the bars. */
function withPalette(size: 16 | 256): Stream {
  const colors = [...BARS, ...Array.from({ length: size - BARS.length }, () => [random(255), random(255), random(255)])];
  const places = painted((_, bar) => [bar < 0 ? Math.floor(random(size)) : bar]);
  const space = `[/Indexed /DeviceRGB ${size - 1} <${Buffer.from(colors.flat()).toString('hex')}>]`;
  return size === 16 ? packed(space, halves(places), '/BitsPerComponent 4') : packed(space, places);
}

test('pictures of every kind that it knows get smaller, and their colours stay', async ({ page, site, looks }) => {
  /** Every other bar lets half of what is behind it through. */
  const share = (bar: number) => (bar % 2 ? 128 : 255);
  const kinds: Record<string, Stream> = {
    Palette: withPalette(256),
    SmallPalette: withPalette(16),
    HalfBytes: packed('/DeviceGray', halves(painted((color) => [grey(color) / 17])), '/BitsPerComponent 4'),
    TwoBytes: packed('/DeviceRGB', deep(painted(same)), '/BitsPerComponent 16'),
    GreyInTwoBytes: packed('/DeviceGray', deep(painted((color) => [grey(color)])), '/BitsPerComponent 16'),
    UpsideDown: packed('/DeviceRGB', upsideDown(painted(same)), '/BitsPerComponent 8 /Decode [1 0 1 0 1 0]'),
    PhotoUpsideDown: photo('/DeviceRGB', jpeg('photo.jpg', WIDTH, HEIGHT, (x, y) => {
      const color = y < FLAT ? BARS[Math.floor(x / BAR)]!.map((value) => 255 - value) : [random(255), random(255), random(255)];
      return `#${Buffer.from(color).toString('hex')}`;
    }).bytes, '/Decode [1 0 1 0 1 0]'),
    Calibrated: packed('[/CalRGB << /WhitePoint [0.9505 1 1.089] /Gamma [1.8 1.8 1.8] /Matrix [0.4497 0.2446 0.0252 0.3163 0.672 0.1412 0.1845 0.0833 0.9227] >>]', painted(same)),
    Profiled: packed('[/ICCBased 6 0 R]', painted(same)),
    Masked: packed('/DeviceRGB', painted(same), '/BitsPerComponent 8 /SMask 7 0 R'),
    // What shows by half has been mixed with black by half already.
    Mixed: packed('/DeviceRGB', painted((color, bar) => color.map((value) => (value * share(bar)) / 255)), '/BitsPerComponent 8 /SMask 8 0 R'),
    Inks: packed('/DeviceCMYK', painted(inks)),
    PhotoInInks: photo('/DeviceCMYK', encodeJpeg(upsideDown(painted(inks)), WIDTH, HEIGHT, 4, 0.9), '/Decode [1 0 1 0 1 0 1 0]'),
  };
  const names = Object.keys(kinds);
  const placeOf = (index: number) => ({ x: 20 + (index % 4) * 140, y: 20 + Math.floor(index / 4) * 100 });
  const original = pageOf(
    Object.fromEntries(names.map((name, index) => [name, 10 + index])),
    ['0.6 0.9 0.7 rg 0 0 595 842 re f', ...names.map((name, index) => `q 120 0 0 80 ${placeOf(index).x} ${842 - placeOf(index).y - 80} cm /${name} Do Q`)].join('\n'),
    {
      6: stream(displayP3(), '/N 3'),
      7: packed('/DeviceGray', painted((_, bar) => [share(bar)])),
      8: packed('/DeviceGray', painted((_, bar) => [share(bar)]), '/BitsPerComponent 8 /Matte [0 0 0]'),
      ...Object.fromEntries(names.map((name, index) => [10 + index, kinds[name]!])),
    },
  );

  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"160","unit":"kb"}' } });
  await site.drop(original);
  await expect(page.getByText(`${names.length} pictures were saved again, smaller.`)).toBeVisible();
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.bytes.length).toBeLessThanOrEqual(160_000);

  const [before, after] = [await looks.pdf(original), await looks.pdf(saved)];
  for (const [index, name] of names.entries()) {
    for (const bar of BARS.keys()) {
      // Well inside of the bar: by its edges a smaller picture is a little blurred.
      const inside = { x: placeOf(index).x + bar * 20 + 6, y: placeOf(index).y + 6, width: 8, height: 40 };
      expect(after.part(inside), `${name}, bar ${bar}`).toLookLike(before.part(inside), { within: 6 });
    }
  }
});

test('a picture that is cut out of its background gets no dark rim', async ({ page, site, looks }) => {
  // A red disc with noise in the middle, and around it black that nobody sees, as programs leave it.
  const [side, radius] = [600, 250];
  const colors = new Uint8Array(side * side * 3);
  const solid = new Uint8Array(side * side);
  for (let at = 0; at < solid.length; at++) {
    const far = Math.hypot((at % side) - side / 2, Math.floor(at / side) - side / 2);
    if (far > radius) continue;
    solid[at] = 255;
    colors.set(far < radius / 2 ? [random(255), random(255), random(255)] : BARS[0]!, at * 3);
  }
  const original = pageOf({ Disc: 6 }, 'q 200 0 0 200 100 500 cm /Disc Do Q', {
    6: packed('/DeviceRGB', colors, '/BitsPerComponent 8 /SMask 7 0 R', [side, side]),
    7: packed('/DeviceGray', solid, '/BitsPerComponent 8', [side, side]),
  });
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"20","unit":"kb"}' } });
  await site.drop(original);
  await expect(page.getByText('1 picture was saved again, smaller.')).toBeVisible();
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));

  // The top of the disc, six times as large as on the page. A rim would be a few pixels wide there.
  const top = { x: 1150, y: 922, width: 100, height: 60 };
  const [before, after] = [await looks.pdf(original, { scale: 6 }), await looks.pdf(saved, { scale: 6 })];
  expect(after.part(top)).toLookLike(before.part(top), { within: 24, except: 0.03 });
});
