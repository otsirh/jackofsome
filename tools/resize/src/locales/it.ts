import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Trascina qui le immagini',
  choose: 'Scegli immagini',
  local: 'Le immagini restano nel tuo browser. Non vengono mai caricate.',
  format: 'Formato',
  maxBytes: 'File fino a',
  maxSide: 'Lato lungo fino a',
  pixels: 'px',
  unreadable: (example: string) => `Questa dimensione non si capisce. Scrivila così: ${example}.`,
  add: 'Aggiungi immagini',
  download: 'Scarica',
  downloadAll: 'Scarica tutto',
  packing: 'Preparazione…',
  remove: 'Rimuovi',
  waiting: 'In attesa…',
  working: 'In corso…',
  failures: {
    open: 'Questo browser non riesce ad aprire questa immagine.',
    tooLarge: 'Questa immagine è troppo grande per questo browser. Imposta un limite più basso per il lato lungo.',
    packing: 'Non è stato possibile riunire i file. Scaricali uno alla volta.',
  },
  before: 'Questo è stato fatto con le impostazioni precedenti.',
  capped: 'Questo browser non ha spazio per un’immagine così grande, quindi è stata rimpicciolita.',
  still: 'Un’animazione diventa un’immagine fissa.',
  clean: 'I nuovi file non conservano nulla della fotocamera, per esempio il luogo dello scatto.',
};

export default texts;
