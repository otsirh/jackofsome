import { brotliCompressSync, constants, inflateSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { makeLock, type LockOptions } from '../../e2e/src/samples/lock.ts';
import { stream, type Stream } from '../../e2e/src/samples/rawPdf.ts';

type Objects = Record<number, string | Stream>;

/** Each byte as how much it is more than the one above it, in rows of so many, with a byte in front of each row that says so. PNG does it like this. */
export const byRows = (body: Uint8Array, columns: number): Uint8Array => Uint8Array.from(
  { length: Math.ceil(body.length / columns) * (columns + 1) },
  (_, at) => {
    const [row, x] = [Math.floor(at / (columns + 1)), (at % (columns + 1)) - 1];
    return x < 0 ? 2 : (body[row * columns + x] ?? 0) - (body[(row - 1) * columns + x] ?? 0);
  },
);

/** The same stream, packed with Brotli. With `columns` its rows are changed before that. */
export const inBrotli = ({ dictionary, body }: Stream, columns = 0): Stream => stream(
  brotliCompressSync(columns > 0 ? byRows(body, columns) : body),
  `${dictionary} /Filter /BrotliDecode ${columns > 0 ? `/DecodeParms << /Predictor 12 /Columns ${columns} >>` : ''}`,
);

/** The same file, and everything that was packed with Flate or not at all is packed with Brotli, unless it says that by a short name. */
export async function allInBrotli(file: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file);
  const [filter, flate, brotli] = ['Filter', 'FlateDecode', 'BrotliDecode'].map((name) => PDFName.of(name)) as [PDFName, PDFName, PDFName];
  for (const [, stream] of doc.context.enumerateIndirectObjects()) {
    if (!(stream instanceof PDFRawStream) || stream.dict.has(PDFName.of('F')) || ![undefined, flate].includes(stream.dict.get(filter) as PDFName | undefined)) continue;
    // One that is cut off ends where it ends.
    const plain = stream.dict.has(filter) ? inflateSync(stream.contents, { finishFlush: constants.Z_SYNC_FLUSH }) : stream.contents;
    stream.updateContents(brotliCompressSync(plain));
    stream.dict.set(filter, brotli);
  }
  return doc.save();
}

/**
 * Objects the way a program of 2026 may write them: every stream is packed with Brotli, all else is in two packs of objects that
 * are packed so as well, and so is the list of contents. With `before` all of it is added to the end of that file, and the packs
 * and the list get the next numbers. `how` packs a stream in some other way.
 */
export function brotliPdf(
  objects: Objects, { before, lock, how = inBrotli }: { before?: Uint8Array; lock?: LockOptions; how?: (stream: Stream, columns: number, number: number) => Stream } = {},
): Uint8Array {
  const parts: Uint8Array[] = [];
  let length = 0;
  const write = (part: string | Uint8Array) => {
    parts.push(Buffer.from(part as string, 'latin1'));
    length += part.length;
  };
  const key = lock && makeLock(lock);
  const earlier = Buffer.from(before ?? []).toString('latin1').match(/startxref/g)?.length ?? 0;
  const [pack, list] = [PACK + 10 * earlier, LIST + 10 * earlier];
  const places = new Map<number, [kind: number, place: number, more: number]>();
  const put = (number: number, { dictionary, body }: Stream) => {
    places.set(number, [1, length, 0]);
    const content = key && number !== list ? key.seal(number, body) : body;
    write(`${number} 0 obj\n<< /Length ${content.length} ${dictionary} >>\nstream\n`);
    write(content);
    write('\nendstream\nendobj\n');
  };

  write(before ?? '%PDF-2.0\n');
  const inside: [number, string][] = [];
  for (const [number, object] of Object.entries(objects)) {
    if (typeof object === 'string') inside.push([Number(number), object]);
    else put(Number(number), how(object, 0, Number(number)));
  }
  const half = Math.ceil(inside.length / 2);
  for (const [index, some] of [inside.slice(0, half), inside.slice(half)].entries()) {
    if (some.length === 0) continue;
    const starts = some.map(([number], at) => `${number} ${some.slice(0, at).reduce((sum, [, object]) => sum + object.length + 1, 0)} `).join('');
    some.forEach(([number], at) => places.set(number, [2, pack + index, at]));
    put(pack + index, how(stream(starts + some.map(([, object]) => `${object} `).join(''), `/Type /ObjStm /N ${some.length} /First ${starts.length}`), 0, pack + index));
  }
  if (key) {
    places.set(list + 1, [1, length, 0]);
    write(`${list + 1} 0 obj\n${key.dictionary}\nendobj\n`);
  }

  const at = length;
  places.set(list, [1, at, 0]);
  const numbers = [...places.keys()].sort((one, other) => one - other);
  const rows = numbers.flatMap((number) => {
    const [kind, place, more] = places.get(number)!;
    return [kind, place >> 24, place >> 16, place >> 8, place, more];
  });
  const [, last] = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(Buffer.from(before ?? []).toString('latin1')) ?? [];
  const says = `/Type /XRef /Size ${Math.max(...numbers) + 2} /Root 1 0 R /W [1 4 1] /Index [${numbers.map((number) => `${number} 1`).join(' ')}] ${last ? `/Prev ${last}` : ''}`;
  put(list, how(stream(Uint8Array.from(rows), `${says} ${key ? `/Encrypt ${list + 1} 0 R ${key.id}` : ''}`), 6, list));
  write(`startxref\n${at}\n%%EOF\n`);
  return new Uint8Array(Buffer.concat(parts));
}

/** The first of the two packs, and the list of contents. */
export const PACK = 900;
export const LIST = 902;
