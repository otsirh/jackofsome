import { useLang, useMessages } from './i18n.ts';
import { messages } from './messages.ts';
import { setApart } from './Sentence.tsx';

/**
 * Puts the names of files into a sentence, the way the language lists them. Of many it says the first few, and how many more
 * files there are. What it gives is for `<Sentence>`.
 */
export function useNames(): (names: string[]) => string {
  const lang = useLang();
  const { others } = useMessages(messages);
  return (names) => new Intl.ListFormat(lang).format(shorten(names.map(setApart), others));
}

/** What to say of so many names. One that several files have is said once, and how many times it is there. */
export function shorten(names: string[], others: (count: number) => string): string[] {
  const times = new Map<string, number>();
  for (const name of names) times.set(name, (times.get(name) ?? 0) + 1);
  const said = [...times].slice(0, times.size > 5 ? 4 : 5);
  const left = names.length - said.reduce((sum, [, count]) => sum + count, 0);
  // At these spaces no line ends.
  return [...said.map(([name, count]) => (count > 1 ? `${name}\u00a0×\u00a0${count}` : name)), ...(left > 0 ? [others(left)] : [])];
}
