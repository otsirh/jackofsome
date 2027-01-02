const texts = {

  left: 'Old version',
  right: 'New version',
  placeholder: 'Paste text or drop a file here',
  swap: 'Swap',
  swapped: 'Swapped.',
  ignoreCase: 'Ignore upper and lower case',
  ignoreSpaces: 'Ignore spaces',
  split: 'Side by side',
  unified: 'One column',
  empty: 'Put text on both sides to see the differences.',
  identical: 'The texts are exactly the same.',
  filesDiffer: 'The texts are exactly the same, but the files are not.',
  equivalent: 'No differences to show. The texts differ only in line endings or in what you chose to ignore.',
  none: 'No differences to show.',
  inPieces: (letter: string, lines: string) => `Some letters, such as “${letter}”, are stored differently in the two versions (lines in the new version: ${lines}). To a reader they are the same, but a program can tell them apart.`,
  besides: 'Apart from that, the texts differ only in line endings or in what you chose to ignore.',
  lineEnds: (lines: string) => `The line endings differ too (lines in the new version: ${lines}).`,
  mark: (isNew: boolean) => `Only the ${isNew ? 'new' : 'old'} version starts with a byte order mark (BOM). It tells programs how to read the file, and nobody sees it in the text. Some programs need it, and others fail because of it.`,
  encodings: (older: string, newer: string) => `The files are in different encodings: the old version was read as ${older}, and the new one as ${newer}. A program that takes one for the other shows wrong letters.`,
  tooDifferent: 'The texts are too large and too different to compare here. Try a smaller part of them.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `${changed} ${changed === 1 ? 'line' : 'lines'} changed`,
      added && `${added} added`,
      removed && `${removed} removed`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => `Show ${count} more unchanged ${count === 1 ? 'line' : 'lines'}`,
  more: (count: number) => `Show ${count} more ${count === 1 ? 'line' : 'lines'}`,
  unchanged: (count: number) => `${count} unchanged ${count === 1 ? 'line' : 'lines'}`,
  missing: (count: number) => `${count} more ${count === 1 ? 'line is' : 'lines are'} not printed`,
  kinds: { changed: 'Changed', added: 'Added', removed: 'Removed' },
};

export type Texts = typeof texts;
export default texts;
