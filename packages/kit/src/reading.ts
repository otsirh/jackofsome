/** Why nothing comes of a file, whatever tool it is given to. `kitMessages` has a sentence for each. */
export type FileFailure = 'folder' | 'noRoom' | 'nothing' | 'tooMany' | 'unreadable';

export class FileError extends Error {
  constructor(readonly reason: FileFailure, options?: ErrorOptions) {
    super(reason, options);
  }
}

/** A document that is a folder on the disk, see `isPackage()`. Most browsers do not read it, and neither they nor the file are to blame. */
export class PackageError extends Error {}

/** Up to this size, every browser of a computer that is not short of memory has room for a file. */
const MUCH = 200_000_000;

/**
 * What to tell of an error that has come of the work on so many bytes, and that says nothing by itself: a browser has other
 * words for it each time. With a large file it is most likely its size. Chrome, for one, takes no file of 2 GB and more.
 */
export const orNoRoom = (error: unknown, size: number): unknown => (size > MUCH ? new FileError('noRoom', { cause: error }) : error);

const folders = new WeakMap<Blob, FileSystemDirectoryEntry>();

/** The folder that a file stands for. Undefined for a file that is one. */
export const folderOf = (file: Blob) => folders.get(file);
export const isFolder = (file: Blob) => folders.has(file);

/**
 * Documents, programs and collections of photos that are folders on the disk. A Mac shows each of them as a single file, so
 * nobody expects to find what is in them: the preview of a document, or thousands of thumbnails.
 */
export const isPackage = (name: string) => /\.(app|key|numbers|pages|photoslibrary|rtfd)$/i.test(name);

/**
 * The files that were dropped or pasted. A folder comes as a file too, one that nothing can be read from, and the browser
 * says which one that is only as long as the event lasts. So it is asked here, and from then on `isFolder` knows it.
 */
export function filesOf(data: DataTransfer | null): File[] {
  const files = [...(data?.files ?? [])];
  const items = [...(data?.items ?? [])].filter(({ kind }) => kind === 'file');
  for (const [index, file] of files.entries()) {
    const entry = items[index]?.webkitGetAsEntry?.();
    // Safari makes a ZIP of a package, and says all the same that it is a folder.
    if (entry?.isDirectory && !isPackage(file.name) && file.type !== 'application/zip') folders.set(file, entry as FileSystemDirectoryEntry);
  }
  return files;
}

/**
 * All that is in a file, or as much of its beginning as is asked for. Every file is read through here, because the page has
 * only been told where it is: by now it may have been moved, or be on a stick that is out. That is `unreadable`, and such a
 * file is not called damaged. A browser that is asked for a picture does not tell the two apart.
 */
export async function readBytes(file: Blob, length = file.size): Promise<Uint8Array<ArrayBuffer>> {
  if (isFolder(file)) throw new FileError('folder');
  const read = async (start: number, end: number) => {
    // The whole file is never asked for as a part. In Chrome one that is gone may have a size of 0, and then a part of it is
    // read without an error.
    const part = start > 0 || end < file.size ? file.slice(start, end) : file;
    const bytes = new Uint8Array(await part.arrayBuffer());
    // Firefox gives what it still finds, and does not say that there was more. Of a file of 4 GB and more it gives a part too.
    if (bytes.length < end - start) throw new FileError('unreadable');
    return bytes;
  };
  const end = Math.min(length, file.size);
  try {
    return await read(0, end);
  } catch (error) {
    if (file instanceof File && isPackage(file.name)) throw new PackageError('package', { cause: error });
    // One that the page has no room for is still where it was, up to its last byte.
    const isThere = await read(Math.max(0, end - 1), Math.max(1, end)).then(() => true, () => false);
    throw isThere ? orNoRoom(error, end) : new FileError('unreadable', { cause: error });
  }
}
