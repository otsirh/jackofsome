import {
  arrivalOf, FileError, fileType, isFolder, isOfficeType, isWordType, openFolder, realType, withType, type FileFailure, type ToolManifest,
} from '@jackofsome/kit';
import { tools } from './registry.ts';

/** What the home page answers to the files dropped on it. */
export interface Answer {
  files: File[];
  /** How many files that is, if several folders and files came together. */
  count?: number;
  /** The tools that can open them. If there is more than one, the person chooses. */
  tools: ToolManifest[];
  /** Why there is no tool. Of several files, the one that stands in the way is named. */
  problem?: { reason: 'word' | 'office' | 'image' | 'unsupported' | 'unsupportedTogether' | FileFailure; name?: string };
}

/** In place of its type, for a file that cannot be read any more. No tool takes it. */
const UNREADABLE = 'unreadable';

/**
 * A file, or where to get it from, if the system has opened the installed site with it. That could be written to as well,
 * but nothing here ever does: the file stays as it is.
 */
export type Given = File | Pick<FileSystemFileHandle, 'name' | 'getFile'>;

/**
 * Finds the tools for these files by what the files really are, which is not always what they are called. `onAlone` hears of
 * a file that has come alone before anybody looks into it: it may be long in coming, and nothing goes on without it.
 */
export async function handOut(given: readonly Given[], onAlone?: (file: File) => void): Promise<Answer> {
  const files: File[] = [];
  for (const one of given) {
    try {
      files.push(one instanceof File ? one : await one.getFile());
    } catch {
      return { files: [], tools: [], problem: { reason: 'unreadable', name: given.length > 1 ? one.name : undefined } };
    }
  }
  if (files.some(isFolder)) return handOutFolders(files);
  const several = files.length > 1;
  if (!several) onAlone?.(files[0]!);
  const types = await Promise.all(files.map((file) => (several ? typeOfOne(file) : realType(file)).catch(() => UNREADABLE)));
  const able = tools.filter(({ accepts, acceptsMany = [], atMost = Infinity }) => (
    several ? files.length <= atMost && types.every((type) => acceptsMany.includes(type)) : accepts.includes(types[0]!)
  ));
  if (able.length > 0) return { files: files.map((file, index) => withType(file, types[index]!)), tools: able };

  for (const [index, type] of types.entries()) {
    const reason = advice(type);
    if (reason) return { files, tools: [], problem: { reason, name: several ? files[index]!.name : undefined } };
  }
  return { files, tools: [], problem: { reason: several ? 'unsupportedTogether' : 'unsupported' } };
}

/**
 * What one of several files is. One that does not arrive goes by its name, if that says anything, or the others would have
 * to wait for it here. The tool tells which one it is, and goes on with the others.
 */
async function typeOfOne(file: File): Promise<string> {
  const claimed = fileType(file);
  const isHere = await arrivalOf(file).then(() => true, () => false);
  return isHere || claimed === '' ? realType(file) : claimed;
}

const EVERY_TYPE = tools.flatMap(({ accepts, acceptsMany = [] }) => [...accepts, ...acceptsMany]);

/** The same where folders are among the files, by what is in them. */
async function handOutFolders(dropped: File[]): Promise<Answer> {
  const contents: File[][] = [];
  for (const file of dropped) {
    try {
      contents.push(isFolder(file) ? (await openFolder(file, EVERY_TYPE)).files : [withType(file, await typeOfOne(file))]);
    } catch (error) {
      if (!(error instanceof FileError)) throw error;
      return { files: dropped, tools: [], problem: { reason: error.reason, name: dropped.length > 1 ? file.name : undefined } };
    }
  }
  // These get the folder as it is. They open it by themselves, and tell the person what they leave out.
  const able = tools.filter(({ acceptsMany = [], atMost }) => {
    const opened = contents.map((files) => files.filter((file) => acceptsMany.includes(fileType(file))).length);
    return !atMost && opened.every((count) => count > 0) && opened.reduce((sum, count) => sum + count) > 1;
  });
  if (able.length === 0) return handOut(contents.flat());
  return { files: dropped, count: dropped.length > 1 ? contents.flat().length : 1, tools: able };
}

/** Which advice helps with a file that no tool opens, if any does. */
function advice(type: string): 'word' | 'office' | 'image' | 'unreadable' | null {
  if (type === UNREADABLE) return 'unreadable';
  if (isWordType(type)) return 'word';
  if (isOfficeType(type)) return 'office';
  return type.startsWith('image/') && !tools.some(({ accepts }) => accepts.includes(type)) ? 'image' : null;
}
