import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'Versione precedente',
  right: 'Nuova versione',
  placeholder: 'Incolla del testo o trascina qui un file',
  swap: 'Inverti',
  swapped: 'Invertiti.',
  ignoreCase: 'Ignora maiuscole e minuscole',
  ignoreSpaces: 'Ignora gli spazi',
  split: 'Affiancate',
  unified: 'Una colonna',
  empty: 'Inserisci del testo da entrambe le parti per vedere le differenze.',
  identical: 'I testi sono identici.',
  filesDiffer: 'I testi sono identici, ma i file no.',
  equivalent: 'Nessuna differenza da mostrare. I testi differiscono solo nei caratteri di fine riga o in ciò che hai scelto di ignorare.',
  none: 'Nessuna differenza da mostrare.',
  inPieces: (letter: string, lines: string) => `Alcune lettere, come “${letter}”, sono salvate in modo diverso nelle due versioni (righe della nuova versione: ${lines}). Per chi legge sono uguali, ma un programma può distinguerle.`,
  besides: 'Per il resto, i testi differiscono solo nei caratteri di fine riga o in ciò che hai scelto di ignorare.',
  lineEnds: (lines: string) => `Anche i caratteri di fine riga sono diversi (righe della nuova versione: ${lines}).`,
  mark: (isNew: boolean) => `Solo la ${isNew ? 'nuova versione' : 'versione precedente'} inizia con un indicatore dell’ordine dei byte (BOM). Dice ai programmi come leggere il file e nel testo non si vede. Alcuni programmi ne hanno bisogno, ad altri causa errori.`,
  encodings: (older: string, newer: string) => `I file hanno codifiche diverse: la versione precedente è stata letta come ${older}, la nuova come ${newer}. Un programma che scambia l’una per l’altra mostra lettere sbagliate.`,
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
