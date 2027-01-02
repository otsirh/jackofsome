import { scan, shapes } from '../../e2e/src/samples/decoded.ts';
import { rawPages, rawPdf, stream, type Stream } from '../../e2e/src/samples/rawPdf.ts';

/** The shapes of two letters, a row of eight dots in each byte. */
export const [A, L] = [[0x18, 0x24, 0x42, 0x42, 0x7e, 0x42, 0x42, 0], [0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 0x7e, 0]];
/** What one or the other person wrote by hand on the first page, in one stroke or in two. */
export const SIGNED = [
  [[0x0c, 0x12, 0x24, 0x58, 0xb1, 0x62, 0x44, 0x38]],
  [[0x81, 0x42, 0x3c, 0x18, 0x3c, 0x5a, 0x99, 0x66], [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80]],
];
/** Two scanned pages that are made of the same shapes. `more` gives other objects for the second one. */
export function scanned(signed = SIGNED[0]!, more: (taken: { shapes: Stream; scan: Stream }) => Record<number, string | Stream> = () => ({})): Uint8Array {
  const count = 2 + signed.length;
  const taken = { shapes: shapes(A, L, ...signed), scan: scan(22, count, [1, 0], [0]) };
  return rawPdf('scans.pdf', {
    ...rawPages(['', '']),
    3: '<< /XObject << /X 20 0 R /Y 21 0 R >> >>', 5: stream('500 0 0 500 40 200 cm /X Do'), 7: stream('0 0.5 0 rg 500 0 0 500 40 200 cm /Y Do'),
    20: scan(22, count, [0, 1], signed.map((_, index) => 2 + index)), 21: taken.scan, 22: taken.shapes, ...more(taken),
  }).bytes;
}
