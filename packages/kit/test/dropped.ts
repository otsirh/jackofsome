import { filesOf } from '../src/reading.ts';

/** What is on a disk: a file with what it says, a folder with what is in it, or null for one that may not be opened. */
export type Content = string | null | { [name: string]: Content };

/** How often a folder was asked for more. */
export const asked = { times: 0 };

/** What the browsers give for a file or a folder that was dropped. They answer later, and Chromium with a hundred at a time. */
export function entry(name: string, content: Content): FileSystemEntry {
  if (typeof content === 'string') {
    const file = (done: FileCallback) => queueMicrotask(() => done(new File([content], name)));
    return { name, isFile: true, isDirectory: false, file } as FileSystemFileEntry;
  }
  const createReader = () => {
    const left = Object.entries(content ?? {}).map(([name, content]) => entry(name, content));
    const readEntries = (done: FileSystemEntriesCallback, fail: ErrorCallback) => queueMicrotask(() => {
      asked.times++;
      if (content) done(left.splice(0, 100));
      else fail(new DOMException('', 'NotReadableError'));
    });
    return { readEntries };
  };
  return { name, isFile: false, isDirectory: true, createReader } as unknown as FileSystemDirectoryEntry;
}

/** The file that stands for a folder. It has a size in Chromium and none in the others, and none of them can read it. */
function standIn(name: string, type: string): File {
  const arrayBuffer = () => Promise.reject(new DOMException('', 'NotFoundError'));
  return Object.assign(new File(['x'.repeat(64)], name, { type }), { arrayBuffer, slice: () => ({ arrayBuffer }) });
}

/** The files that the page gets when these are dropped together. */
export function dropped(contents: { [name: string]: Content }, type = ''): File[] {
  const files = Object.entries(contents).map(([name, content]) => (typeof content === 'string' ? new File([content], name, { type }) : standIn(name, type)));
  const items = Object.entries(contents).map(([name, content]) => ({ kind: 'file', webkitGetAsEntry: () => entry(name, content) }));
  return filesOf({ files, items } as unknown as DataTransfer);
}

/** Files of these names, with nothing in them. */
export const empty = (names: string[]) => Object.fromEntries(names.map((name) => [name, '']));
