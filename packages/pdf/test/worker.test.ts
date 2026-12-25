import { expect, test } from 'vitest';
import { decodersFor } from '../src/worker.ts';

const file = (...dictionaries: string[]) => new TextEncoder().encode(dictionaries.map((dictionary) => `<< /Type /XObject ${dictionary} >>\nstream\n`).join(''));

test.each([
  ['a photo', ['/Filter /DCTDecode'], []],
  ['a JPEG 2000', ['/Filter /FlateDecode', '/Filter/JPXDecode/Width 5'], ['openjpeg.wasm']],
  ['a fax, packed twice', ['/Filter [ /FlateDecode /CCITTFaxDecode ]'], ['jbig2.wasm']],
  ['both kinds of scans', ['/Filter /JBIG2Decode', '/Filter /CCITTFaxDecode', '/Filter /JPXDecode'], ['jbig2.wasm', 'openjpeg.wasm']],
  ['a name that is cut off by the end of the file', ['/Filter /JPXDec'], []],
])('the decoders for %s', (_, dictionaries, decoders) => {
  expect([...decodersFor(file(...dictionaries))]).toEqual(decoders);
});
