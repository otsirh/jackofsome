import sharp, { type Sharp } from 'sharp';
import { describe, expect, test } from 'vitest';
import { heicColorSpace, heicSignal, isAnimated, isHeic, isLossy } from '../src/sniff.ts';
import {
  bmp, box, dice, film, ftyp, gif, gifFrame, heif, jpeg, join, noise, png, pngFrame, pngFrameHead, pngFrames, pngRemark, u16, u32, VERSION, webp, zeros,
} from './files.ts';

const fixed = (value: number) => u32(Math.round(value * 65536) >>> 0);

/** A file whose image has these properties, laid out as a phone lays it out. */
const heic = (...properties: Uint8Array[]) =>
  join(ftyp('heic', 'mif1', 'heic'), box('meta', VERSION, box('hdlr', VERSION, 'pict'), box('iprp', box('ipco', ...properties), box('ipma', VERSION))), box('mdat', [1, 2, 3]));

/** As much of an ICC profile as is read: a heading, a list of tags, and where red and green fall. */
function profile(red: number[], green: number[]): Uint8Array {
  const xyz = (values: number[]) => join('XYZ ', u32(0), ...values.map(fixed));
  return join(new Uint8Array(128), u32(2), 'rXYZ', u32(156), u32(20), 'gXYZ', u32(176), u32(20), xyz(red), xyz(green));
}

const P3 = profile([0.5151, 0.2412, -0.0011], [0.292, 0.6922, 0.0419]);
const SRGB = profile([0.4361, 0.2225, 0.0139], [0.3851, 0.7169, 0.0971]);
const nclx = (primaries: number, curve = 13) => box('colr', 'nclx', u16(primaries), u16(curve), u16(6), [128]);

/** A file with several pictures and what is said of each of them. The first is the main one, and is put together from `tiles`. */
function album(pictures: Uint8Array[][], { tiles = [] as number[], wide = false } = {}): Uint8Array {
  const number = wide ? u32 : u16;
  const version = [wide ? 1 : 0, 0, 0];
  const size = box('ispe', VERSION, u32(64), u32(64));
  const all = [size, ...pictures.flat()];
  const said = pictures.map((own, index) => join(number(index + 1), [own.length + 1], ...[size, ...own].map((property) => (wide ? u16(0x8001 + all.indexOf(property)) : [1 + all.indexOf(property)]))));
  return join(ftyp('heic', 'mif1', 'heic'), box(
    'meta', VERSION, box('hdlr', VERSION, 'pict'), box('pitm', version, [0], number(1)),
    ...(tiles.length > 0 ? [box('iref', version, [0], box('thmb', number(9), u16(1), number(1)), box('dimg', number(1), u16(tiles.length), ...tiles.map(number)))] : []),
    box('iprp', box('ipco', ...all), box('ipma', version, [wide ? 1 : 0], u32(pictures.length), ...said)),
  ), box('mdat', [1, 2, 3]));
}

test('photos from an iPhone are recognised by their first bytes', () => {
  expect(isHeic(ftyp('heic', 'mif1', 'MiHE', 'MiPr', 'miaf', 'MiHB', 'heic'))).toBe(true);
  expect(isHeic(ftyp('mif1', 'mif1', 'heic'))).toBe(true);
  expect(isHeic(ftyp('heix', 'mif1'))).toBe(true);
  expect(isHeic(ftyp('msf1', 'hevc'))).toBe(true);
  // Says only that it holds pictures, not how they are stored.
  expect(isHeic(ftyp('mif1', 'miaf'))).toBe(true);
});

test('files that browsers open themselves are left to them', () => {
  expect(isHeic(ftyp('avif', 'mif1', 'miaf'))).toBe(false);
  expect(isHeic(ftyp('mif1', 'avif'))).toBe(false);
  expect(isHeic(ftyp('isom', 'mp42'))).toBe(false);
  expect(isHeic(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0]))).toBe(false);
  expect(isHeic(join('\x89PNG\r\n\x1a\n', u32(13), 'IHDR'))).toBe(false);
  expect(isHeic(new Uint8Array())).toBe(false);
  expect(isHeic(join(u32(20), 'ftyp'))).toBe(false);
});

