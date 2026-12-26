const TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});

/** The checksum that ZIP and PNG files carry. Of something that comes in parts, `before` is the one of all parts up to here. */
export function crc32(bytes: Uint8Array, before = 0): number {
  let crc = ~before;
  // By the index: with `of` it takes up to seven times as long.
  for (let at = 0; at < bytes.length; at++) crc = TABLE[(crc ^ bytes[at]!) & 0xff]! ^ (crc >>> 8);
  return ~crc >>> 0;
}
