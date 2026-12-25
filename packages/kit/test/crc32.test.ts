import { expect, test } from 'vitest';
import { crc32 } from '../src/crc32.ts';

test('the checksum is the one every program for ZIP and PNG files expects', () => {
  expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  expect(crc32(new Uint8Array())).toBe(0);
});