test('brands past the end of the first box are not its brands', () => {
  expect(isHeic(join(ftyp('isom', 'mp42'), 'heic'))).toBe(false);
});

test('Display P3 is recognised from the profile a phone embeds', () => {
  expect(heicColorSpace(heic(box('colr', 'prof', P3)))).toBe('display-p3');
  expect(heicColorSpace(heic(box('colr', 'rICC', P3)))).toBe('display-p3');
  expect(heicColorSpace(heic(box('colr', 'prof', SRGB)))).toBe('srgb');
});

test('Display P3 is recognised from the number video standards give it', () => {
  expect(heicColorSpace(heic(nclx(12)))).toBe('display-p3');
  expect(heicColorSpace(heic(nclx(1)))).toBe('srgb');
});

test('the colours are found among other properties', () => {
  const size = box('ispe', VERSION, u32(4032), u32(3024));
  expect(heicColorSpace(heic(box('hvcC', [1, 2, 3, 4, 5]), size, nclx(1), box('colr', 'prof', P3), box('irot', [1])))).toBe('display-p3');
});

test('what cameras for HDR write is recognised from the numbers', () => {
  expect(heicSignal(heic(nclx(9, 16)))).toEqual({ primaries: 'bt2020', curve: 'pq' });
  expect(heicSignal(heic(nclx(9, 18)))).toEqual({ primaries: 'bt2020', curve: 'hlg' });
  expect(heicSignal(heic(nclx(12, 16)))).toEqual({ primaries: 'display-p3', curve: 'pq' });
  // Far colours without HDR.
  expect(heicSignal(heic(nclx(9, 14)))).toEqual({ primaries: 'bt2020', curve: 'bt709' });
  expect(heicSignal(heic(nclx(9)))).toEqual({ primaries: 'bt2020', curve: 'srgb' });
  // What is in sRGB or Display P3, or does not say by which curve it goes. Where there is a profile, that one counts.
  for (const properties of [[], [nclx(1)], [nclx(12, 1)], [nclx(2, 2)], [nclx(9, 2)], [nclx(9, 16), box('colr', 'prof', P3)], [box('colr', 'rICC', SRGB), nclx(9, 18)], [box('colr', 'nclx', u16(9))]]) {
    expect(heicSignal(heic(...properties))).toBeNull();
  }
});

test('only what is said of the main picture counts, or of its tiles', () => {
  const profile = box('colr', 'prof', P3);
  for (const wide of [false, true]) {
    // As a phone does it: the second picture is the one for bright screens.
    for (const [own, space] of [[[nclx(1)], 'srgb'], [[], 'srgb'], [[profile], 'display-p3']] as const) {
      const photo = album([[...own], [nclx(12, 16)]], { wide });
      expect([heicColorSpace(photo), heicSignal(photo)]).toEqual([space, null]);
    }
    expect(heicSignal(album([[nclx(9, 16)], [nclx(1)]], { wide }))).toEqual({ primaries: 'bt2020', curve: 'pq' });
    expect(heicSignal(album([[], [nclx(1)], [nclx(9, 18)], [nclx(9, 18)]], { tiles: [3, 4], wide }))).toEqual({ primaries: 'bt2020', curve: 'hlg' });
    expect(heicColorSpace(album([[], [nclx(1)], [profile]], { tiles: [3], wide }))).toBe('display-p3');
    // Where nothing is said of it, a profile that stands at another one is better than none.
    expect(heicColorSpace(album([[], [nclx(1)], [profile]], { wide }))).toBe('display-p3');
  }
});

test('a file that says nothing about its colours is taken as sRGB', () => {
  expect(heicColorSpace(heic())).toBe('srgb');
  expect(heicColorSpace(ftyp('heic'))).toBe('srgb');
  expect(heicColorSpace(new Uint8Array())).toBe('srgb');
});

