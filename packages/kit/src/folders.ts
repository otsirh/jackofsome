import { baseName, fileType, realType, withType } from './files.ts';
import { FileError, folderOf, isPackage } from './reading.ts';

/**
 * How many files and folders are looked at before it is too much. It is the wrong folder then, the whole disk perhaps, and
 * the person should hear of it after a moment.
 */
const MOST = 5000;

/** What a system keeps in a folder for itself. On a Mac and on Linux, so is everything whose name begins with a dot. */
const HIDDEN = /^(\.|(Thumbs\.db|desktop\.ini|Icon\r|\$RECYCLE\.BIN|System Volume Information|@eaDir|__MACOSX)$)/i;

const byName = new Intl.Collator(undefined, { numeric: true });

/**
 * The files of these types in a folder and in the folders in it, in the order in which a person finds them there, and the
 * names of all else: whoever drops a folder of contracts should hear that one of them was left out.
 */
export async function openFolder(folder: File, types: string[]): Promise<{ files: File[]; leftOut: string[] }> {
  const files: File[] = [];
  const leftOut: string[] = [];
  for (const found of await contentsOf(folderOf(folder)!, { seen: 0 })) {
    if (found instanceof File && types.includes(fileType(found))) files.push(found);
    else leftOut.push(found instanceof File ? found.name : found);
  }
  if (files.length === 0) throw new FileError('nothing');
  return { files, leftOut };
}

/** All that a person sees in a folder. What cannot be opened is there by its name alone. */
async function contentsOf(folder: FileSystemDirectoryEntry, counter: { seen: number }): Promise<(File | string)[]> {
  const entries = await entriesOf(folder, counter).catch((error: unknown) => {
    if (error instanceof FileError) throw error;
    return null;
  });
  if (!entries) return [folder.name];
  const visible = entries.filter(({ name }) => !HIDDEN.test(name)).sort((one, other) => byName.compare(one.name, other.name));
  const contents = await Promise.all(visible.map((entry) => {
    if (entry.isDirectory) return isPackage(entry.name) ? entry.name : contentsOf(entry as FileSystemDirectoryEntry, counter);
    return fileOf(entry as FileSystemFileEntry).catch(() => entry.name);
  }));
  return contents.flat();
}

async function entriesOf(folder: FileSystemDirectoryEntry, counter: { seen: number }): Promise<FileSystemEntry[]> {
  const reader = folder.createReader();
  const entries: FileSystemEntry[] = [];
  while (true) {
    const next = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    // Chromium gives a hundred at a time, and only an empty answer means that there are no more.
    if (next.length === 0) return entries;
    counter.seen += next.length;
    if (counter.seen > MOST) throw new FileError('tooMany');
    entries.push(...next);
  }
}

/** The file with its type. Only one whose name says nothing is looked into: to read how a film begins, all of it may have to come from iCloud first. */
async function fileOf(entry: FileSystemFileEntry): Promise<File> {
  const file = await new Promise<File>((resolve, reject) => entry.file(resolve, reject));
  return baseName(file.name) === file.name ? withType(file, await realType(file)) : file;
}
