import { joinBytes, latin1, u16, u32 } from './bytes.ts';
import { cameraNotes, type CameraNotes } from './camera.ts';
import { displayP3 } from './displayP3.ts';
import { aboutGainMap } from './gainMap.ts';
import { aboutColors, hdrNumbers, toHdr, type Hdr } from './hdr.ts';

/**
 * Writes a HEIC, the kind of file an iPhone keeps its photos in. The picture inside is HEVC, and this uses the least
 * that HEVC can do: blocks of 16 by 16 pixels, each stored as it is, with nothing predicted and nothing packed (PCM).
 */
const BLOCK = 16;

/** One value for so many pixels beside and below each other: so much of their red, green, blue and how solid they are, on top of a number. */
interface Plane {
  across: 1 | 2;
  down: 1 | 2;
  of: [red: number, green: number, blue: number, solid: number];
  from: number;
}

interface Picture {
  planes: Plane[];
  /** In each value. */
  bits: 8 | 10;
  /** What the values stand for, in the numbers of the video standards. */
  colors: number[];
}

/** Those of sRGB, and how brightness and colour are told apart in a JPEG. */
const SRGB = [1, 13, 6];
/** How bright the pixels are, then how far they are to blue, then to red: the same as in a JPEG. */
const COLORS: Picture = {
  planes: [
    { across: 1, down: 1, of: [0.299, 0.587, 0.114, 0], from: 0 },
    { across: 2, down: 2, of: [-0.168736, -0.331264, 0.5, 0], from: 128 },
    { across: 2, down: 2, of: [0.5, -0.418688, -0.081312, 0], from: 128 },
  ],
  bits: 8,
  colors: SRGB,
};
/** The same for HDR, as the cameras write it: in finer steps, and only two pixels share their colour. */
const HDR_PLANES: Plane[] = [
  { across: 1, down: 1, of: [0.2627, 0.678, 0.0593, 0], from: 0 },
  { across: 2, down: 1, of: [-0.13963, -0.36037, 0.5, 0], from: 512 },
  { across: 2, down: 1, of: [0.5, -0.459786, -0.040214, 0], from: 512 },
];
/** A second picture of the same size, in shades of grey: white where the first one is solid, and black where there is nothing. */
const LAYER: Picture = { planes: [{ across: 1, down: 1, of: [0, 0, 0, 1], from: 0 }], bits: 8, colors: SRGB };
/** Another one in shades of grey: the brighter a place is, the brighter still it may get. Black up to the middle, then up to white. */
const MAP: Picture = { planes: [{ across: 1, down: 1, of: [0.598, 1.174, 0.228, 0], from: -255 }], bits: 8, colors: SRGB };

interface Options {
  /** What the second picture is: how solid the first one is, or its gain map, in the way of Apple or in that of the standard. None without this. */
  second?: 'layer' | 'apple' | 'standard';
  displayP3: boolean;
  hdr?: Hdr;
  /** For HDR: how many times as bright a pixel is as its colour. */
  times?: (pixel: number) => number;
  /** See `HeicOptions`. */
  says?: Saying[];
  notes?: CameraNotes;
}

/** What a file can say of its colours: numbers of the video standards (primaries, curve, matrix), or that they are those of Display P3, by its profile. */
export type Saying = number[] | 'display-p3';

/** The name that a second picture has if it belongs to the first one. */
const NAMES = { layer: 'urn:mpeg:hevc:2015:auxid:1\0', apple: 'urn:com:apple:photo:2020:aux:hdrgainmap\0' };

/**
 * From four bytes for each pixel. The last of them, how solid it is, gets into the file only as the layer.
 * Four pixels share their colour, so the sides have to be even.
 */
