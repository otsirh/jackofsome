import { PDFArray, PDFDict, PDFInvalidObject, PDFRef, PDFStream, type PDFContext, type PDFObject } from '@cantoo/pdf-lib';
import { asBytes, asText } from './bytes.ts';

/** A reference as it is written in a file: two numbers and an R. */
const WRITTEN = /(?<!\d)(\d+)\s+(\d+)\s+R/g;

const refFrom = (number: string, generation: string) => PDFRef.of(Number(number), Number(generation));

/** What an object that nobody could read points to, as far as its bytes say. */
export const namedIn = (object: PDFInvalidObject): PDFRef[] => Array.from(asText(bytesOf(object)).matchAll(WRITTEN), ([, ...ref]) => refFrom(...ref as [string, string]));

function bytesOf(object: PDFInvalidObject): Uint8Array {
  const bytes = new Uint8Array(object.sizeInBytes());
  object.copyBytesInto(bytes, 0);
  return bytes;
}

/** So many more numbers than objects are nothing unusual even in a small file. */
const FEW = 50;

/**
 * Sees to the numbers of a document that is about to be written. `named` is all that anything in it points to, there or not.
 * It gives back a function that undoes everything, because whoever works on the document may know something in it by its
 * number. If the objects get other ones for the file, it also tells which.
 *
 * They may have come with any numbers. A page that was taken out of a book can have the ones that it had there, and a
 * damaged file may point to something that is not in it, with a number far above all others. Whatever is new would be counted
 * from there on. But there are programs that go by the size of a file to tell which numbers can be in it. To them everything
 * with a higher one is lost, and a page like that does not get printed on Linux. So if most of the numbers are of nothing, the
 * objects are counted from one.
 */
export function setNumbers(context: PDFContext, named: ReadonlySet<PDFRef>, isPacked: boolean): { undo: () => void; moved: ReadonlyMap<string, number> | null } {
  const { trailerInfo, largestObjectNumber } = context;
  const objects = context.enumerateIndirectObjects();
  const there = objects.map(([ref]) => ref);
  const all = new Set([...there, ...named]);
  // If attached files stay locked, the key of each goes by its number.
  const anew = highest(all) > 2 * all.size + FEW && !trailerInfo.Encrypt ? countFromOne(context, objects) : null;
  // One more than this is what the file says of its size. In one that is packed something new comes after it, and has to get a
  // number that nothing else has, be it only the one of something missing.
  const last = anew ? (isPacked ? anew.now.size : objects.length) : highest(isPacked ? all : there);
  context.largestObjectNumber = last;
  return {
    moved: anew && new Map(Array.from(anew.now, ([ref, { objectNumber }]) => [String(ref), objectNumber])),
    undo: () => {
      const taken = context.largestObjectNumber - last;
      for (let number = last + 1; number <= last + taken; number++) context.delete(PDFRef.of(number));
      anew?.undo();
      // pdf-lib still takes off again what it has taken for itself.
      context.largestObjectNumber = largestObjectNumber + taken;
    },
  };
}

function highest(refs: Iterable<PDFRef>): number {
  let most = 0;
  for (const { objectNumber } of refs) most = Math.max(most, objectNumber);
  return most;
}

/** Counts the objects from one and leaves no number out. What is missing stays so, and its numbers come after all others. */
function countFromOne(context: PDFContext, objects: [PDFRef, PDFObject][]): { now: ReadonlyMap<PDFRef, PDFRef>; undo: () => void } {
  const { trailerInfo } = context;
  const holders = holdersIn([...Object.values(trailerInfo), ...objects.map(([, object]) => object)]);
  const now = new Map<PDFRef, PDFRef>();
  const next = (ref: PDFRef): PDFRef => {
    if (!now.has(ref)) now.set(ref, PDFRef.of(now.size + 1));
    return now.get(ref)!;
  };
  const point = (to: (ref: PDFRef) => PDFRef) => {
    for (const holder of holders) {
      const entries: Iterable<[key: never, part: PDFObject]> = (holder instanceof PDFDict ? holder.entries() : holder.asArray().entries()) as never;
      for (const [key, part] of entries) if (part instanceof PDFRef) holder.set(key, to(part));
    }
  };
  const put = (entries: [PDFRef, PDFObject][]) => {
    for (const [ref] of context.enumerateIndirectObjects()) context.delete(ref);
    for (const [ref, object] of entries) context.assign(ref, object);
  };

  for (const [ref] of objects) next(ref);
  point(next);
  put(objects.map(([ref, object]) => {
    if (!(object instanceof PDFInvalidObject)) return [next(ref), object];
    return [next(ref), PDFInvalidObject.of(asBytes(asText(bytesOf(object)).replace(WRITTEN, (_, ...written: string[]) => `${next(refFrom(written[0]!, written[1]!))}`)))];
  }));
  context.trailerInfo = Object.fromEntries(Object.entries(trailerInfo).map(([key, value]) => [key, value instanceof PDFRef ? next(value) : value]));
  return {
    now,
    undo: () => {
      const before = new Map(Array.from(now, ([ref, number]) => [number, ref]));
      point((number) => before.get(number)!);
      put(objects);
      context.trailerInfo = trailerInfo;
    },
  };
}

/** All that these are made of and that can point to something, each once. */
function holdersIn(objects: (PDFObject | undefined)[]): Set<PDFDict | PDFArray> {
  const holders = new Set<PDFDict | PDFArray>();
  const open = [...objects];
  while (open.length > 0) {
    const object = open.pop();
    const holder = object instanceof PDFStream ? object.dict : object;
    if (!(holder instanceof PDFDict || holder instanceof PDFArray) || holders.has(holder)) continue;
    holders.add(holder);
    for (const part of holder instanceof PDFDict ? holder.values() : holder.asArray()) open.push(part);
  }
  return holders;
}
