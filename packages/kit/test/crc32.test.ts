import { expect, test } from 'vitest';
import { crc32 } from '../src/crc32.ts';

test('the checksum is the one every program for ZIP and PNG files expects', () => {
  expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  expect(crc32(new Uint8Array())).toBe(0);
});

test('of something that comes in parts, the checksum is the same', () => {
  const parts = ['1234', '', '56789'].map((part) => new TextEncoder().encode(part));
  expect(parts.reduce((before, part) => crc32(part, before), 0)).toBe(0xcbf43926);
});
