/** A file that was there when it was chosen, 5000 bytes long. Reading it now comes to this, whichever part is asked for. */
export function chosen(name: string, read: () => Promise<ArrayBuffer>): File {
  const file = Object.assign(new File(['x'.repeat(5000)], name), { arrayBuffer: read });
  return Object.assign(file, { slice: (start: number, end: number) => ({ size: end - start, arrayBuffer: read }) });
}

/** One that has been moved away since, or deleted. */
export const gone = (name: string, error = 'NotFoundError') => chosen(name, () => Promise.reject(new DOMException('', error)));
