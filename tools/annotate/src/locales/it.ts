import type { Texts } from './en.ts';

const move = 'Per spostare usa i tasti freccia, con Maiusc a passi più grandi.';
const leave = 'Canc elimina ed Esc riporta agli strumenti.';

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
  twoFingers: 'Con due dita sposti l’immagine.',

  opposite: {
    click: 'Ora fai clic sull’angolo opposto. Esc annulla.',
    tap: 'Ora tocca l’angolo opposto.',
  },
  target: {
    click: 'Ora fai clic su ciò che la freccia deve indicare. Esc annulla.',
    tap: 'Ora tocca ciò che la freccia deve indicare.',
  },

  keys: {
    put: 'Senza mouse: premi Invio e comparirà al centro.',
    crop: 'Senza mouse: premi Invio e al centro comparirà una cornice.',
    select: 'Senza mouse: raggiungilo con il tasto Tab.',
    pen: 'Per disegnare serve un mouse, un dito o una penna.',
    typing: 'Premi Esc quando hai finito.',
    arrow: `${move} Con Tab raggiungi le due estremità. ${leave}`,
    area: `${move} Con Tab raggiungi gli angoli. ${leave}`,
    text: `Invio apre il testo. ${move} ${leave}`,
    other: `${move} ${leave}`,
    frame: `${move} Con Tab raggiungi gli angoli. Invio ritaglia l’immagine ed Esc la lascia com’è.`,
    handle: move,
  },
  names: { marker: 'Evidenziazione', pen: 'Tratto di penna', step: (n: number) => `Numero ${n}`, hide: 'Parte nascosta', frame: 'Parte da tenere' },
  ends: ['Inizio', 'Punta'],
  corners: ['Angolo in alto a sinistra', 'Angolo in alto a destra', 'Angolo in basso a destra', 'Angolo in basso a sinistra'],
  removed: 'Eliminato.',
  cropped: 'L’immagine è ritagliata.',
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
  tooLong: 'Il testo è troppo lungo per l’immagine e la parte finale mancherà. Accorcialo.',
  unsaved: 'Hai modifiche non copiate né scaricate. Vuoi eliminarle?',
  canvas: 'Immagine con annotazioni',
};

export default texts;
