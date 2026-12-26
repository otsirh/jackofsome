/**
 * The characters that a TrueType font has. Throws if the bytes are not one, or not all of it: a host may answer
 * with its home page when a file is not there, and what comes over a bad connection may end in the middle.
 */
export function charactersOf(font: Uint8Array): Set<number> {
  const data = new DataView(font.buffer, font.byteOffset, font.byteLength);
  if (data.byteLength < 12 || data.getUint32(0) !== 0x00010000) throw new Error('This is not a TrueType font');
  const characters = new Set<number>();
  // The font starts with a list of its tables: the name of each, where it is and how long.
  for (let index = 0, entry = 12; index < data.getUint16(4); index++, entry += 16) {
    const start = data.getUint32(entry + 8);
    if (start + data.getUint32(entry + 12) > data.byteLength) throw new Error('The font is cut off');
    if (data.getUint32(entry) === CMAP) addCharacters(data, start, characters);
  }
  return characters;
}

/** "cmap", the table that leads from characters to their shapes. */
const CMAP = 0x636d6170;

/**
 * The table holds the same list in several forms. Read are number 4, which every font has, and number 12, which one with
 * characters beyond the first 65,536 has beside it.
 * https://learn.microsoft.com/typography/opentype/spec/cmap#format-4-segment-mapping-to-delta-values
 */
function addCharacters(data: DataView, table: number, characters: Set<number>): void {
  for (let index = 0, entry = table + 4; index < data.getUint16(table + 2); index++, entry += 8) {
    const list = table + data.getUint32(entry + 4);
    const format = data.getUint16(list);
    if (format === 12) {
      const end = list + data.getUint32(list + 4);
      for (let group = list + 16; group < end; group += 12) {
        for (let code = data.getUint32(group); code <= data.getUint32(group + 4); code++) characters.add(code);
      }
    }
    if (format === 4) {
      // Four rows with a number for each run of characters: where it ends, where it starts, and how to get to the shapes.
      const row = data.getUint16(list + 6);
      for (let ends = list + 14; ends < list + 14 + row; ends += 2) {
        const [starts, deltas, offsets] = [ends + row + 2, ends + 2 * row + 2, ends + 3 * row + 2];
        const [start, delta, offset] = [data.getUint16(starts), data.getUint16(deltas), data.getUint16(offsets)];
        for (let code = start; code <= data.getUint16(ends); code++) {
          // A run can have gaps. What is in one leads to shape 0, which stands for a character that is missing.
          const shape = offset > 0 ? data.getUint16(offsets + offset + 2 * (code - start)) : (code + delta) & 0xffff;
          if (shape > 0) characters.add(code);
        }
      }
    }
  }
}
