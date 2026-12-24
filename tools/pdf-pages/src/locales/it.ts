import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Trascina qui file PDF e foto',
  choose: 'Scegli file',
  local: 'I file restano nel tuo browser. Non vengono mai caricati.',
  opening: 'Apertura…',
  failures: {
    word: 'Questo è un file Word. Salvalo come PDF e aggiungilo di nuovo.',
    xfa: 'Solo Adobe Reader può aprire questo modulo. Stampalo da lì come PDF e aggiungi il nuovo file.',
    invalid: 'Non si può aprire come PDF. Potrebbe essere danneggiato o di un altro tipo.',
    image: 'Questo browser non può aprire l’immagine. Prova con JPG o PNG.',
  },
  add: 'Aggiungi file',
  selectAll: 'Seleziona tutto',
  selectNone: 'Deseleziona',
  selected: (count: number) => `Selezionate: ${count}`,
  rotate: 'Ruota',
  remove: 'Elimina',
  keep: 'Tieni selezionate',
  undo: 'Annulla',
  redo: 'Ripristina',
  download: 'Scarica PDF',
  saving: 'Salvataggio…',
  hint: 'Trascina le pagine per riordinarle. Sul telefono, tieni premuto e poi trascina.',
  empty: 'Non restano pagine.',
  page: (number: number) => `Pagina ${number}`,
  from: (name: string, page: number) => `${name}, p. ${page}`,
  earlier: 'Sposta prima',
  later: 'Sposta dopo',
  dragging: (count: number) => (count === 1 ? '1 pagina' : `${count} pagine`),
  digitallySigned: 'Uno dei file ha una firma digitale. Resta visibile nel nuovo file, ma non è più valida.',
  unlocked: 'Il file scaricato non avrà password. Fai attenzione a chi lo mandi.',
  saveFailed: 'Impossibile salvare il file. Le tue pagine sono ancora qui.',
  sourceFailed: (name: string) => `${name} è danneggiato e non può essere incluso. Rimuovi le sue pagine e riprova.`,
  unsaved: 'Non hai scaricato le tue pagine. Vuoi eliminarle?',
};

export default texts;
