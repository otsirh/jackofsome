/** Why nothing comes of a file, whatever tool it is given to. `kitMessages` has a sentence for each. */
export type FileFailure = 'folder' | 'nothing' | 'tooMany';

export class FileError extends Error {
  constructor(readonly reason: FileFailure, options?: ErrorOptions) {
    super(reason, options);
  }
}

/** A document that is a folder on the disk, see `isPackage()`. Most browsers do not read it, and neither they nor the file are to blame. */
export class PackageError extends Error {}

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

/** All that is in a file. */
export async function readBytes(file: Blob): Promise<Uint8Array<ArrayBuffer>> {
  if (isFolder(file)) throw new FileError('folder');
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch (error) {
    throw file instanceof File && isPackage(file.name) ? new PackageError('package', { cause: error }) : error;
  }
}
