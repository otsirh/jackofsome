import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Trascina qui file PDF e foto',
  choose: 'Scegli file',
  local: 'I file restano nel tuo browser. Non vengono mai caricati.',
  opening: 'Apertura…',
  goOnWithout: () => 'Continua senza',
  failures: {
    word: 'Questo è un file Word. Salvalo come PDF e aggiungilo di nuovo.',
    xfa: 'Solo Adobe Reader può aprire questo modulo. Stampalo da lì come PDF e aggiungi il nuovo file.',
    'no-pages': 'In questo PDF non sono state trovate pagine. Crealo di nuovo o fattene mandare un altro.',
    invalid: 'Non si può aprire come PDF. Potrebbe essere danneggiato o di un altro tipo. Se si apre con un altro programma, stampalo da lì come PDF e aggiungi il nuovo file.',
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
  digitallySigned: 'Uno dei file ha una firma digitale. Nel nuovo file non è più valida, anche quando è ancora visibile.',
  unlocked: 'Il file scaricato non avrà password. Fai attenzione a chi lo mandi.',
  attached: (names: string, count: number) => (count === 1
    ? `C’è un file allegato che non si vede in nessuna pagina: ${names}. Entra nel nuovo file solo se lo includi, perché può rivelare che cosa c’era in una pagina eliminata.`
    : `Ci sono file allegati che non si vedono in nessuna pagina: ${names}. Entrano nel nuovo file solo se li includi, perché possono rivelare che cosa c’era in una pagina eliminata.`),
  include: 'Includi nel nuovo file',
  saveFailed: 'Impossibile salvare il file. Le tue pagine sono ancora qui.',
  sourceFailed: (name: string) => `Impossibile includere ${name}. Rimuovi le sue pagine e riprova.`,
  stillThere: (pages: string) => `La pagina ${pages} contiene ancora una parte di una pagina eliminata. Non si vede, ma chi riceve il file può tirarla fuori.`,
  asPicture: 'Salvata come immagine, la pagina appare uguale e non contiene altro. Però il suo testo non si potrà più selezionare e i suoi link non funzioneranno più.',
  savePicture: 'Salva come immagine',
  downloadAnyway: 'Scarica così com’è',
  unsaved: 'Non hai scaricato le tue pagine. Vuoi eliminarle?',
};

export default texts;
