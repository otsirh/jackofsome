import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Incolla uno screenshot con ⌘V o Ctrl+V, o trascina qui un’immagine',
  choose: 'Scegli un’immagine',
  paste: 'Incolla',
  local: 'L’immagine resta nel tuo browser. Non viene mai caricata.',
  openFailed: 'Questo browser non può aprire l’immagine. Prova con PNG o JPG.',
  nothingToPaste: 'Non c’è nessuna immagine copiata o il browser non consente di accedervi. Prova con ⌘V o Ctrl+V.',
  tools: {
    select: 'Seleziona', arrow: 'Freccia', box: 'Riquadro', ellipse: 'Cerchio', marker: 'Evidenzia',
    pen: 'Penna', text: 'Testo', step: 'Numero', hide: 'Nascondi', crop: 'Ritaglia',
  },
  hints: {
    select: 'Fai clic su un elemento per spostarlo o modificarlo.',
    arrow: 'Trascina verso ciò che vuoi indicare.',
    box: 'Trascina intorno a una parte dell’immagine.',
    ellipse: 'Trascina intorno a una parte dell’immagine.',
    marker: 'Trascina su ciò che vuoi evidenziare.',
    pen: 'Disegna liberamente.',
    text: 'Fai clic dove vuoi scrivere.',
    step: 'Fai clic per inserire il numero successivo.',
    hide: 'Trascina su ciò che non si deve vedere. Viene coperto del tutto e non si può recuperare dall’immagine finale.',
    crop: 'Trascina intorno alla parte da tenere.',
  },
  colors: { red: 'Rosso', yellow: 'Giallo', green: 'Verde', blue: 'Blu', black: 'Nero', white: 'Bianco' },
  sizes: ['Sottile', 'Medio', 'Spesso'],
  undo: 'Annulla',
  redo: 'Ripristina',
  remove: 'Elimina',
  uncrop: 'Ripristina l’immagine intera',
  other: 'Altra immagine',
  copy: 'Copia',
  copied: 'Copiato',
  copyFailed: 'Il browser non ha consentito la copia. Scarica invece l’immagine.',
  download: 'Scarica',
  downloadFailed: 'Impossibile salvare l’immagine. Le tue modifiche sono ancora qui. Prova a ritagliare una parte più piccola.',
  tooLarge: 'Questa immagine è troppo grande per questo browser. Le tue modifiche sono ancora qui. Prova a ritagliare una parte più piccola.',
  capped: 'Questo browser non ha spazio per un’immagine così grande, quindi è stata rimpicciolita.',
  unsaved: 'Hai modifiche non copiate né scaricate. Vuoi eliminarle?',
  canvas: 'Immagine con annotazioni',
};

export default texts;
