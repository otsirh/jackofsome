import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'Trascina un file ed è fatta',
  lead: 'Niente da installare, nessun account, nessun pagamento. I file vengono elaborati nel tuo browser e non vengono mai caricati.',
  drop: 'Trascina qui i file',
  choose: 'Scegli file',
  word: 'I file Word non si possono ancora aprire qui. Apri il file in Word, Pages o Google Docs, salvalo come PDF e trascinalo di nuovo.',
  office: 'Non c’è ancora uno strumento per questo tipo di file. Aprilo nel programma con cui è stato creato, salvalo come PDF e trascinalo di nuovo.',
  image: 'Non c’è ancora uno strumento per questo tipo di immagine. Aprila in un altro programma, salvala come PDF, JPG o PNG e trascinala di nuovo.',
  unsupported: 'Non c’è ancora uno strumento per questo tipo di file.',
  unsupportedTogether: 'Nessuno strumento può aprire questi file insieme. Provali uno alla volta.',
  which: (name: string, count: number) => (count > 1 ? `Cosa facciamo con questi ${count} file?` : `Cosa facciamo con ${name}?`),
  leftOut: (names: string, count: number) =>
    `Questo strumento non può aprire ${names}, quindi ${count > 1 ? 'sono stati lasciati' : 'è stato lasciato'} fuori.`,
  tools: 'Strumenti',
  loading: 'Caricamento…',
  notFound: 'Questa pagina non esiste.',
  home: 'Torna all’inizio',
  notYet: 'La lingua non è ancora cambiata.',
  saveFirst: 'Se stai lavorando a qualcosa, salvalo prima di ricaricare.',
  insideApp: 'Questa pagina è aperta dentro un’altra app, e da qui i file potrebbero non essere salvati. Aprila nel tuo browser:',
  copyAddress: 'Copia indirizzo',
  ready: (name: string) => `${name} è pronto.`,
  noRoom: 'Non è stato possibile salvare il file, perché il browser non ha spazio per contenerlo. In una finestra in incognito ce n’è poco. Chiudi le altre schede di quella finestra e riprova, oppure apri il sito in una finestra normale.',
  licenses: 'Licenze open source',
};

export default texts;
