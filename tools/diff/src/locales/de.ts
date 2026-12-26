import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'Alte Version',
  right: 'Neue Version',
  placeholder: 'Text einfügen oder Datei hier ablegen',
  swap: 'Tauschen',
  ignoreCase: 'Groß- und Kleinschreibung ignorieren',
  ignoreSpaces: 'Leerzeichen ignorieren',
  split: 'Nebeneinander',
  unified: 'Eine Spalte',
  empty: 'Füge auf beiden Seiten Text ein, um die Unterschiede zu sehen.',
  identical: 'Die Texte sind genau gleich.',
  equivalent: 'Keine Unterschiede anzuzeigen. Die Texte unterscheiden sich nur in den Zeilenenden oder in dem, was du ignorierst.',
  none: 'Keine Unterschiede anzuzeigen.',
  inPieces: (letter: string, lines: string) => `Einige Buchstaben, zum Beispiel „${letter}“, sind in einer Version ein Zeichen und in der anderen mehrere (Zeilen in der neuen Version: ${lines}). Beim Lesen sind sie gleich, aber ein Programm kann sie unterscheiden.`,
  besides: 'Ansonsten unterscheiden sich die Texte nur in den Zeilenenden oder in dem, was du ignorierst.',
  tooDifferent: 'Die Texte sind zu groß und zu verschieden, um sie hier zu vergleichen. Probiere es mit einem kleineren Teil.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `${changed} ${changed === 1 ? 'Zeile' : 'Zeilen'} geändert`,
      added && `${added} hinzugefügt`,
      removed && `${removed} entfernt`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => (count === 1 ? `${count} weitere unveränderte Zeile anzeigen` : `${count} weitere unveränderte Zeilen anzeigen`),
  more: (count: number) => (count === 1 ? `${count} weitere Zeile anzeigen` : `${count} weitere Zeilen anzeigen`),
  unchanged: (count: number) => (count === 1 ? `${count} unveränderte Zeile` : `${count} unveränderte Zeilen`),
  missing: (count: number) => (count === 1 ? `${count} weitere Zeile wurde nicht gedruckt` : `${count} weitere Zeilen wurden nicht gedruckt`),
  kinds: { changed: 'Geändert', added: 'Hinzugefügt', removed: 'Entfernt' },
};

export default texts;
