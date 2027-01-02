/** PDFs made up at random around pictures of every kind, and what is seen of them. For the promise that they look as before once they are smaller. */
import { segments } from '@jackofsome/image/jpeg';
import { deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { rawPdf, stream, type Stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { dice } from '../../../packages/image/test/files.ts';
import { any, several, type Next } from '../../../packages/kit/test/promise.ts';
import { openIt } from '../../../packages/pdf/test/rich.ts';
import { encodeJpeg } from '../src/engine/encode.ts';
import { ascii85, guessed, hex, lzwInFull, runs } from './helpers.ts';

/** How samples are stored: in so many bits, by what `Decode`, and in which ways one after the other, the last of them with a predictor. */
interface Stored {
  width: number;
  height: number;
  bits: number;
  decode: string;
  ways: string[];
  predictor: number;
}

interface Picture extends Stored {
  seed: number;
  space: string;
  /** Which kind of JPEG it is, if it is one, and how the camera was held by the note in it. */
  jpeg: string;
  turn: number;
  quality: number;
  /** Bytes behind the last row that no picture needs. */
  more: number;
  mask: (Stored & { kind: 'soft' | 'matte' | 'stencil' | 'colors'; seed: number }) | null;
}

/** Where a picture is shown, and by what: the page itself, or something on it that has names of its own. */
interface Place {
  picture: number;
  by: string;
  size: number;
  turn: string;
}

export interface MadeUp {
  pictures: Picture[];
  /** One after another, two in a row, and four to a page. */
  places: Place[];
  /** One thing that is not as it should be, if there is one: an entry of a picture, or of its mask, or its bytes. */
  odd: { picture: number; ofMask: boolean; what: string; key: string; is: string } | null;
  /** How much of the file the limit leaves. */
  share: number;
}

const ink = '<< /FunctionType 2 /Domain [0 1] /C0 [1 1 1] /C1 [0.8 0.3 0] /N 1 >>';
const white = '/WhitePoint [0.9505 1 1.089]';
const profile = (samples: number, more = '') => (add: Add) => `[/ICCBased ${add(stream('no profile that anybody could read', `/N ${samples} ${more}`))} 0 R]`;
/** Every space of colours, by how many samples a pixel takes in it. */
const SPACES: Record<string, [samples: number, written: string | ((add: Add) => string)]> = {
  rgb: [3, '/DeviceRGB'], gray: [1, '/DeviceGray'], cmyk: [4, '/DeviceCMYK'],
  calgray: [1, `[/CalGray << ${white} /Gamma 2.2 >>]`],
  calrgb: [3, `[/CalRGB << ${white} /Gamma [2.2 2.2 2.2] /Matrix [0.4124 0.2126 0.0193 0.3576 0.7152 0.1192 0.1805 0.0722 0.9505] >>]`],
  lab: [3, `[/Lab << ${white} /Range [-100 100 -100 100] >>]`],
  icc1: [1, profile(1)], icc3: [3, profile(3, '/Alternate /DeviceRGB')], icc4: [4, profile(4)],
  iccOther: [3, profile(3, '/Alternate /DeviceCMYK')], iccFar: [3, profile(3, '/Range [0 100 -128 127 -128 127]')], iccTwo: [3, profile(2)],
  separation: [1, `[/Separation /Gold /DeviceRGB ${ink}]`],
  deviceN: [2, (add) => `[/DeviceN [/Gold /Silver] /DeviceRGB ${add(stream('{ 0.5 }', '/FunctionType 4 /Domain [0 1 0 1] /Range [0 1 0 1 0 1]'))} 0 R]`],
};
/** Those that a palette can be in. */
const BASES = ['rgb', 'gray', 'cmyk', 'icc3', 'icc4', 'icc1', 'calrgb', 'lab', 'separation'];
/** Smaller ones take so few bytes that the tool leaves them alone, unless there are more behind them. */
const SIDES = [160, 128, 203, 131, 176, 96];
const SMALL = [64, 33, 9, 2, 1];
const WAYS = [['Flate'], ['Flate'], ['LZW'], ['RunLength'], ['ASCII85', 'Flate'], ['ASCIIHex', 'LZW'], ['Flate', 'RunLength'], []];
const DECODES = [...Array<string>(8).fill('none'), 'usual', 'reversed', 'reversed', 'long', 'part', 'short', 'mixed'];
const KEYS = ['Width', 'Height', 'BitsPerComponent', 'ColorSpace', 'Decode', 'Filter', 'DecodeParms', 'SMask', 'Mask', 'ImageMask', 'Subtype', 'Length'];
const SHORT: Record<string, string> = { Width: 'W', Height: 'H', BitsPerComponent: 'BPC', ColorSpace: 'CS', Decode: 'D', Filter: 'F', DecodeParms: 'DP', ImageMask: 'IM', Interpolate: 'I' };
const VALUES = ['null', '0', '1', '2', '4', '8', '16', '0.5', '-1', 'true', '()', '[]', '<< >>', '[0 1]', '[1 0]', '/DeviceGray', '/DeviceRGB', '/FlateDecode', '/RunLengthDecode', '[/FlateDecode]', '/DCTDecode', '99 0 R'];

const side = (next: Next) => any(next, next(8) === 7 ? SMALL : SIDES);
/**
 * `isPacked`: in any case. Where `Decode` turns the samples of a picture round that is not packed, pdf.js does that in the file itself, and so once
 * more each time that the picture is shown.
 */
const stored = (next: Next, bits: number[], isPacked: boolean): Stored => {
  const decode = any(next, DECODES);
  return { width: side(next), height: side(next), bits: any(next, bits), decode, ways: any(next, isPacked || decode !== 'none' ? WAYS.slice(0, -1) : WAYS), predictor: any(next, [1, 15, 12, 2, 1]) };
};

export const makeUp = (next: Next): MadeUp => {
  const isOdd = next(3) === 2;
  const pictures = several(next, 2, (): Picture => {
    const kind = next(10);
    const own = stored(next, [8, 8, 8, 8, 8, 4, 2, 16, 1], isOdd);
    const space = kind < 3 ? any(next, Object.keys(SPACES)) : kind < 6 ? any(next, ['rgb', 'gray', 'cmyk', 'icc3', 'icc1', 'icc4', 'calrgb', 'lab']) : kind < 9 ? `indexed ${any(next, BASES)}` : 'stencil';
    const jpeg = kind >= 3 && kind < 6 ? any(next, ['plain', 'progressive', 'fine', 'apart', 'letters', 'both', 'letters, both']) : '';
    const soft = next(3) === 2 ? stored(next, [8, 8, 4, 2, 1], isOdd) : null;
    const isAlike = next(4) < 3;
    return {
      ...own, bits: jpeg ? 8 : space === 'stencil' ? 1 : own.bits, seed: next(1000), space, jpeg, turn: 1 + next(8), quality: 100 - 10 * next(5), more: next(6) === 5 ? 6000 : 0,
      mask: soft && { ...soft, kind: any(next, ['soft', 'soft', 'soft', 'matte', 'stencil', 'colors'] as const), seed: next(1000), ...(isAlike && { width: own.width, height: own.height }) },
    };
  }, 1);
  const places = several(next, 5, (): Place => ({
    picture: next(pictures.length), by: any(next, ['page', 'page', 'page', 'form', 'pattern', 'letter', 'note', 'mask', 'inline']),
    size: any(next, [24, 48, 12, 36]), turn: any(next, ['upright', 'upright', 'mirrored', 'quarter', 'slanted', 'flat']),
  }), 1);
  const odd = isOdd ? {
    picture: next(pictures.length), ofMask: next(4) === 3, what: any(next, ['another value', 'left out', 'short name', 'listed otherwise', 'cut off', 'more rows']), key: any(next, KEYS), is: any(next, VALUES),
  } : null;
  return { pictures, places, odd, share: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9][next(10)]! };
};

// ------------------------------------------------------------- the samples

/** Smooth and another one at every corner, so that it can be told apart after a JPEG. From 0 to 1. */
function smooth(seed: number, parts: number): (u: number, v: number, part: number) => number {
  const next = dice(seed * 7919 + 17);
  const corners = Array.from({ length: parts * 4 }, () => 0.1 + next(81) / 100);
  return (u, v, part) => {
    const [a, b, c, d] = corners.slice(part * 4, part * 4 + 4) as [number, number, number, number];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
}

/** The samples of a picture, each from 0 to `top`, with some grain: without it they would take too few bytes to be worth anything. */
function grainy({ width, height }: Stored, parts: number, top: number, seed: number, at: (u: number, v: number, part: number) => number, grain = Math.max(0.05, 0.5 / top)): Uint16Array {
  const samples = new Uint16Array(width * height * parts);
  let held = seed + 1;
  for (let index = 0; index < samples.length; index++) {
    const pixel = Math.floor(index / parts);
    held = (Math.imul(held, 1103515245) + 12345) >>> 0;
    const value = at(((pixel % width) + 0.5) / width, (Math.floor(pixel / width) + 0.5) / height, index % parts) + grain * ((held >>> 16) / 32768 - 1);
    samples[index] = Math.round(Math.min(1, Math.max(0, value)) * top);
  }
  return samples;
}

/** So many bits to a sample, and every row from a new byte on. */
function inRows(samples: Uint16Array, wide: number, bits: number): Uint8Array {
  const row = Math.ceil((wide * bits) / 8);
  const bytes = new Uint8Array((samples.length / wide) * row);
  samples.forEach((value, index) => {
    const [from, bit] = [Math.floor(index / wide) * row, (index % wide) * bits];
    if (bits === 16) bytes.set([value >> 8, value & 255], from + bit / 8);
    else bytes[from + (bit >> 3)]! |= value << (8 - bits - (bit & 7));
  });
  return bytes;
}

const PACK: Record<string, (bytes: Uint8Array) => Uint8Array> = {
  Flate: (bytes) => new Uint8Array(deflateSync(bytes)), LZW: (bytes) => lzwInFull(bytes), RunLength: runs, ASCII85: ascii85, ASCIIHex: hex,
};

/** TIFF's way, for samples of a byte. */
const asDifferences = (bytes: Uint8Array, row: number, step: number) => bytes.map((value, at) => (at % row < step ? value : value - bytes[at - step]!));

/** The entries that say how these rows are packed, and the packed rows. `inner`: what they were packed in before that. */
function packed(bytes: Uint8Array, { width, bits, ways, predictor }: Stored, parts: number, inner = ''): { bytes: Uint8Array; entries: Record<string, string> } {
  const [row, step] = [Math.ceil((width * parts * bits) / 8), Math.ceil((parts * bits) / 8)];
  // What undoes a predictor is a part of these two alone.
  const isGuessed = !inner && predictor > 1 && ['Flate', 'LZW'].includes(ways.at(-1)!);
  if (isGuessed) bytes = predictor === 2 ? asDifferences(bytes, row, step) : guessed(bytes, row, step, predictor === 12 ? [2] : [4, 1, 3, 2, 0]);
  const filters = [...ways.map((way) => `/${way}Decode`), ...(inner && [`/${inner}`])];
  const parms = `<< /Predictor ${predictor} /Colors ${parts} /Columns ${width} /BitsPerComponent ${bits} >>`;
  return {
    bytes: ways.reduceRight((all, way) => PACK[way]!(all), bytes),
    entries: {
      ...(filters.length > 0 && { Filter: filters.length === 1 ? filters[0]! : `[${filters.join(' ')}]` }),
      ...(isGuessed && { DecodeParms: filters.length === 1 ? parms : `[${filters.slice(1).map(() => 'null').join(' ')} ${parms}]` }),
    },
  };
}

/** What a `Decode` of this kind says, for so many samples that run up to `most`. */
function decodeOf(kind: string, parts: number, most = 1): Record<string, string> {
  const all = (one: string, count = parts) => ({ Decode: `[${Array(count).fill(one).join(' ')}]` });
  return kind === 'none' ? {} : kind === 'usual' ? all(`0 ${most}`) : kind === 'reversed' ? all(`${most} 0`) : kind === 'long' ? all(`0 ${most}`, parts + 2)
    : kind === 'part' ? all(`0 ${most / 2}`) : kind === 'short' ? { Decode: '[0]' } : { Decode: `[${most} 0 ${`0 ${most} `.repeat(parts - 1)}]` };
}

// ----------------------------------------------------------------- JPEGs

const JFIF = Uint8Array.of(0xff, 0xe0, 0, 16, ...Buffer.from('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0);
const ADOBE = (transform: number) => Uint8Array.of(0xff, 0xee, 0, 14, ...Buffer.from('Adobe'), 0, 100, 0, 0, 0, 0, transform);

/**
 * A JPEG of these samples. Of what it says about how its colours are stored, `kind` takes away or adds something: `apart` is red, green and blue as
 * they are, by Adobe's mark, `letters` the same by the names of its parts, and with `both` there is the mark of JFIF as well, by which it is not so.
 */
async function jpegOf(samples: Uint16Array, { width, height, jpeg, turn, quality }: Pick<Picture, 'width' | 'height' | 'jpeg' | 'turn' | 'quality'>, parts: number): Promise<Uint8Array> {
  const raw = Uint8Array.from(samples);
  if (parts === 4 && jpeg !== 'plain') {
    const inks = encodeJpeg(raw, width, height, 4, quality / 100);
    // Without Adobe's mark the same numbers are the inks themselves.
    return jpeg === 'fine' || jpeg === 'progressive' ? inks : Uint8Array.from([...inks.subarray(0, 2), ...inks.subarray(2 + ADOBE(0).length)]);
  }
  const picture = sharp(raw, { raw: { width, height, channels: parts as 1 } }).withExif({ IFD0: { Orientation: String(turn) } });
  const made = new Uint8Array(await (parts === 4 ? picture.toColourspace('cmyk') : parts === 1 ? picture.greyscale().toColourspace('b-w') : picture)
    .jpeg({ quality, progressive: jpeg === 'progressive', chromaSubsampling: jpeg === 'plain' || jpeg === 'progressive' ? '4:2:0' : '4:4:4' }).toBuffer());
  if (parts !== 3 || !/apart|letters|both/.test(jpeg)) return made;
  const pieces: Uint8Array[] = [made.slice(0, 2)];
  let at = 2;
  for (const { marker, from, to } of segments(made)) {
    const piece = made.slice(from, to);
    // The frame names its parts, and so does what opens the picture data.
    if (jpeg.includes('letters') && (marker === 0xc0 || marker === 0xda)) [...'RGB'].forEach((letter, part) => (piece[marker === 0xc0 ? 10 + part * 3 : 5 + part * 2] = letter.charCodeAt(0)));
    if (marker !== 0xe0) pieces.push(piece);
    at = to;
  }
  pieces.splice(1, 0, ...(jpeg.includes('both') ? [JFIF] : []), ...(jpeg.includes('letters') ? [] : [ADOBE(0)]));
  return new Uint8Array(Buffer.concat([...pieces, made.subarray(at)]));
}

// ------------------------------------------------------------ the whole file

type Add = (object: string | Stream) => number;
type Entries = Record<string, string>;

const written = (entries: Entries) => Object.entries(entries).map(([key, value]) => `/${key} ${value}`).join(' ');

/** Changes one thing about a picture that is made up rightly, if there is one to change. */
function spoil(entries: Entries, bytes: Uint8Array, odd: MadeUp['odd']): { entries: Entries; bytes: Uint8Array } {
  if (!odd) return { entries, bytes };
  const { what, key, is } = odd;
  const { [key]: value, ...rest } = entries;
  if (what === 'cut off') return { entries, bytes: bytes.subarray(0, Math.floor(bytes.length * 0.6)) };
  if (what === 'more rows') return { entries: { ...entries, Height: String(Number(entries.Height) + 5) }, bytes };
  if (what === 'left out') return { entries: rest, bytes };
  if (what === 'short name') return { entries: value && SHORT[key] ? { ...rest, [SHORT[key]!]: value } : entries, bytes };
  if (what === 'another value') return { entries: { ...entries, [key]: is }, bytes };
  const parms = entries.DecodeParms;
  return { entries: parms ? { ...entries, DecodeParms: parms.startsWith('[') ? parms.slice(parms.indexOf('<<'), -1) : `[${parms}]` } : entries, bytes };
}

/** Writes the file, and tells what the pictures in it are stored as. */
export async function fileOf({ pictures, places, odd }: MadeUp): Promise<{ bytes: Uint8Array; pictured: Uint8Array[] }> {
  const objects: Record<number, string | Stream> = { 1: '<< /Type /Catalog /Pages 2 0 R >>', 2: '' };
  let last = 2;
  const add: Add = (object) => ((objects[++last] = object), last);
  const pictured: Uint8Array[] = [];

  const shapes: Entries[] = [];
  const refs: string[] = [];
  for (const [index, picture] of pictures.entries()) {
    const { width, height, bits, decode, seed, space, jpeg, mask, more } = picture;
    const isStencil = space === 'stencil';
    const base = SPACES[space.replace('indexed ', '')]!;
    const isIndexed = space.startsWith('indexed ');
    const parts = isStencil || isIndexed ? 1 : base[0];
    const top = 2 ** bits - 1;
    const say = (one: (typeof SPACES)[string]) => (typeof one[1] === 'string' ? one[1] : one[1](add));
    let colors = smooth(seed, parts);
    const entries: Entries = { Type: '/XObject', Subtype: '/Image', Width: String(width), Height: String(height), BitsPerComponent: String(bits) };
    if (isStencil) entries.ImageMask = 'true';
    else if (isIndexed) {
      // Every second palette has fewer colours than there could be.
      const count = Math.min(256, seed % 2 ? top + 1 : Math.ceil((top + 1) * 0.7));
      const shades = smooth(seed + 1, base[0]);
      const palette = Uint8Array.from({ length: count * base[0] }, (_, at) => 255 * shades(Math.floor(at / base[0]) / count, 0.5, at % base[0]));
      const list = seed % 3 ? `<${Buffer.from(palette).toString('hex')}>` : `${add(stream(palette))} 0 R`;
      entries.ColorSpace = `[/Indexed ${say(base)} ${count - 1} ${list}]`;
      const places = colors;
      colors = (u, v, part) => places(u, v, part) * ((count - 1) / top) * 0.9;
    } else entries.ColorSpace = say(base);

    const edges = mask && smooth(mask.seed, 1);
    /** How solid it is at a place: in a good part of it nothing is seen, and in another all. Mostly one goes over into the other at a sharp edge. */
    const solid = (u: number, v: number) => Math.min(1, Math.max(0, (edges!(u, v, 0) - 0.5) * (mask!.seed % 3 ? 40 : 2.5) + 0.5));
    const isMatte = mask?.kind === 'matte' && !isIndexed && !isStencil;
    // What nobody sees is black, as it is mostly, and what is mixed with a colour beforehand is mixed with that.
    const seenAs = (u: number, v: number) => (isMatte ? solid(u, v) : Number(solid(u, v) > (mask!.kind === 'stencil' ? 0.5 : 0)));
    const samples = grainy(picture, parts, top, seed, mask && mask.kind !== 'colors' && !isStencil ? (u, v, part) => colors(u, v, part) * seenAs(u, v) : colors);
    let bytes: Uint8Array;
    if (jpeg) {
      const photo = await jpegOf(samples, picture, parts);
      // Letters around it are taken off, and then it is there as it was.
      if (seed % 4 === 0) pictured.push(photo);
      const around = packed(photo, { ...picture, ways: seed % 4 ? [] : ['ASCII85'] }, parts, 'DCTDecode');
      bytes = around.bytes;
      Object.assign(entries, around.entries, decodeOf(decode, parts));
    } else {
      const rows = inRows(samples, width * parts, bits);
      const all = packed(more ? Uint8Array.from([...rows, ...grainy({ ...picture, width: more, height: 1 }, 1, 255, seed, colors)]) : rows, picture, parts);
      bytes = all.bytes;
      Object.assign(entries, all.entries, decodeOf(decode, parts, isIndexed ? top : 1));
    }

    if (mask && !isStencil) {
      const isHard = mask.kind === 'stencil';
      const [own, most] = [{ ...mask, ...(isMatte && { width, height }), bits: isHard ? 1 : mask.bits }, isHard ? 1 : 2 ** mask.bits - 1];
      // In a stencil the places with a zero show.
      const seen = grainy(own, 1, most, mask.seed, (u, v) => (isHard ? 1 - solid(u, v) : solid(u, v)), isHard ? 0 : undefined);
      const isJpeg = mask.seed % 4 === 3 && own.bits === 8;
      const body = isJpeg ? await jpegOf(seen, { ...own, jpeg: 'plain', turn: 1, quality: 90 }, 1) : inRows(seen, own.width, own.bits);
      const all = packed(body, isJpeg ? { ...own, ways: [] } : own, 1, isJpeg ? 'DCTDecode' : '');
      const about: Entries = {
        Type: '/XObject', Subtype: '/Image', Width: String(own.width), Height: String(own.height), BitsPerComponent: String(own.bits), ...all.entries, ...decodeOf(mask.decode, 1),
        ...(isHard ? { ImageMask: 'true' } : { ColorSpace: '/DeviceGray' }), ...(isMatte && { Matte: `[${Array(parts).fill(0).join(' ')}]` }),
      };
      const made = spoil(about, all.bytes, odd?.ofMask && odd.picture === index ? odd : null);
      pictured.push(made.bytes);
      if (mask.kind === 'colors') entries.Mask = `[${Array(parts).fill(`0 ${Math.floor(top / 2)}`).join(' ')}]`;
      else entries[isHard ? 'Mask' : 'SMask'] = `${add(stream(made.bytes, written(made.entries)))} 0 R`;
    }
    const made = spoil(entries, bytes, odd && !odd.ofMask && odd.picture === index ? odd : null);
    pictured.push(made.bytes);
    refs.push(`${add(stream(made.bytes, written(made.entries)))} 0 R`);
    shapes.push(entries);
  }

  const kids: number[] = [];
  for (let first = 0; first < places.length; first += 4) {
    const named: Record<string, Entries> = { XObject: {}, Pattern: {}, ExtGState: {}, Font: {} };
    const notes: string[] = [];
    let content = '0.75 0.85 0.95 rg 0 0 100 100 re f 0.2 0.5 0.1 rg';
    for (const [index, { picture, by, size, turn }] of places.slice(first, first + 4).entries()) {
      const [x, y] = [(index % 2) * 50, Math.floor(index / 2) * 50];
      const moved = { upright: [size, 0, 0, size, 0, 0], mirrored: [size, 0, 0, -size, 0, size], quarter: [0, size, -size, 0, size, 0], slanted: [size - 4, 4, -4, size - 4, 4, 0], flat: [size, 0, 0, size / 3, 0, 0] }[turn]!;
      const shows = (name: string) => `q ${moved.join(' ')} cm /${name} Do Q`;
      // Inside of anything else every picture has the same name.
      const resources = `/Resources << /XObject << /Im0 ${refs[picture]} >> >>`;
      const box = `/BBox [0 0 ${size} ${size}] ${resources}`;
      const form = (more = '') => `${add(stream(`0.6 0.1 0.3 rg ${shows('Im0')}`, `/Type /XObject /Subtype /Form ${box} ${more}`))} 0 R`;
      const at = `1 0 0 1 ${x} ${y} cm`;
      const entries = shapes[picture]!;
      const small = pictures[picture]!;
      if (by === 'form') {
        named.XObject![`Fm${index}`] = form();
        content += ` q ${at} /Fm${index} Do Q`;
      } else if (by === 'pattern') {
        named.Pattern![`Pt${index}`] = `${add(stream(`0.6 0.1 0.3 rg ${shows('Im0')}`, `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /XStep ${size} /YStep ${size} /Matrix [1 0 0 1 ${x} ${y}] ${box}`))} 0 R`;
        content += ` q /Pattern cs /Pt${index} scn ${x} ${y} ${size} ${size} re f Q`;
      } else if (by === 'mask') {
        named.ExtGState![`Gs${index}`] = `<< /SMask << /S /Luminosity /G ${form('/Group << /S /Transparency /CS /DeviceRGB >>')} >> >>`;
        content += ` q ${at} /Gs${index} gs 0 0 ${size} ${size} re f Q`;
      } else if (by === 'letter') {
        const letter = add(stream(`${size} 0 d0 ${shows('Im0')}`));
        named.Font![`F${index}`] = `<< /Type /Font /Subtype /Type3 /FontMatrix [0.01 0 0 0.01 0 0] /FontBBox [0 0 ${size} ${size}] /CharProcs << /a ${letter} 0 R >> /Encoding << /Differences [97 /a] >> /FirstChar 97 /LastChar 97 /Widths [${size}] ${resources} >>`;
        content += ` BT /F${index} 100 Tf ${x} ${y} Td (a) Tj ET`;
      } else if (by === 'note') {
        notes.push(`<< /Type /Annot /Subtype /Stamp /F 4 /Rect [${x} ${y} ${x + size} ${y + size}] /AP << /N ${form()} >> >>`);
      } else if (by === 'inline' && small.width * small.height < 1200 && !small.jpeg && !small.mask && /^\/Device/.test(entries.ColorSpace ?? '/Device')) {
        const samples = inRows(grainy(small, SPACES[small.space]?.[0] ?? 1, 2 ** small.bits - 1, small.seed, smooth(small.seed, 4)), small.width * (SPACES[small.space]?.[0] ?? 1), small.bits);
        const about = written(Object.fromEntries(['Width', 'Height', 'BitsPerComponent', 'ColorSpace', 'Decode', 'ImageMask'].filter((key) => entries[key]).map((key) => [SHORT[key]!, entries[key]!])));
        content += ` q ${at} ${moved.join(' ')} cm BI ${about} /F /AHx ID ${Buffer.from(hex(samples)).toString()} EI Q`;
      } else {
        named.XObject![`Im${index}`] = refs[picture]!;
        content += ` q ${at} ${shows(`Im${index}`)} Q`;
      }
    }
    const lists = Object.entries(named).map(([kind, entries]) => `/${kind} << ${written(entries)} >>`).join(' ');
    kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << ${lists} >> /Contents ${add(stream(content))} 0 R /Annots [${notes.join(' ')}] >>`));
  }
  objects[2] = `<< /Type /Pages /Kids [${kids.map((kid) => `${kid} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  return { bytes: rawPdf('', objects).bytes, pictured };
}

// ------------------------------------------------------- what is seen of it

/** So many dots to a point, and so many to the side of a spot. At the harshest level a picture keeps one pixel to a point, and then a spot is ten of them. */
const [SCALE, SPOT] = [3, 10];
const SPOTS = (100 * SCALE) / SPOT;

/** The colours of a page, spot by spot, where its pictures are. Null if pdf.js cannot open the file. */
export async function look(bytes: Uint8Array): Promise<Float64Array[] | null> {
  const task = openIt(bytes);
  try {
    const doc = await task.promise;
    const pages: Float64Array[] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      const side = 100 * SCALE;
      const { canvas } = (doc.canvasFactory as { create: (width: number, height: number) => { canvas: HTMLCanvasElement } }).create(side, side);
      await page.render({ canvas, viewport: page.getViewport({ scale: SCALE, offsetY: -742 * SCALE }) }).promise;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, side, side);
      const spots = new Float64Array(SPOTS * SPOTS * 3);
      for (let at = 0; at < data.length; at++) {
        const dot = at >> 2;
        if (at % 4 < 3) spots[(Math.floor(dot / side / SPOT) * SPOTS + Math.floor((dot % side) / SPOT)) * 3 + (at % 4)]! += data[at]! / SPOT ** 2;
      }
      pages.push(spots);
    }
    return pages;
  } catch {
    return null;
  } finally {
    await task.destroy();
  }
}

/** How far a colour of one page is from all that the other one has in and around the same spot, at most. Edges get softer, but nothing goes elsewhere. */
export function farthest(before: Float64Array, after: Float64Array): { off: number; x: number; y: number } {
  let worst = { off: 0, x: 0, y: 0 };
  for (const [one, other] of [[before, after], [after, before]] as const) {
    for (let at = 0; at < one.length; at++) {
      const [x, y, part] = [Math.floor(at / 3) % SPOTS, Math.floor(at / 3 / SPOTS), at % 3];
      let [low, high] = [255, 0];
      for (let down = Math.max(0, y - 1); down <= Math.min(SPOTS - 1, y + 1); down++) {
        for (let across = Math.max(0, x - 1); across <= Math.min(SPOTS - 1, x + 1); across++) {
          const value = other[(down * SPOTS + across) * 3 + part]!;
          low = Math.min(low, value);
          high = Math.max(high, value);
        }
      }
      const off = Math.max(low - one[at]!, one[at]! - high);
      if (off > worst.off) worst = { off, x: Math.round((x * SPOT) / SCALE), y: Math.round(100 - ((y + 1) * SPOT) / SCALE) };
    }
  }
  return worst;
}
