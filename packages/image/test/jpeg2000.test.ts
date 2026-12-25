import { expect, test } from 'vitest';
import { bareJpeg2000 } from '../src/jpeg2000.ts';
import { box, END, ftyp, join, noise, segment, u16, u32, zeros } from './files.ts';

/** The codes of a picture of 64 by 64 pixels. `more` stands among the segments in front of its first part. */
const codes = (...more: Uint8Array[]) => join(
  [0xff, 0x4f], segment(0x51, zeros(36)), segment(0x52, zeros(10)), ...more, segment(0x5c, zeros(2)),
  segment(0x90, u16(0), u32(0), [0, 1]), [0xff, 0x93], noise(400), END,
);
const comment = segment(0x64, u16(1), 'Scanned by somebody');
/** In front of the picture: that this is a JPEG 2000, of which kind, and how large and in which colours it is. */
const HEAD = [box('jP  ', [13, 10, 0x87, 10]), ftyp('jp2 ', 'jp2 '), box('jp2h', box('ihdr', zeros(14)), box('colr', [2, 0, 0], noise(300)))];
/** What programs put beside it: a description, what a camera noted, where to read more, words for a part of it, who may use it. */
const NOTES = [
  box('xml ', '<x:xmpmeta/>'), box('uuid', noise(16), 'II*\0', noise(200)), box('uinf', box('ulst', noise(18)), box('url ', zeros(4), 'https://example.com')),
  box('asoc', box('nlst', u32(1)), box('lbl ', 'Somebody')), box('jp2i', 'All rights reserved'), box('jumb', noise(90)), box('free', noise(60)),
];
/** A box whose size is written the long way, for files of any size, or not at all, when it goes on up to the end. */
const long = (type: string, content: Uint8Array) => join(u32(1), type, u32(0), u32(content.length + 16), content);
const open = (type: string, content: Uint8Array) => join(u32(0), type, content);

test('of a JPEG 2000 only the picture is left', () => {
  const [signature, kind, header] = HEAD as [Uint8Array, Uint8Array, Uint8Array];
  const bare = join(...HEAD, box('jp2c', codes()));
  expect(bareJpeg2000(bare)).toBe(bare);
  expect(bareJpeg2000(join(signature, kind, ...NOTES, header, ...NOTES, box('jp2c', codes(comment)), ...NOTES))).toEqual(bare);
  // Behind the last box there may be a line break that belongs to nothing.
  expect(bareJpeg2000(join(bare, [10]))).toEqual(bare);
});

test('also if its boxes do not say how long they are, or say it the long way', () => {
  const bare = join(...HEAD, open('jp2c', codes()));
  expect(bareJpeg2000(bare)).toBe(bare);
  expect(bareJpeg2000(join(...HEAD, long('xml ', noise(50)), ...NOTES, open('jp2c', codes())))).toEqual(bare);
  expect(bareJpeg2000(join(...HEAD, long('jp2c', codes()), ...NOTES))).toEqual(join(...HEAD, long('jp2c', codes())));
  for (const written of [open, long]) expect(bareJpeg2000(join(...HEAD, written('jp2c', codes(comment))))).toEqual(join(...HEAD, box('jp2c', codes())));
});

test('and if there are no boxes around it', () => {
  const bare = codes();
  expect(bareJpeg2000(bare)).toBe(bare);
  expect(bareJpeg2000(codes(comment, comment))).toEqual(bare);
});

test('what cannot be followed to a picture is none', () => {
  const cut = codes().subarray(0, 30);
  const wrong = [
    new Uint8Array(), noise(500), join('not a picture at all'), join(...HEAD), join(...HEAD, ...NOTES), join(...HEAD, box('jp2c', noise(90))), join(...HEAD, box('jp2c', cut)), cut,
    // A box that is longer than the file, or shorter than its own head.
    join(...HEAD, box('jp2c', codes())).subarray(0, -9), join(...HEAD, u32(5), 'xml ', box('jp2c', codes())), join(...HEAD, u32(1), 'xml '),
  ];
  for (const other of wrong) expect(bareJpeg2000(other)).toBeNull();
});
