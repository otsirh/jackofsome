import type { ReactElement } from 'react';

/** What a component puts beside something of its own. A text is not among it: README, "Pages that the browser translates". */
export type Elements = ReactElement | '' | false | null | undefined | Elements[];

/**
 * Sets a name, a code or some other words of the person apart from the sentence that they go into, by two signs that nobody
 * sees. Then an Arabic name does not turn an English sentence around, and `<Sentence>` knows what is not to be translated.
 */
export const setApart = (words: string): string => `\u2068${words.replace(/[\u2066-\u2069]/g, '')}\u2069`;

/**
 * A sentence with names in it that were set apart. Many people let their browser translate every page, and whoever looks for
 * the file "договор.pdf" does not find it under "contract.pdf". Every part has an element of its own: README, "Pages that the
 * browser translates".
 */
export function Sentence({ children }: { children: string }) {
  // Whatever is in brackets comes along when a text is split, so every second part is a name.
  return children.split(/\u2068([^\u2069]*)\u2069/).map((part, index) =>
    part !== '' && (index % 2 === 1 ? <bdi key={index} translate="no">{part}</bdi> : <span key={index}>{part}</span>));
}
