import { AT_ONCE } from './content.ts';

/** The least that each code for a length stands for, and how many bits after it say how much more it is (RFC 1951, 3.2.5). */
const LENGTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258, 258, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0, 0, 0];
/** The same for how far back something is repeated from. */
const DISTANCES = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
/** In this order come the lengths of the codes that the lengths of all other codes are written in. */
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** For the next bits, as many as the longest code has: which code they begin with, and above 16 bits how long it is. */
interface Table {
  codes: Int32Array;
  longest: number;
}

const COMMON = tableOf(Uint8Array.from({ length: 288 }, (_, code) => (code < 144 ? 8 : code < 256 ? 9 : code < 280 ? 7 : 8)));
const COMMON_DISTANCES = tableOf(new Uint8Array(30).fill(5));

/**
 * Unpacks what is packed with Flate. If it is damaged, the answer is everything before the damage, to the byte. pdf.js
 * goes on with exactly that, and in a list of contents one byte more or less is another object. pdf-lib only says that
 * there is damage. After a damage there may be codes that nobody would write, and of them this makes what pdf.js makes:
 * what is repeated from before the beginning comes from the end of the buffer, so that has to be as large as there.
 * Throws if it has to make room for more than `most` bytes.
 */
export function inflate(packed: Uint8Array, most = AT_ONCE): Uint8Array {
  const [method = 0, flags = 0] = packed;
  // Whatever else it is, it was not packed in this way, and to pdf.js there is nothing in it.
  if (packed.length < 2 || (method & 15) !== 8 || ((method << 8) + flags) % 31 !== 0 || (flags & 32) !== 0) return new Uint8Array();

  let out = new Uint8Array(roomFor(packed.length));
  let size = 0;
  let at = 2;
  let bits = 0;
  let count = 0;
  let isDamaged = false;
  let isLast = false;

  /** The next bits as a number. If there are not so many, that is the damage. */
  const take = (wanted: number): number => {
    while (count < wanted) {
      if (at >= packed.length) {
        isDamaged = true;
        return 0;
      }
      bits |= packed[at++]! << count;
      count += 8;
    }
    const value = bits & ((1 << wanted) - 1);
    bits >>= wanted;
    count -= wanted;
    return value;
  };
  const next = ({ codes, longest }: Table): number => {
    while (count < longest && at < packed.length) {
      bits |= packed[at++]! << count;
      count += 8;
    }
    const code = codes[bits & ((1 << longest) - 1)]!;
    const length = code >> 16;
    if (length < 1 || length > count) {
      isDamaged = true;
      return 0;
    }
    bits >>= length;
    count -= length;
    return code & 0xffff;
  };
  const makeRoom = (more: number) => {
    if (size + more <= out.length) return;
    if (size + more > most) throw new Error('There is more in this stream than there is room for');
    const larger = new Uint8Array(roomFor(size + more, out.length));
    larger.set(out);
    out = larger;
  };

  /** The codes that come before a part and are only for it. */
  const readTables = (): [Table, Table] => {
    const literals = take(5) + 257;
    const distances = take(5) + 1;
    const known = take(4) + 4;
    const own = new Uint8Array(ORDER.length);
    for (let index = 0; index < known; index++) own[ORDER[index]!] = take(3);
    const table = tableOf(own);
    const lengths = new Uint8Array(literals + distances);
    let last = 0;
    for (let index = 0; index < lengths.length && !isDamaged; ) {
      const code = next(table);
      if (code < 16) {
        lengths[index++] = last = code;
        continue;
      }
      if (code > 16) last = 0;
      const times = code === 16 ? take(2) + 3 : code === 17 ? take(3) + 3 : take(7) + 11;
      lengths.fill(last, index, index + times);
      index += times;
    }
    return [tableOf(lengths.subarray(0, literals)), tableOf(lengths.subarray(literals))];
  };

  while (!isLast && !isDamaged) {
    isLast = take(1) === 1;
    const kind = take(2);
    if (isDamaged || kind === 3) break;
    if (kind === 0) {
      // Not packed at all: how many bytes there are, the same the other way round, and then the bytes.
      const [low, high, notLow, notHigh] = packed.subarray(at, at + 4);
      if (notHigh === undefined) break;
      const length = low! | (high! << 8);
      const check = notLow! | (notHigh << 8);
      if (check !== (~length & 0xffff) && (length !== 0 || check !== 0)) break;
      bits = count = 0;
      at += 4;
      const part = packed.subarray(at, at + length);
      makeRoom(part.length);
      out.set(part, size);
      size += part.length;
      at += part.length;
      if (part.length < length || at >= packed.length) break;
      continue;
    }
    const [literals, distances] = kind === 1 ? [COMMON, COMMON_DISTANCES] : readTables();
    while (!isDamaged) {
      const code = next(literals);
      if (isDamaged || code === 256) break;
      if (code < 256) {
        makeRoom(1);
        out[size++] = code;
        continue;
      }
      const length = LENGTHS[code - 257]! + take(LENGTH_BITS[code - 257]!);
      if (isDamaged) break;
      const far = next(distances);
      const distance = (DISTANCES[far] ?? 0) + take(far < 4 || far > 29 ? 0 : (far >> 1) - 1);
      if (isDamaged) break;
      makeRoom(length);
      if (length <= distance) out.copyWithin(size, size - distance, size - distance + length);
      else for (let index = size; index < size + length; index++) out[index] = out[index - distance]!;
      size += length;
    }
  }
  return out.subarray(0, size);
}

/** How large a buffer is that has to hold so many bytes. */
function roomFor(bytes: number, room = 512): number {
  while (room < bytes) room *= 2;
  return room;
}

/** The codes for these lengths. Shorter ones come first, and among equals the ones with the lower number. */
function tableOf(lengths: Uint8Array): Table {
  const longest = lengths.reduce((most, length) => Math.max(most, length), 0);
  const codes = new Int32Array(1 << longest);
  for (let length = 1, code = 0; length <= longest; length++, code <<= 1) {
    for (let value = 0; value < lengths.length; value++) {
      if (lengths[value] !== length) continue;
      let reversed = 0;
      for (let bit = 0; bit < length; bit++) reversed = (reversed << 1) | ((code >> bit) & 1);
      for (let at = reversed; at < codes.length; at += 1 << length) codes[at] = (length << 16) | value;
      code++;
    }
  }
  return { codes, longest };
}
