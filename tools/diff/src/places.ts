/** The most places that are listed. Nobody would look up more of them by hand. */
const MOST = 10;

/** Line numbers for a sentence, as "1, 3–5". They are set apart, to stay in this order in an Arabic one too. */
export function places(lines: number[]): string {
  const stretches: { first: number; last: number }[] = [];
  for (const line of lines) {
    const stretch = stretches.at(-1);
    if (stretch?.last === line - 1) stretch.last = line;
    else stretches.push({ first: line, last: line });
  }
  const shown = stretches.slice(0, MOST).map(({ first, last }) => (first === last ? String(first) : `${first}–${last}`));
  return `\u2068${[...shown, ...(stretches.length > MOST ? ['…'] : [])].join(', ')}\u2069`;
}