test('a damaged file does not stop the picture from opening', () => {
  const whole = heic(box('colr', 'prof', P3));
  for (let length = 0; length < whole.length; length += 7) expect(() => heicColorSpace(whole.subarray(0, length))).not.toThrow();
  const photo = album([[], [nclx(9, 16)]], { tiles: [2] });
  for (let at = 0; at < photo.length; at++) expect(() => [heicSignal(photo.subarray(0, at)), heicSignal(photo.with(at, photo[at]! ^ 0xff))]).not.toThrow();
  // A profile that points outside itself.
  const broken = join(new Uint8Array(128), u32(2), 'rXYZ', u32(9000), u32(20), 'gXYZ', u32(9000), u32(20));
  expect(heicColorSpace(heic(box('colr', 'prof', broken)))).toBe('srgb');
  expect(heicColorSpace(heic(box('colr', 'prof')))).toBe('srgb');
  // A box that claims to be longer than the file.
  expect(heicColorSpace(join(ftyp('heic'), u32(5000), 'meta', VERSION))).toBe('srgb');
});

test('a view into a larger buffer is read from where it starts', () => {
  const whole = heic(nclx(12));
  const padded = join([9, 9, 9, 9, 9], whole, [9, 9]);
  expect(heicColorSpace(padded.subarray(5, 5 + whole.length))).toBe('display-p3');
  expect(isHeic(padded.subarray(5, 5 + 32))).toBe(true);
  expect(isAnimated(join([9, 9, 9, 9, 9], gif(gifFrame(1), gifFrame(2))).subarray(5))).toBe(true);
});

const gifRemark = join([0x21, 0xfe, 5], 'hello', [0]);
/** Has a program show the frames over and over, and says nothing of how many there are. */
const gifRepeat = join([0x21, 0xff, 11], 'NETSCAPE2.0', [3, 1, 0, 0, 0]);
/** A frame that brings its own four colours, where the others go by those of the whole file. */
const gifFrameInColors = (seed: number) => join(gifFrame(seed).subarray(0, 17), [0x81], noise(12, seed), gifFrame(seed).subarray(18));

/** Files with a picture in them, of these brands, and whatever else stands behind it. */
const avif = (brands: string[], ...rest: Uint8Array[]) => join(heif(brands, 1, [{ id: 1, data: noise(400) }]), ...rest);
const AVIF = ['avif', 'mif1', 'miaf'];
const MOVING_AVIF = ['avis', 'avif', 'msf1', 'mif1', 'miaf'];
const MOVING_HEIC = ['msf1', 'mif1', 'hevc', 'heic'];

const MOVING: [string, Uint8Array][] = [
  ['a GIF', gif(gifFrame(1), gifFrame(2))],
  ['a GIF with a remark between its frames', gif(gifRepeat, gifFrame(1), gifRemark, gifFrame(2))],
  ['a GIF whose frames have colours of their own', gif(gifFrameInColors(1), gifFrameInColors(2))],
  ['a PNG', png({ before: [pngFrames(2), pngFrameHead()], after: [pngFrame()] })],
  ['a PNG with a long remark before it says so', png({ before: [pngRemark('a'.repeat(5000)), pngFrames(2), pngFrameHead()], after: [pngFrame()] })],
  ['a PNG whose picture is not one of the frames', png({ before: [pngFrames(2)], after: [pngFrame(), pngFrame()] })],
  ['a PNG that has fewer frames than it says', png({ before: [pngFrames(9), pngFrameHead()], after: [pngFrame()] })],
  ['a WebP', webp(['VP8X', noise(10)], ['ANIM', noise(6)], ['ANMF', noise(501)], ['ANMF', noise(500)])],
  ['an AVIF', avif(MOVING_AVIF, film(2))],
  // Safari has it move, and other browsers do not.
  ['an AVIF that does not say so in front', avif(AVIF, film(2))],
  ['an AVIF with nothing but the film in it', join(ftyp('avis', 'msf1'), film(2), box('mdat', noise(800)))],
  ['an AVIF with a track of something else behind that of the frames', avif(MOVING_AVIF, film(2, 1))],
  ['a HEIC', avif(MOVING_HEIC, film(3))],
];

