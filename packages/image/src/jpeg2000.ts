import { onePiece } from './jpeg.ts';

/**
 * What can be told about a JPEG 2000 from its bytes. No browser opens one, but a PDF may have it. It is a row of boxes, each
 * with its size, four letters that say what is in it, and the content. In one of them are the codes of the picture, and a file
 * may also have those alone.
 */

const PICTURE = 'jp2c';
/** These have a row of boxes in them. */
const OF_BOXES = ['jp2h', 'jpch', 'jplh', 'cgrp', 'res '];
/** The boxes that say how the picture is to be read. Any other one is about it: what it shows, where it was taken, whose it is. */
const NEEDED = [PICTURE, ...OF_BOXES, 'jP  ', 'ftyp', 'rreq', 'ihdr', 'bpcc', 'colr', 'pclr', 'cmap', 'cdef', 'resc', 'resd', 'opct', 'creg', 'roid'];

/** The markers in the codes: the start, a remark, a part of the picture, its data, the number of a packet in that, and the end. */
const [START, REMARK, PART, DATA, PACKET, END] = [0x4f, 0x64, 0x90, 0x93, 0x91, 0xd9] as const;

/** The JPEG 2000 with its picture and nothing else, or null if it cannot be followed to that. The same bytes if there is nothing else. */
export function bareJpeg2000(file: Uint8Array): Uint8Array | null {
  const bytes = file.slice(); // It is changed below.
  const bare = bytes[0] === 0xff ? bareCodes(bytes) : bareBoxes(bytes, true);
  return bare?.length === file.length && bare.every((byte, at) => byte === file[at]) ? file : bare;
}

function bareBoxes(bytes: Uint8Array, isFile = false): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const kept: Uint8Array[] = [];
  let hasPicture = false;
  for (let at = 0, end; at + 8 <= bytes.length; at = end) {
    const size = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    // A size of 1 means that it did not fit there and follows the letters, and 0 that the box goes on up to the end of the file.
    const from = at + (size === 1 ? 16 : 8);
    if (from > bytes.length) return null;
    end = size === 0 ? bytes.length : at + (size === 1 ? Number(view.getBigUint64(at + 8)) : size);
    if (end < from || end > bytes.length) return null;
    if (!NEEDED.includes(type)) continue;
    const content = bytes.subarray(from, end);
    const bare = type === PICTURE ? bareCodes(content) : OF_BOXES.includes(type) ? bareBoxes(content) : content;
    if (!bare) return null;
    if (size === 1) view.setBigUint64(at + 8, BigInt(16 + bare.length));
    else if (size > 0) view.setUint32(at, 8 + bare.length);
    kept.push(bytes.subarray(at, from), bare);
    hasPicture ||= type === PICTURE;
  }
  return isFile && !hasPicture ? null : onePiece(kept, bytes);
}

/**
 * The same for the codes alone: a row of segments as in a JPEG, and then the parts of the picture, each with such a row of its
 * own in front of its data. One kind of segment is a remark. It stays without its words, because other places in the codes say
 * how long everything is. What stands behind the end is no picture any more.
 */
function bareCodes(bytes: Uint8Array): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const isMarker = (at: number, marker: number) => bytes[at] === 0xff && bytes[at + 1] === marker;
  /** Goes from one segment to the next up to this marker, and says where it stands. */
  const follow = (at: number, last: number) => {
    while (at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== last) {
      const to = at + 2 + view.getUint16(at + 2);
      if (bytes[at + 1] === REMARK) bytes.fill(0, at + 4, to);
      at = to;
    }
    return at;
  };
  let at = isMarker(0, START) ? follow(2, PART) : 0;
  if (!isMarker(at, PART)) return null;
  while (isMarker(at, PART)) {
    const data = follow(at + 12, DATA) + 2;
    if (data <= bytes.length && !isMarker(data - 2, DATA)) return null;
    const size = at + 10 <= bytes.length ? view.getUint32(at + 6) : 0;
    if (size > 0 && at + size <= bytes.length) {
      at += size;
      if (at < data) return null;
    } else {
      // The last part may leave it open how long it is, and a file may be cut off. The number of a packet may look like the end.
      for (at = data; at < bytes.length && !isMarker(at, END);) at += isMarker(at, PACKET) ? 6 : 1;
    }
  }
  // Many files do not have the marker of the end.
  if (at + 2 <= bytes.length && !isMarker(at, END)) return null;
  return bytes.subarray(0, at + 2);
}
