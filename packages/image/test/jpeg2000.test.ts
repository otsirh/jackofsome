import { expect, test } from 'vitest';
import { bareJpeg2000 } from '../src/jpeg2000.ts';
import { box, END, ftyp, join, noise, segment, u16, u32, zeros } from './files.ts';

/** What the pixels have become. No byte behind an FF is as large as a marker. */
const data = (size: number, seed = 1) => noise(size, seed).map((byte, at, all) => (all[at - 1] === 0xff ? byte & 0x7f : byte));
/** A part of the picture, with segments of its own in front of its data. It says how long it is. Only the last one may leave that open. */
function part(content: Uint8Array, more: Uint8Array[] = [], isOpen = false): Uint8Array {
  const rest = join(segment(0x58, [0, 9]), ...more, [0xff, 0x93], content);
  return join(segment(0x90, u16(0), u32(isOpen ? 0 : rest.length + 12), [0, 1]), rest);
}
/** The codes of a picture of 64 by 64 pixels. `more` stands among the segments in front of its parts. */
const inParts = (parts: Uint8Array[], ...more: Uint8Array[]) => join([0xff, 0x4f], segment(0x51, zeros(36)), segment(0x52, zeros(10)), ...more, segment(0x5c, zeros(2)), ...parts, END);
const codes = (...more: Uint8Array[]) => inParts([part(data(400))], ...more);
const comment = segment(0x64, u16(1), 'Scanned by somebody');
/** What is left of that. Other places in the codes say how long something is, so it keeps its length. */
const blank = segment(0x64, zeros(21));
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
  expect(bareJpeg2000(join(signature, kind, ...NOTES, header, ...NOTES, box('jp2c', codes()), ...NOTES))).toEqual(bare);
  // Behind the last box there may be a line break that belongs to nothing.
  expect(bareJpeg2000(join(bare, [10]))).toEqual(bare);
});

test('also if its boxes do not say how long they are, or say it the long way', () => {
  const bare = join(...HEAD, open('jp2c', codes()));
  expect(bareJpeg2000(bare)).toBe(bare);
  expect(bareJpeg2000(join(...HEAD, long('xml ', noise(50)), ...NOTES, open('jp2c', codes())))).toEqual(bare);
  expect(bareJpeg2000(join(...HEAD, long('jp2c', codes()), ...NOTES))).toEqual(join(...HEAD, long('jp2c', codes())));
  for (const written of [open, long, box]) expect(bareJpeg2000(join(...HEAD, written('jp2c', join(codes(), 'Somebody'))))).toEqual(join(...HEAD, written('jp2c', codes())));
});

test('and if there are no boxes around it', () => {
  const bare = codes();
  expect(bareJpeg2000(bare)).toBe(bare);
  expect(bareJpeg2000(join(bare, 'Somebody'))).toEqual(bare);
});

test('the boxes that it needs have others in them, and those are looked through as well', () => {
  const layer = (...more: Uint8Array[]) => box('jplh', ...more, box('cgrp', box('colr', [1, 0, 0], u32(16)), ...more), box('opct', [0]), box('creg', zeros(8)));
  const file = (...more: Uint8Array[]) => join(
    ...HEAD.slice(0, 2), box('jp2h', box('ihdr', zeros(14)), ...more, box('colr', [1, 0, 0], u32(16)), box('res ', box('resd', zeros(10)), ...more)),
    box('jpch', ...more, box('ihdr', zeros(14))), layer(...more), box('jp2c', codes()),
  );
  const bare = file();
  expect(bareJpeg2000(bare)).toBe(bare);
  expect(bareJpeg2000(file(box('lbl ', 'Somebody'), ...NOTES))).toEqual(bare);
});

test('of a remark among the codes no word is left, wherever it stands', () => {
  const picture = (...remarks: Uint8Array[]) => (isOpen: boolean) =>
    inParts([part(data(300, 2), remarks), part(data(90, 3)), part(data(200, 4), [segment(0x5d, zeros(3)), ...remarks], isOpen)], ...remarks);
  for (const isOpen of [true, false]) {
    const bare = picture(blank, blank)(isOpen);
    expect(bareJpeg2000(bare)).toBe(bare);
    expect(bareJpeg2000(picture(comment, comment)(isOpen))).toEqual(bare);
    expect(bareJpeg2000(join(...HEAD, box('jp2c', picture(comment, blank)(isOpen))))).toEqual(join(...HEAD, box('jp2c', bare)));
  }
});

test('its codes end where the picture does', () => {
  // The packets in the data may be numbered, and a number may look like the end.
  const numbered = join(data(50), [0xff, 0x91], u16(4), [0xff, 0xd9], data(50, 2), [0xff, 0x92], data(50, 3));
  for (const isOpen of [true, false]) {
    const bare = inParts([part(data(300, 2)), part(numbered, [], isOpen)]);
    expect(bareJpeg2000(bare)).toBe(bare);
    for (const after of [[0], [10], noise(500), join('by somebody', bare)]) expect(bareJpeg2000(join(bare, after))).toEqual(bare);
    // Files that were cut off, or never had the marker of the end. What they have is all picture.
    for (const missing of [1, 2, 3, 60, 200]) {
      const cut = bare.subarray(0, -missing);
      expect(bareJpeg2000(cut)).toBe(cut);
    }
  }
});

test('what cannot be followed to a picture is none', () => {
  const cut = codes().subarray(0, 30);
  const [first, second] = [part(data(300, 2)), part(data(90, 3))];
  const wrong = [
    new Uint8Array(), noise(500), join('not a picture at all'), join(...HEAD), join(...HEAD, ...NOTES), join(...HEAD, box('jp2c', noise(90))), join(...HEAD, box('jp2c', cut)), cut,
    // A box that is longer than the file, or shorter than its own head.
    join(...HEAD, box('jp2c', codes())).subarray(0, -9), join(...HEAD, u32(5), 'xml ', box('jp2c', codes())), join(...HEAD, u32(1), 'xml '),
    join(...HEAD, box('jplh', u32(90), 'lbl ', 'Somebody'), box('jp2c', codes())),
    // A part that ends somewhere else than it says, one without data, and one that is shorter than what stands in front of its data.
    inParts([first.subarray(0, -1), second]), inParts([join(first, [1]), second]), inParts([segment(0x90, u16(0), u32(12), [0, 1]), second]), inParts([join(segment(0x90, u16(0), u32(6), [0, 1]), first.subarray(12))]),
  ];
  for (const other of wrong) expect(bareJpeg2000(other)).toBeNull();
});
