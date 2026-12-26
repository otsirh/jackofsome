/**
 * The ways of packing that PDF knows besides Flate, undone. Of a stream with a mistake in it, or one that breaks off,
 * every reader makes what it can, and each something else. So all of these give null for such a stream: what they do
 * give is what comes out of it everywhere. None gives more than `most` bytes, since a small stream may hold more than
 * there is room for.
 */
export type Undo = (packed: Uint8Array, most: number, early: 0 | 1) => Uint8Array | null;

/** What may stand between the letters. The standard has two more, 0 and 12, but not every reader passes over those. */
const isSpace = (byte: number) => byte === 32 || byte === 10 || byte === 13 || byte === 9;

// What follows may go through every byte of a large file while the page stands still. So the loops count: `for … of` takes four times as long.

/** Two letters a byte. */
export const fromHex: Undo = (letters) => {
  const bytes = new Uint8Array(Math.ceil(letters.length / 2));
  let digits = 0;
  for (let at = 0; at < letters.length; at++) {
    const letter = letters[at]!;
    if (isSpace(letter)) continue;
    // A digit that is left over stands for itself and a zero.
    if (letter === 0x3e) return bytes.subarray(0, Math.ceil(digits / 2));
    const small = letter | 32;
    const digit = letter >= 0x30 && letter <= 0x39 ? letter - 0x30 : small >= 0x61 && small <= 0x66 ? small - 0x57 : -1;
    if (digit < 0) return null;
    bytes[digits >> 1]! |= digits % 2 === 0 ? digit << 4 : digit;
    digits++;
  }
  return null;
};

/** Five letters for every four bytes, and a `z` for four zeros. */
export const from85: Undo = (letters, most) => {
  let zeros = 0;
  for (let at = 0; at < letters.length; at++) if (letters[at] === 0x7a) zeros++;
  if (letters.length + zeros * 4 > most) return null;
  const bytes = new Uint8Array(letters.length + zeros * 4);
  let size = 0;
  let value = 0;
  let digits = 0;
  for (let at = 0; at < letters.length; at++) {
    const letter = letters[at]!;
    if (isSpace(letter)) continue;
    if (letter === 0x7e) {
      if (letters[at + 1] !== 0x3e || digits === 1) return null;
      if (digits === 0) return bytes.subarray(0, size);
      // Of the last four bytes some may be missing. Then as many letters are, and count as the highest.
      for (let missing = digits; missing < 5; missing++) value = value * 85 + 84;
      return put(value, bytes, size) ? bytes.subarray(0, size + digits - 1) : null;
    }
    if (letter === 0x7a && digits === 0) {
      size += 4;
      continue;
    }
    if (letter < 0x21 || letter > 0x75) return null;
    value = value * 85 + letter - 0x21;
    if (++digits < 5) continue;
    if (!put(value, bytes, size)) return null;
    size += 4;
    value = digits = 0;
  }
  return null;
};

/** Writes a number into four bytes. False if it is too large for them. */
function put(value: number, bytes: Uint8Array, at: number): boolean {
  bytes[at] = value >>> 24;
  bytes[at + 1] = value >>> 16;
  bytes[at + 2] = value >>> 8;
  bytes[at + 3] = value;
  return value < 2 ** 32;
}

/** A count, and then either as many bytes or one that is repeated. Many programs leave out the mark at the end, and no reader misses it. */
export const fromRuns: Undo = (packed, most) => {
  let size = 0;
  let end = 0;
  for (let count; (count = packed[end] ?? 128) !== 128; ) {
    end += count < 128 ? count + 2 : 2;
    size += count < 128 ? count + 1 : 257 - count;
    if (end > packed.length || size > most) return null;
  }
  const bytes = new Uint8Array(size);
  for (let from = 0, to = 0; from < end; ) {
    const count = packed[from]!;
    if (count < 128) {
      bytes.set(packed.subarray(from + 1, from + count + 2), to);
      from += count + 2;
      to += count + 1;
    } else {
      bytes.fill(packed[from + 1]!, to, (to += 257 - count));
      from += 2;
    }
  }
  return bytes;
};

const CLEAR = 256;
const END = 257;
/** A code has twelve bits at most. */
const CODES = 4096;

/** A code for every piece that has come before. `early`: whether a code gets another bit one code sooner than it has to. */
export const fromLzw: Undo = (packed, most, early) => {
  let bytes = new Uint8Array(Math.min(most, packed.length * 4));
  let size = 0;
  /** Where in `bytes` the piece that a code stands for has come out, and how long it is. */
  const starts = new Uint32Array(CODES);
  const lengths = new Uint16Array(CODES);
  let next = END + 1;
  /** The piece before this one. With the first byte of this one, it is the next to get a code. */
  let last = 0;
  let bits = 0;
  let held = 0;
  let at = 0;
  for (;;) {
    const width = next + early >= 2048 ? 12 : next + early >= 1024 ? 11 : next + early >= 512 ? 10 : 9;
    for (; held < width; held += 8) {
      if (at === packed.length) return null;
      bits = ((bits & 0xfff) << 8) | packed[at++]!;
    }
    const code = (bits >> (held -= width)) & ((1 << width) - 1);
    if (code === END) return bytes.subarray(0, size);
    if (code === CLEAR) {
      next = END + 1;
      last = 0;
      continue;
    }
    // A code may be used at once, before the piece is whole that it stands for: that one begins and ends with the same byte.
    const isNew = code === next && last > 0;
    if (code >= next && !isNew) return null;
    const length = code < CLEAR ? 1 : isNew ? last + 1 : lengths[code]!;
    // With all codes given away, some readers begin anew and some do not.
    if (size + length > most || (last > 0 && next === CODES)) return null;
    if (size + length > bytes.length) {
      const larger = new Uint8Array(Math.min(most, Math.max(bytes.length * 2, size + length)));
      larger.set(bytes);
      bytes = larger;
    }
    if (last > 0) {
      starts[next] = size - last;
      lengths[next++] = last + 1;
    }
    if (code < CLEAR) bytes[size] = code;
    // Byte by byte, since the piece may reach into what is being written.
    else for (let index = 0; index < length; index++) bytes[size + index] = bytes[starts[code]! + index]!;
    size += length;
    last = length;
  }
};