test.each(MOVING)('%s moves if there is more than one frame of it to see', (_, bytes) => expect(isAnimated(bytes)).toBe(true));

describe('what has a single picture to show stands still', () => {
  test.each<[string, Uint8Array]>([
    ['a GIF', gif(gifFrame())],
    ['a GIF that asks to be repeated', gif(gifRepeat, gifFrame(), gifRemark)],
    ['a GIF with a frame after its end', join(gif(gifFrame(1)), gifFrame(2))],
    ['a GIF with a frame after rubbish', gif(gifFrame(1), zeros(1), gifFrame(2))],
    ['a PNG', png()],
    ['a PNG that is a film of one frame', png({ before: [pngFrames(1), pngFrameHead()] })],
    ['a PNG with a frame more than the one it announces', png({ before: [pngFrames(1), pngFrameHead()], after: [pngFrame()] })],
    ['a PNG with fewer frames than the two it announces', png({ before: [pngFrames(2), pngFrameHead()] })],
    ['a PNG that announces its frames too late, after the picture', png({ after: [pngFrames(2), pngFrame(), pngFrame()] })],
    ['a WebP', webp(['VP8 ', noise(1000)])],
    ['a WebP that is a film of one frame', webp(['VP8X', noise(10)], ['ANIM', noise(6)], ['ANMF', noise(500)])],
    ['an AVIF', avif(AVIF)],
    ['an AVIF that is a film of one frame', avif(MOVING_AVIF, film(1))],
    ['an AVIF that is a film of one frame, with a second track for how see-through it is', avif(MOVING_AVIF, film(1, 1))],
    ['a HEIC that is a film of one frame, as Apple makes them too', avif(MOVING_HEIC, film(1))],
    ['a HEIC with several pictures', heif(['heic', 'mif1'], 1, [1, 2, 3].map((id) => ({ id, data: noise(400, id) })))],
    ['a JPEG, even with the short film after it that some phones take along', join(jpeg(), ftyp('mp42'), film(50))],
    ['a BMP', bmp()],
    ['no picture at all', join('this is no picture, and there is no film in it either')],
    ['an empty file', zeros(0)],
  ])('%s', (_, bytes) => expect(isAnimated(bytes)).toBe(false));
});

test('counting the frames of a damaged file does not stop the picture from opening', () => {
  const next = dice(3);
  for (const [name, whole] of MOVING) {
    const cut = Array.from(whole, (_, length) => whole.subarray(0, length));
    const changed = Array.from({ length: 200 }, () => {
      const bytes = whole.slice();
      for (let left = 1 + next(4); left > 0; left--) bytes[next(bytes.length)] = next(256);
      return bytes;
    });
    // Asked for all of them at once. One by one, the asking takes far longer than the counting.
    expect(() => [...cut, ...changed].forEach((bytes) => isAnimated(bytes)), name).not.toThrow();
  }
  // A list of frames that ends, and the file with it, before it says how many there are.
  const untold = ['stsz', 'stbl', 'minf', 'mdia', 'trak', 'moov'].reduce((inner, type) => box(type, inner), zeros(4));
  expect(isAnimated(join(ftyp('avis', 'msf1'), untold))).toBe(false);
});

/** The same picture as another program packs it. */
const picture = () => sharp(png());
const seeThrough = () => picture().ensureAlpha(0.5).withIccProfile('p3');
/** Its frames differ. Of two that are alike sharp makes a picture that stands still. */
const moving = () => sharp([png(), jpeg({ width: 40, height: 30 })], { join: { animated: true } });
/** One colour for every four pixels, as cameras and phones have it. Other programs leave each pixel its own. */
const FEWER_COLORS = { chromaSubsampling: '4:2:0' };

