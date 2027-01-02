import { PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { assemble, type Picture, type SourceData } from '../src/engine/assemble.ts';
import type { Page } from '../src/engine/pages.ts';

/** A new file of these pages, each of them out of the file that is called like this. Their ids are their places in the new one. */
export const put = (files: Record<string, Uint8Array>, chosen: [file: string, index: number][], pictures?: ReadonlyMap<string, Picture>): Promise<Uint8Array> =>
  assemble(
    new Map(Object.entries(files).map(([file, bytes]): [string, SourceData] => [file, { kind: 'pdf', bytes, password: null }])),
    chosen.map(([source, index], at): Page => ({ id: `${at}`, source, index, turn: 0 })), undefined, pictures,
  );

/** All that is packed in a file, byte for byte: what its pages say, its fonts, its pictures. */
export async function packedIn(file: Uint8Array): Promise<string[]> {
  const { context } = await PDFDocument.load(file);
  const packed = context.enumerateIndirectObjects().flatMap(([, object]) => (object instanceof PDFRawStream ? [object] : []));
  return packed.filter(({ dict }) => !OF_THE_FILE.includes(dict.get(PDFName.of('Type')))).map(({ contents }) => Buffer.from(contents).toString('base64')).sort();
}
/** In these a file has its other objects, and where each of them is. */
const OF_THE_FILE: unknown[] = ['ObjStm', 'XRef'].map((type) => PDFName.of(type));
