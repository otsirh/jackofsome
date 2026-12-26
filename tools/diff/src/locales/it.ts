import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'Versione precedente',
  right: 'Nuova versione',
  placeholder: 'Incolla del testo o trascina qui un file',
  swap: 'Inverti',
  ignoreCase: 'Ignora maiuscole e minuscole',
  ignoreSpaces: 'Ignora gli spazi',
  split: 'Affiancate',
  unified: 'Una colonna',
  empty: 'Inserisci del testo da entrambe le parti per vedere le differenze.',
  identical: 'I testi sono identici.',
  equivalent: 'Nessuna differenza da mostrare. I testi differiscono solo nelle interruzioni di riga o in ciò che hai scelto di ignorare.',
  none: 'Nessuna differenza da mostrare.',
  inPieces: (letter: string, lines: string) => `Alcune lettere, come “${letter}”, sono un solo carattere in una versione e più caratteri nell’altra (righe della nuova versione: ${lines}). Per chi legge sono uguali, ma un programma può distinguerle.`,
  besides: 'Per il resto, i testi differiscono solo nelle interruzioni di riga o in ciò che hai scelto di ignorare.',
  tooDifferent: 'I testi sono troppo grandi e diversi per confrontarli qui. Prova con una parte più piccola.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `${changed} ${changed === 1 ? 'riga modificata' : 'righe modificate'}`,
      added && `${added} ${added === 1 ? 'aggiunta' : 'aggiunte'}`,
      removed && `${removed} ${removed === 1 ? 'rimossa' : 'rimosse'}`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => (count === 1 ? `Mostra ancora ${count} riga invariata` : `Mostra altre ${count} righe invariate`),
  more: (count: number) => (count === 1 ? `Mostra ancora ${count} riga` : `Mostra altre ${count} righe`),
  unchanged: (count: number) => (count === 1 ? `${count} riga invariata` : `${count} righe invariate`),
  missing: (count: number) => (count === 1 ? `${count} altra riga non è stata stampata` : `Altre ${count} righe non sono state stampate`),
  kinds: { changed: 'Modificata', added: 'Aggiunta', removed: 'Rimossa' },
};

export default texts;
