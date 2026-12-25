import type { TestFile } from './files.ts';
import type { CameraNotes } from './samples/camera.ts';

/**
 * What a JPEG says about how, where, when and with what it was taken. Empty if it says nothing of the kind.
 * The presence of notes alone says little: Safari writes some into every JPEG it makes, with the size and no more.
 */
export function readCameraNotes(photo: Pick<TestFile, 'bytes'>): CameraNotes {
  const bytes = Buffer.from(photo.bytes);
  if (bytes.readUInt16BE(0) !== 0xffd8) throw new Error('This is not a JPEG');
  // One segment after another, until the picture itself starts.
  for (let at = 2; bytes[at] === 0xff && bytes[at + 1] !== 0xda; at += 2 + bytes.readUInt16BE(at + 2)) {
    if (bytes[at + 1] === 0xe1 && bytes.toString('latin1', at + 4, at + 10) === 'Exif\0\0') return readNotes(bytes.subarray(at + 10));
  }
  return {};
}

function readNotes(notes: Buffer): CameraNotes {
  const isLittle = notes.toString('latin1', 0, 2) === 'II';
  const u16 = (at: number) => (isLittle ? notes.readUInt16LE(at) : notes.readUInt16BE(at));
  const u32 = (at: number) => (isLittle ? notes.readUInt32LE(at) : notes.readUInt32BE(at));
  /** Where the value of each tag in a list is: in the list itself if it fits in four bytes, or elsewhere. */
  const list = (start: number) => new Map(Array.from({ length: u16(start) }, (_, index) => {
    const at = start + 2 + index * 12;
    const size = [0, 1, 1, 2, 4, 8][u16(at + 2)]! * u32(at + 4);
    return [u16(at), { at: size > 4 ? u32(at + 8) : at + 8, size }];
  }));
  const text = (value: { at: number; size: number } | undefined) => value && notes.toString('latin1', value.at, value.at + value.size - 1);
  const degrees = (at: number, side: string | undefined) => {
    const [whole, minutes, seconds] = [0, 8, 16].map((offset) => u32(at + offset) / u32(at + offset + 4)) as [number, number, number];
    return Math.round((whole + minutes / 60 + seconds / 3600) * 1e4) / 1e4 * (side === 'S' || side === 'W' ? -1 : 1);
  };

  const main = list(u32(4));
  const place = main.has(0x8825) ? list(u32(main.get(0x8825)!.at)) : null;
  const found: CameraNotes = {};
  if (main.has(0x0112)) found.orientation = u16(main.get(0x0112)!.at);
  if (main.has(0x0110)) found.camera = text(main.get(0x0110));
  if (main.has(0x0132)) found.taken = text(main.get(0x0132));
  if (place?.has(2) && place.has(4)) found.location = [degrees(place.get(2)!.at, text(place.get(1))), degrees(place.get(4)!.at, text(place.get(3)))];
  return found;
}
