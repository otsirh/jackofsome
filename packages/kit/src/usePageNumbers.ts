import { useLang } from './i18n.ts';

/**
 * Puts pages into a sentence by their numbers, the way the language lists things, and says how many they are: of one page most
 * languages speak otherwise than of several. The pages are counted from 0, as in a file.
 */
export function usePageNumbers(): (pages: readonly number[]) => [pages: string, count: number] {
  const lang = useLang();
  return (pages) => {
    const runs = inRuns(pages);
    return [new Intl.ListFormat(lang).format(runs), new Set(pages).size];
  };
}

/** The numbers, as people count. Of three or more in a row only the first and the last are said: it can be every page of a long book. */
export function inRuns(pages: readonly number[]): string[] {
  const runs: [first: number, last: number][] = [];
  for (const page of [...new Set(pages)].sort((one, other) => one - other)) {
    const last = runs.at(-1);
    if (last && page === last[1] + 1) last[1] = page;
    else runs.push([page, page]);
  }
  return runs.flatMap(([first, last]) => {
    if (last - first > 1) return `${first + 1}–${last + 1}`;
    return first === last ? `${first + 1}` : [`${first + 1}`, `${last + 1}`];
  });
}
