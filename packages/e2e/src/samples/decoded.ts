import { u16, u32 } from './bytes.ts';
import { stream, type Stream } from './rawPdf.ts';

/** For `rawPdf()`: a fax, 192 by 64 pixels, which is white with a black bar down its middle third. */
export function fax(): Stream {
  // White for 64 pixels, black for 64 and white to the end. Every further line says that it is like the one above it.
  const bits = `001 11011 00110101 0000001111 0000110111 1 ${'111'.repeat(63)} ${'000000000001'.repeat(2)}`;
  return picture(Uint8Array.from(inBytes(bits)), 192, 'CCITTFaxDecode /DecodeParms << /K -1 /Columns 192 /Rows 64 >>', 1);
}

/**
 * For `rawPdf()`: what several scans are made of (JBIG2), each shape once. They name it as their `/JBIG2Globals`. A shape is
 * eight bytes, one for each row, in which a 1 is a black dot. There may be up to 15.
 */
export function shapes(...all: number[][]): Stream {
  // Eight dots high and eight wide, every further one as wide as the one before it, no more of this height, and the dots are not packed.
  const sizes = inBytes(`1110 100  1110 101  ${'0'.repeat(all.length - 1)}  111111  0 0000`);
  const dots = Array.from({ length: 8 }, (_, row) => all.map((shape) => shape[row]!)).flat();
  // None is left out, and so many are for others to take.
  const taken = inBytes(`0 0000  0 ${all.length.toString(2).padStart(4, '0')}`);
  return stream(Uint8Array.from(segment(0, 0, [], 0, [...u16(1), ...u32(all.length), ...u32(all.length), ...sizes, ...dots, ...taken])));
}

/**
 * For `rawPdf()`: a scan, 64 by 64 pixels, white and with these shapes on it in black: in rows, one beside the other. `globals`
 * is the number of the object that has them, and `count` is how many it has.
 */
export function scan(globals: number, count: number, ...rows: number[][]): Stream {
  const area = [...u32(64), ...u32(64), ...u32(0), ...u32(0), 0];
  // Each shape is called by four bits. To say so takes one bit for each: the first code, and the only one, says "four".
  const names = inBytes(Array.from({ length: 35 }, (_, code) => (code === 4 ? '0001' : '0000')).join('') + '0'.repeat(count));
  const places = inBytes(['0', ...rows.flatMap((row, index) => [
    // The first row is at the top, and the next one is ten dots further down. It starts as far to the left.
    index === 0 ? '0' : '11101 01', '00 0000000',
    row.map((shape) => shape.toString(2).padStart(4, '0')).join('00 1'), '01',
  ])].join(''));
  const body = [...area, ...u16(0x11), ...u16(0), ...u32(rows.flat().length), ...names, ...places];
  const page = [...u32(64), ...u32(64), ...u32(0), ...u32(0), 0, ...u16(0)];
  return picture(Uint8Array.from([...segment(1, 48, [], 1, page), ...segment(2, 6, [0], 1, body)]), 64, `JBIG2Decode /DecodeParms << /JBIG2Globals ${globals} 0 R >>`, 1);
}

/** A part of a scan. It may be made of other parts. */
const segment = (number: number, kind: number, of: number[], page: number, body: number[]): number[] =>
  [...u32(number), kind, of.length << 5, ...of, page, ...u32(body.length), ...body];

/** For `rawPdf()`: a JPEG 2000, 64 by 64 pixels. It says nothing of any part of the picture, so all of it is `#808080`. */
export function jpeg2000(): Stream {
  const marker = (code: number, ...body: number[]) => [0xff, code, ...u16(body.length + 2), ...body];
  const area = [64, 64, 0, 0].flatMap(u32);
  const size = marker(0x51, ...u16(0), ...area, ...area, ...u16(1), 7, 1, 1);
  const coding = [...marker(0x52, 0, 0, ...u16(1), 0, 0, 4, 4, 0, 1), ...marker(0x5c, 0x40, 0x40)];
  const part = [...marker(0x90, ...u16(0), ...u32(15), 0, 1), 0xff, 0x93, 0];
  return picture(Uint8Array.of(0xff, 0x4f, ...size, ...coding, ...part, 0xff, 0xd9), 64, 'JPXDecode', 8);
}

/** For `rawPdf()`: says that it is a JPEG 2000, and is nothing of the kind. */
export const brokenPicture = (): Stream => picture(new Uint8Array(64), 64, 'JPXDecode', 8);

/** For `rawPdf()`: a stencil, for a page to paint through in black. It says that it is packed, and is not. pdf.js draws the rest of the page and says nothing. */
export const brokenStencil = (): Stream =>
  stream(new Uint8Array(64), '/Type /XObject /Subtype /Image /Width 16 /Height 16 /ImageMask true /BitsPerComponent 1 /Filter /FlateDecode');

/** For a page of `rawPdf()`, among its shadings: one of the two circles is smaller than nothing. Browsers refuse to draw it, and pdf.js then gives up the page. */
export const brokenGradient = '<< /ShadingType 3 /ColorSpace /DeviceGray /Coords [0 0 -10 100 100 50] /Function << /FunctionType 2 /Domain [0 1] /N 1 >> >>';

const picture = (bytes: Uint8Array, width: number, filter: string, bits: number): Stream =>
  stream(bytes, `/Type /XObject /Subtype /Image /Width ${width} /Height 64 /ColorSpace /DeviceGray /BitsPerComponent ${bits} /Filter /${filter}`);

/** Bits, with spaces between them for whoever reads them here. The last byte is filled up. */
const inBytes = (bits: string): number[] => bits.replaceAll(' ', '').match(/.{1,8}/g)!.map((byte) => parseInt(byte.padEnd(8, '0'), 2));
