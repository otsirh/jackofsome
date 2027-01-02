import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'Copia',
  copied: 'Copiato',
  copyFailed: 'Errore',
  undone: 'Annullato.',
  redone: 'Ripristinato.',
  openFile: 'Apri file',
  opening: 'Apertura…',
  clear: 'Cancella',
  earlier: 'Il tuo testo precedente non è andato perso.',
  bringBack: 'Recuperalo',
  onlyPart: (file: string) => `Questo testo è troppo grande per modificarlo qui${file && ` (${file})`}. Il riquadro ne mostra solo una parte, ma tutto il resto della pagina usa il testo intero.`,
  show: 'Mostra',
  close: 'Chiudi',
  notText: 'Questo non è un file di testo.',
  notOpened: 'Questo browser non è riuscito ad aprire il file. Ricarica la pagina e riprova. Se non basta, aggiorna il browser o usane un altro.',
  saveFirst: 'Se stai lavorando a qualcosa, salvalo prima di ricaricare.',
  outdated: 'Il file è stato creato senza le tue ultime modifiche. Scaricalo di nuovo.',
  onlyTaken: (names: string, count: number) =>
    `Qui si ${count > 1 ? 'possono aprire solo due file' : 'può aprire solo un file'} alla volta. Tutto tranne ${names} è stato lasciato fuori.`,
  others: (count: number) => `altri ${count}`,
  fileFailures: {
    folder: 'Questa è una cartella. Aprila e trascina il file che ti serve.',
    noRoom: 'Questo file è troppo grande per questo browser. Prova con un altro browser o con un file più piccolo.',
    nothing: 'In questa cartella non c’è niente che si possa aprire qui.',
    tooMany: 'In questa cartella e nelle sue sottocartelle ci sono troppi file. Trascinane una più piccola, o solo i file che ti servono.',
    unreadable: 'Non è stato possibile leggere il file. Forse è stato spostato, eliminato o modificato dopo la scelta. Sceglilo di nuovo.',
  },
  late: (count: number) => (count > 1
    ? 'I file non sono ancora arrivati. Forse stanno ancora arrivando dal cloud o da un altro computer. Continueremo appena arrivano.'
    : 'Il file non è ancora arrivato. Forse sta ancora arrivando dal cloud o da un altro computer. Continueremo appena arriva.'),
  fileList: {
    download: 'Scarica',
    downloadAll: 'Scarica tutto',
    share: 'Condividi',
    // The mark says where this word may be parted: it can be wider than the button that it is on.
    packing: 'Prepa\u00adrazione…',
    packingFailed: 'Non è stato possibile riunire i file. Scaricali uno alla volta.',
    remove: 'Rimuovi',
    waiting: 'In attesa…',
    before: 'Questo è stato fatto con le impostazioni precedenti.',
    now: 'ora',
    becomes: (before, after) => `${before}, ora ${after}`,
  },
  characters: {
    tab: 'tabulazione',
    noBreak: (code: string) => `spazio unificatore (${code})`,
    space: (code: string) => `spazio speciale (${code})`,
    unseen: (code: string) => `carattere invisibile (${code})`,
    other: (code: string) => `carattere speciale (${code})`,
    wide: 'forma larga',
    narrow: 'forma stretta',
  },
};

export default texts;