export function encodeHeic(pixels: Uint8Array, width: number, height: number, options: Options): Uint8Array {
  const { second, displayP3: isP3, hdr, times = () => 1, notes } = options;
  if (width % 2 || height % 2) throw new Error(`A HEIC of ${width} by ${height}: the sides have to be even`);
  const main: Picture = hdr ? { planes: HDR_PLANES, bits: 10, colors: hdrNumbers(hdr, isP3) } : COLORS;
  const items = [{ type: 'hvc1', content: writePicture(hdr ? toHdr(pixels, hdr, isP3, times) : pixels, width, height, main) }];
  const other = second === 'layer' ? LAYER : MAP;
  if (second) items.push({ type: 'hvc1', content: writePicture(pixels, width, height, other) });
  const links = second && second !== 'standard' ? [box('auxl', u16(2), u16(1), u16(1))] : [];
  // A third item says what the map means. By the standard it puts the two pictures together. Apple has it in the camera's notes.
  if (second === 'standard') {
    items.push({ type: 'tmap', content: joinBytes([0], aboutGainMap()) });
    links.push(box('dimg', u16(3), u16(2), u16(1), u16(2)));
  }
  const noted = cameraNotes(second === 'apple' ? { ...notes, headroom: 1 } : { ...notes });
  if (noted) {
    items.push({ type: 'Exif', content: joinBytes(u32(6), latin1('Exif\0\0'), noted) });
    links.push(box('cdsc', u16(items.length), u16(1), u16(1)));
  }
  /** The decoder gets the settings before the picture that they are for. */
  const settings = (picture: Picture) => {
    const sets = [videoSettings(picture), sequenceSettings(width, height, picture), pictureSettings()];
    const more = 0xf8 | (picture.bits - 8);
    return box('hvcC', [1, ...profile(picture), 0xf0, 0, 0xfc, 0xfc | format(picture), more, more, 0, 0, 0x0f, sets.length],
      ...sets.flatMap((set, index) => [[0x80 | (SETTINGS + index)], u16(1), u16(set.length), set]));
  };

  /** What is said of the items, and which of it is said of which. Two with the same size share that. */
  const properties = [settings(main), box('ispe', VERSION, u32(width), u32(height))];
  const own = [[0x81, 2]];
  for (const saying of options.says ?? (hdr ? [main.colors] : isP3 ? ['display-p3'] : [])) {
    const content = saying === 'display-p3' ? [latin1('prof'), displayP3()] : [latin1('nclx'), aboutColors(saying)];
    own[0]!.push(0x80 | properties.push(box('colr', ...content)));
  }
  if (second) own.push([0x80 | properties.push(settings(other)), 2]);
  if (second && second !== 'standard') own[1]!.push(0x80 | properties.push(box('auxC', VERSION, latin1(NAMES[second]))));
  // Colours of Display P3, and light as on a screen for HDR.
  if (second === 'standard') own.push([2, 0x80 | properties.push(box('colr', latin1('nclx'), aboutColors([12, 16, 6])))]);

  const kind = box('ftyp', latin1('heic'), u32(0), latin1(second === 'standard' ? 'mif1tmapheic' : 'mif1heic'));
  /** The items lie one after another, from where these descriptions end. */
  const descriptions = (start: number) => box('meta', VERSION,
    box('hdlr', VERSION, u32(0), latin1('pict'), new Uint8Array(13)),
    box('pitm', VERSION, u16(1)),
    // The second one is not to be shown by itself.
    box('iinf', VERSION, u16(items.length), ...items.map(({ type }, index) => box('infe', [2, 0, 0, index === 1 ? 1 : 0], u16(index + 1), u16(0), latin1(`${type}\0`)))),
    ...(links.length > 0 ? [box('iref', VERSION, ...links)] : []),
    box('iprp', box('ipco', ...properties), box('ipma', VERSION, u32(own.length), ...own.flatMap((list, index) => [u16(index + 1), [list.length, ...list]]))),
    // Whoever knows the third item shows that, and everybody else the first one.
    ...(second === 'standard' ? [box('grpl', box('altr', VERSION, u32(4), u32(2), u32(3), u32(1)))] : []),
    box('iloc', VERSION, [0x44, 0], u16(items.length), ...items.flatMap(({ content }, index) =>
      [u16(index + 1), u16(0), u16(1), u32(start + items.slice(0, index).reduce((sum, before) => sum + before.content.length, 0)), u32(content.length)])),
  );
  return joinBytes(kind, descriptions(kind.length + descriptions(0).length + 8), box('mdat', ...items.map(({ content }) => content)));
}

