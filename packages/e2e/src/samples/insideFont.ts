import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
import type { Font } from '@cantoo/fontkit';
import { stream, type Stream } from './rawPdf.ts';

/**
 * For `rawPdf()`: a font that is in the file, in three objects from this number on. It has these letters only, each by its code.
 * Which letters they are, nothing in the file tells, unless `says` does, with an /Encoding or a /ToUnicode. By its name it
 * is a part of a font: six letters stand in front of it.
 *
 *     await insideFont(10, { 33: 'М', 34: 'а', 35: 'я' })
 */
export async function insideFont(first: number, letters: Record<number, string>, { says = '', name = 'ABCDEF+Own' } = {}): Promise<Record<number, string | Stream>> {
  const { default: fontkit } = await import('@cantoo/fontkit');
  const whole = fontkit.create(readFileSync(createRequire(import.meta.url).resolve('pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'))) as Font;
  const codes = Object.keys(letters).map(Number);
  const [from, to] = [codes[0]!, codes.at(-1)!];
  const subset = whole.createSubset();
  const places = Buffer.alloc(2 * (to - from + 1));
  const widths = Array.from({ length: to - from + 1 }, () => 0);
  for (const code of codes) {
    const glyph = whole.glyphForCodePoint(letters[code]!.codePointAt(0)!)!;
    places.writeUInt16BE(subset.includeGlyph(glyph), 2 * (code - from));
    widths[code - from] = Math.round((glyph.advanceWidth * 1000) / whole.unitsPerEm);
  }
  // One list of places, for the codes of a Mac: it says only which shape has which code.
  const list = Buffer.from(Uint16Array.of(0, 1, 1, 0, 0, 12, 6, 10 + places.length, 0, from, to - from + 1).buffer).swap16();
  const file = withTable(Buffer.from(subset.encode()), 'cmap', Buffer.concat([list, places]));
  return {
    [first]: `<< /Type /Font /Subtype /TrueType /BaseFont /${name} /FirstChar ${from} /LastChar ${to} /Widths [${widths.join(' ')}] /FontDescriptor ${first + 1} 0 R ${says} >>`,
    [first + 1]: `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [-544 -303 1302 980] /ItalicAngle 0 /Ascent 905 /Descent -212 /CapHeight 729 /StemV 80 /FontFile2 ${first + 2} 0 R >>`,
    [first + 2]: stream(deflateSync(file), `/Filter /FlateDecode /Length1 ${file.length}`),
  };
}

/** The file of a font with one more table. Each has a line of 16 bytes in the list at the beginning. */
function withTable(font: Buffer, name: string, table: Buffer): Buffer {
  const count = font.readUInt16BE(4);
  const lines = Array.from({ length: count }, (_, index) => Buffer.from(font.subarray(12 + 16 * index, 28 + 16 * index)));
  for (const line of lines) line.writeUInt32BE(line.readUInt32BE(8) + 16, 8);
  const own = Buffer.alloc(16);
  own.write(name);
  own.writeUInt32BE(font.length + 16, 8);
  own.writeUInt32BE(table.length, 12);
  const start = Buffer.from(font.subarray(0, 12));
  start.writeUInt16BE(count + 1, 4);
  return Buffer.concat([start, ...[...lines, own].sort(Buffer.compare), font.subarray(12 + 16 * count), table]);
}
