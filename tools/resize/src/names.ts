import type { OutputType } from '@jackofsome/image';
import { baseName } from '@jackofsome/kit';

const EXTENSIONS: Record<OutputType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export const outputName = (name: string, type: OutputType) => `${baseName(name)}.${EXTENSIONS[type]}`;

/** Names for files that go into one folder: a repeated one gets a number, as a browser's downloads do. */
export function uniqueNames(names: string[]): string[] {
  // Without regard to case, as Windows and macOS compare them.
  const used = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf('.');
    const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let unique = name;
    for (let count = 2; used.has(unique.toLowerCase()); count++) unique = `${stem} (${count})${extension}`;
    used.add(unique.toLowerCase());
    return unique;
  });
}