const VERSION = u32(0);

function box(type: string, ...content: (Uint8Array | number[])[]): Uint8Array {
  const body = joinBytes(...content);
  return joinBytes(u32(body.length + 8), latin1(type), body);
}

// ------------------------------------------------------------------- HEVC

/** The kinds of unit that HEVC comes in. Of settings there are three, one after another. */
const PICTURE = 20;
const SETTINGS = 32;

/** After two zeros a small number would look like the start of another unit, so a 3 goes in between. */
function unit(kind: number, content: Uint8Array): Uint8Array {
  const bytes = [kind << 1, 1];
  let zeros = 0;
  for (const byte of content) {
    if (zeros === 2 && byte <= 3) {
      bytes.push(3);
      zeros = 0;
    }
    bytes.push(byte);
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return Uint8Array.from(bytes);
}

/** A number of so many bits, or a row of flags. */
const bits = (value: number, length: number) => value.toString(2).padStart(length, '0');
/** A number of any size: as many zeros as it has bits after the first one, then the number itself, counted from 1. */
const any = (value: number) => bits(value + 1, 2 * (value + 1).toString(2).length - 1);

/** Closed with a one, and filled up with zeros. */
function pack(...settings: string[]): Uint8Array {
  return Uint8Array.from(`${settings.join('')}1`.match(/.{1,8}/g)!, (byte) => parseInt(byte.padEnd(8, '0'), 2));
}

/** Whether there is no colour at all, four pixels share one, or two. */
const format = ({ planes }: Picture) => (planes.length === 1 ? 0 : planes[1]!.down === 2 ? 1 : 2);
/**
 * What a decoder has to know: one picture, not a film, and of any size that it takes. For shades of grey alone there is
 * another profile. Apple's decoder wants that one of a small layer, and refuses the whole file otherwise. The third one is
 * that of cameras, for ten bits.
 */
const profile = (picture: Picture) => [
  [4, ...u32(0x08000000), 0xbf, 0xc8, 0, 0, 0, 0, 180],
  [3, ...u32(0x70000000), 0x90, 0, 0, 0, 0, 0, 180],
  [4, ...u32(0x08000000), 0xbd, 0x28, 0, 0, 0, 0, 180],
][format(picture)]!;
const profileBits = (picture: Picture) => profile(picture).map((byte) => bits(byte, 8)).join('');
/** It is shown as soon as it is there. */
const AT_ONCE = `1${any(0)}${any(0)}${any(0)}`;

const videoSettings = (picture: Picture) => unit(SETTINGS, pack('0000110000000001', bits(0xffff, 16), profileBits(picture), AT_ONCE, '000000', any(0), '00'));

function sequenceSettings(width: number, height: number, picture: Picture): Uint8Array {
  const padded = (side: number) => Math.ceil(side / BLOCK) * BLOCK;
  const { across, down } = picture.planes.at(-1)!;
  const each = bits(picture.bits - 1, 4);
  return unit(SETTINGS + 1, pack(
    '00000001', profileBits(picture), any(0),
    // The size is in whole blocks, and what hangs over the edge is cut away. It is counted in pixels that share a colour.
    any(format(picture)), any(padded(width)), any(padded(height)), '1', any(0), any((padded(width) - width) / across), any(0), any((padded(height) - height) / down),
    any(picture.bits - 8), any(picture.bits - 8), any(0), AT_ONCE,
    // Blocks of 16, no larger and no smaller.
    any(1), any(0), any(0), any(2), any(0), any(0), '000',
    // They may be stored as they are, with so many bits for each value.
    '1', each, each, any(1), any(0), '1', any(0), '000',
    // What the colours are, with all steps in use.
    '1', '00110111', ...picture.colors.map((number) => bits(number, 8)), '0000000', '0',
  ));
}

/** The last of these keep the decoder from smoothing the edges between blocks. */
const pictureSettings = () => unit(SETTINGS + 2, pack(any(0), any(0), '0000000', any(0), any(0), any(0), '000', any(0), any(0), '0000000', '101', '00', any(0), '00'));

/**
 * How likely it is, out of 512, that a block is split into smaller ones, as a decoder reckons it: after each one that is
 * not, a step less, until it is as sure as it can be. The table is a part of the standard.
 */
const SPLIT = [
  240, 227, 216, 205, 195, 185, 175, 166, 158, 150, 142, 135, 128, 122, 116, 110, 104, 99, 94, 89, 85, 80, 76, 72, 69, 65, 62, 59, 56, 53, 50, 48,
  45, 43, 41, 39, 37, 35, 33, 31, 30, 28, 27, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 14, 13, 12, 12, 11, 11, 10, 9,
];

/**
 * The blocks in as many units as the standard allows, each with its length in front. One would do, but in that a black
 * picture takes libheif a minute: for every 3 that it takes out from between two zeros, it moves all the rest of the unit.
 */
function writePicture(pixels: Uint8Array | Uint16Array, width: number, height: number, picture: Picture): Uint8Array {
  const across = Math.ceil(width / BLOCK);
  const all = across * Math.ceil(height / BLOCK);
  const each = Math.ceil(all / 600);
  const units = Array.from({ length: Math.ceil(all / each) }, (_, index) => {
    const first = index * each;
    // Any but the first says which block it starts with, in as many bits as the last block would need.
    const start = first === 0 ? ['10', any(0)] : ['00', any(0), bits(first, Math.ceil(Math.log2(all)))];
    const parts: (Uint8Array | number[])[] = [pack(...start, any(2), any(0))];
    for (let count = 0; count < each && first + count < all; count++) {
      // Three answers in one number: there is another block, it is not split, and it is stored as it is.
      const answers = (count === 0 ? 508 : 506) - SPLIT[Math.min(count, SPLIT.length - 1)]!;
      const [left, top] = [((first + count) % across) * BLOCK, Math.floor((first + count) / across) * BLOCK];
      parts.push(u16((answers | 1) << 7), ...picture.planes.map((plane) => storeBlock(pixels, width, height, left, top, plane, picture.bits)));
    }
    // There is no other block.
    return unit(PICTURE, joinBytes(...parts, [0xfe, 0x80]));
  });
  return joinBytes(...units.flatMap((content) => [u32(content.length), content]));
}

/** Past the right and the bottom edge the last pixel is repeated. */
function storeBlock(pixels: Uint8Array | Uint16Array, width: number, height: number, left: number, top: number, { across, down, of, from }: Plane, bits: number): number[] {
  const bytes: number[] = [];
  let [held, count] = [0, 0];
  for (let y = 0; y < BLOCK; y += down) {
    for (let x = 0; x < BLOCK; x += across) {
      let sum = 0;
      for (let index = 0; index < across * down; index++) {
        const column = Math.min(left + x + (index % across), width - 1);
        const row = Math.min(top + y + Math.floor(index / across), height - 1);
        for (const [channel, share] of of.entries()) sum += share * pixels[(row * width + column) * 4 + channel]!;
      }
      held = (held << bits) | Math.max(0, Math.min(2 ** bits - 1, Math.round(from + sum / (across * down))));
      // The bits follow one another without a gap, and a block of them always fills its last byte.
      for (count += bits; count >= 8; count -= 8) bytes.push((held >> (count - 8)) & 0xff);
      held &= (1 << count) - 1;
    }
  }
  return bytes;
}
