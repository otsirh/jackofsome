import { fileType, isOfficeType, isWordType, realType, type ToolManifest } from '@jackofsome/kit';
import { tools } from './registry.ts';

/** What the home page answers to the files dropped on it. */
export interface Answer {
  files: File[];
  /** The tools that can open them. If there is more than one, the person chooses. */
  tools: ToolManifest[];
  /** Why there is no tool. Of several files, the one that stands in the way is named. */
  problem?: { reason: 'word' | 'office' | 'image' | 'unsupported' | 'unsupportedTogether'; name?: string };
}

/** Finds the tools for these files by what the files really are, which is not always what they are called. */
export async function handOut(files: File[]): Promise<Answer> {
  const several = files.length > 1;
  const types = await Promise.all(files.map(realType));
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

/** The tools ask only for the name and the type. Where the name says nothing, they learn from the type what was found inside. */
function withType(file: File, type: string): File {
  const named = { name: file.name, type };
  return fileType(named) === fileType(file) ? file : new File([file], file.name, { type, lastModified: file.lastModified });
}

/** Which advice helps with a file that no tool opens, if any does. */
function advice(type: string): 'word' | 'office' | 'image' | null {
  if (isWordType(type)) return 'word';
  if (isOfficeType(type)) return 'office';
  return type.startsWith('image/') && !tools.some(({ accepts }) => accepts.includes(type)) ? 'image' : null;
}
