/** Of files in which the objects do not have the numbers that they have in the document: which ones they have there. See `setNumbers`. */
const moved = new WeakMap<Uint8Array, ReadonlyMap<string, number>>();

/** The names are such as pdf-lib writes them: "12 0 R". */
export const noteMoved = (file: Uint8Array, numbers: ReadonlyMap<string, number>): void => void moved.set(file, numbers);

/** Which object it is in the file that `save` has written, if it was this one in the document. Nearly always it is the same. */
export function refIn(file: Uint8Array, { num, gen }: { num: number; gen: number }): { num: number; gen: number } {
  const now = moved.get(file)?.get(`${num} ${gen} R`);
  return now === undefined ? { num, gen } : { num: now, gen: 0 };
}