const PACKED: [string, Sharp, lossy: boolean | null][] = [
  ['a JPEG', picture().jpeg(), true],
  ['a WebP', picture().webp(), true],
  ['a WebP with more than the picture in it', seeThrough().webp(), true],
  ['a WebP that moves', moving().webp(), true],
  ['an AVIF', picture().avif(FEWER_COLORS), true],
  ['an AVIF with more than the picture in it', seeThrough().avif(FEWER_COLORS), true],
  ['a PNG', picture().png(), false],
  ['a GIF', picture().gif(), false],
  ['a WebP without loss', picture().webp({ lossless: true }), false],
  ['a WebP without loss and with more than the picture in it', seeThrough().webp({ lossless: true }), false],
  ['a WebP without loss that moves', moving().webp({ lossless: true }), false],
  ['an AVIF with a colour for every pixel', picture().avif(), null],
  ['an AVIF without loss', picture().avif({ lossless: true }), null],
  ['a TIFF', picture().tiff(), null],
];

test.each(PACKED)('whether %s has already lost something', async (_, packed, lossy) => {
  expect(isLossy(await packed.toBuffer())).toBe(lossy);
});

test('a photo from an iPhone has lost something, and a BMP has not', () => {
  expect(isLossy(heic(nclx(12)))).toBe(true);
  expect(isLossy(bmp())).toBe(false);
});

test('of a WebP that moves, the first frame counts', () => {
  /** What stands in a file after its first twelve bytes stands in a frame after its place and its time. */
  const frame = (...pieces: Parameters<typeof webp>): (typeof pieces)[number] => ['ANMF', join(noise(16), webp(...pieces).subarray(12))];
  const film = (...frames: Parameters<typeof webp>) => webp(['VP8X', noise(10)], ['ICCP', noise(501)], ['ANIM', noise(6)], ...frames);
  const [lossy, whole] = [frame(['ALPH', noise(301)], ['VP8 ', noise(500)]), frame(['VP8L', noise(500)])];
  expect(isLossy(film(lossy, whole))).toBe(true);
  expect(isLossy(film(whole, lossy))).toBe(false);
});

test('an AVIF tells so only by its colours, and a gray one has none', () => {
  /** With a picture or a layer for each of these flags. */
  const avifOf = (...flags: number[]) => join(ftyp(...AVIF), box('meta', VERSION, box('iprp', box('ipco', ...flags.map((flag) => box('av1C', [0x81, 0, flag, 0]))))));
  const [EVERY, HALF, QUARTER, GRAY] = [0x00, 0x08, 0x0c, 0x1c];
  for (const flags of [[HALF], [QUARTER], [QUARTER, GRAY], [GRAY, QUARTER]]) expect(isLossy(avifOf(...flags)), String(flags)).toBe(true);
  for (const flags of [[], [GRAY], [EVERY], [EVERY, GRAY], [EVERY, QUARTER], [QUARTER, EVERY]]) expect(isLossy(avifOf(...flags)), String(flags)).toBeNull();
});

test('what cannot be made out does not tell, and does not stop the picture from opening', async () => {
  expect(isLossy(zeros(0))).toBeNull();
  expect(isLossy(join('this is no picture, and nobody knows what it has lost'))).toBeNull();
  expect(isLossy(webp(['VP8X', noise(10)], ['EXIF', noise(90)]))).toBeNull();
  expect(isLossy(join(ftyp('avis', 'msf1'), film(2), box('mdat', noise(800))))).toBeNull();
  const next = dice(5);
  for (const [name, packed] of PACKED) {
    const whole = await packed.toBuffer();
    const cut = Array.from(whole.subarray(0, 600), (_, length) => whole.subarray(0, length));
    const changed = Array.from({ length: 200 }, () => {
      const bytes = Uint8Array.from(whole);
      for (let left = 1 + next(4); left > 0; left--) bytes[next(Math.min(600, bytes.length))] = next(256);
      return bytes;
    });
    expect(() => [...cut, ...changed].forEach((bytes) => isLossy(bytes)), name).not.toThrow();
  }
});
