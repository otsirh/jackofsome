const texts = {

  left: 'Old version',
  right: 'New version',
  placeholder: 'Paste text or drop a file here',
  swap: 'Swap',
  ignoreCase: 'Ignore upper and lower case',
  ignoreSpaces: 'Ignore spaces',
  split: 'Side by side',
  unified: 'One column',
  empty: 'Put text on both sides to see the differences.',
  identical: 'The texts are exactly the same.',
  equivalent: 'No differences to show. The texts differ only in line endings or in what you chose to ignore.',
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
