import { joinBytes, latin1, u16, u32 } from './bytes.ts';

/** What a camera notes in a photo, beside the picture (EXIF). */
export interface CameraNotes {
  /** How the camera was held: 1 is upright, 3 upside down, 6 and 8 on either side. 2, 4, 5 and 7 are these in a mirror. */
  orientation?: number;
  /** Where the photo was taken: degrees north and degrees east. */
  location?: [north: number, east: number];
  /** When, as cameras write it: `2026:12:25 10:30:00`. */
  taken?: string;
  /** What with. */
  camera?: string;
}

type Entry = [tag: number, type: number, count: number, value: Uint8Array | number[]];

const ASCII = 2;
const SHORT = 3;
const LONG = 4;
const RATIONAL = 5;

/** The notes in the form the standard asks for, or null if there is nothing to note. */
export function cameraNotes({ orientation, location, taken, camera }: CameraNotes): Uint8Array | null {
  if (orientation === undefined && !location && !taken && !camera) return null;
  const text = (tag: number, value: string): Entry => [tag, ASCII, value.length + 1, latin1(`${value}\0`)];
  const main: Entry[] = [];
  if (camera) main.push(text(0x0110, camera));
  if (orientation !== undefined) main.push([0x0112, SHORT, 1, u16(orientation)]);
  if (taken) main.push(text(0x0132, taken));

  const heading = [...latin1('MM'), ...u16(42), ...u32(8)];
  if (!location) return joinBytes(heading, directory(main, 8));
  // The place has a list of its own, and the main one says where that starts.
  const place = ([north, east]: [number, number]): Entry[] => [
    text(1, north < 0 ? 'S' : 'N'), [2, RATIONAL, 3, degrees(north)],
    text(3, east < 0 ? 'W' : 'E'), [4, RATIONAL, 3, degrees(east)],
  ];
  const mainWith = (start: number) => directory([...main, [0x8825, LONG, 1, u32(start)]], 8);
  const start = 8 + mainWith(0).length;
  return joinBytes(heading, mainWith(start), directory(place(location), start));
}

/** Degrees, minutes and seconds, each as one whole number over another. */
function degrees(value: number): number[] {
  const seconds = Math.round(Math.abs(value) * 3600 * 100);
  return [Math.floor(seconds / 360_000), 1, Math.floor(seconds / 6000) % 60, 1, seconds % 6000, 100].flatMap(u32);
}

/** A list of notes that starts `at` this many bytes into the whole. What does not fit in four bytes follows the list. */
function directory(entries: Entry[], at: number): Uint8Array {
  const list: number[] = u16(entries.length);
  const rest: number[] = [];
  const restAt = at + 2 + entries.length * 12 + 4;
  for (const [tag, type, count, value] of entries) {
    list.push(...u16(tag), ...u16(type), ...u32(count));
    if (value.length <= 4) {
      list.push(...value, ...new Array<number>(4 - value.length).fill(0));
    } else {
      list.push(...u32(restAt + rest.length));
      rest.push(...value, ...new Array<number>(value.length % 2).fill(0));
    }
  }
  return joinBytes(list, u32(0), rest);
}
