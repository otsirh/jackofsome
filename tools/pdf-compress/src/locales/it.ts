import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Trascina qui un PDF',
  choose: 'Scegli un PDF',
  local: 'Il file resta nel tuo browser. Non viene mai caricato.',
  opening: 'Apertura…',
  failures: {
    word: 'Questo è un file Word. Salvalo come PDF e aggiungilo di nuovo.',
    xfa: 'Solo Adobe Reader può aprire questo modulo. Stampalo da lì come PDF e aggiungi il nuovo file.',
    'no-pages': 'In questo PDF non sono state trovate pagine. Crealo di nuovo o fattene mandare un altro.',
    invalid: 'Non si può aprire come PDF. Potrebbe essere danneggiato o di un altro tipo. Se si apre con un altro programma, stampalo da lì come PDF e aggiungi il nuovo file.',
  },
  limit: 'File fino a',
  unreadable: (example: string) => `Questa dimensione non si capisce. Scrivila così: ${example}.`,
  other: 'Altro file',
  download: 'Scarica',
  pages: (count: number) => (count === 1 ? '1 pagina' : `${count} pagine`),
  askLimit: 'Scrivi la dimensione massima che il file può avere.',
  already: 'Il file è già abbastanza piccolo.',
  working: 'In corso…',
  progress: (attempt: number, picture: number, pictures: number) => `Tentativo ${attempt}: immagine ${picture} di ${pictures}`,
  recoded: (count: number) => (count === 1 ? '1 immagine è stata salvata di nuovo, più piccola.' : `${count} immagini sono state salvate di nuovo, più piccole.`),
  lossless: 'Non si è perso nulla: il file è stato solo salvato in modo più compatto.',
  short: (limit: string) => `Non si riesce a scendere fino a ${limit}. Più piccolo di così non si può.`,
  cannot: 'Questo file non può essere ridotto.',
  rest: (size: string) => `${size} del file sono testo, caratteri, disegni e immagini di tipi che restano come sono.`,
  floor: 'Le immagini sono piccole quanto questo strumento le rende. Ancora più piccole, e i caratteri minuti non si leggerebbero più.',
  gaveUp: 'Alcune immagini non si sono potute salvare di nuovo: forse al browser manca memoria. Prova con un altro browser o su un computer.',
  broken: (count: number) => (count === 1 ? '1 immagine del file è incompleta o danneggiata, quindi è rimasta com’era.' : `${count} immagini del file sono incomplete o danneggiate, quindi sono rimaste com’erano.`),
  failed: 'Non è stato possibile ridurre il file. Se si apre con un altro programma, stampalo da lì come PDF e aggiungi il nuovo file, oppure usa un altro browser.',
  privateCopy: 'Il programma con cui è stato creato questo file vi tiene anche una propria copia di lavoro. Il nuovo file non la riporta. Le pagine hanno lo stesso aspetto, ma conserva l’originale per modifiche future.',
  digitallySigned: 'Questo file ha una firma digitale. Resta visibile nel nuovo file, ma non è più valida.',
  unlocked: 'Il file scaricato non avrà password. Fai attenzione a chi lo mandi.',
  kept: 'Il testo resta testo: si può ancora cercare e copiare. Solo le immagini del file vengono salvate di nuovo, con meno pixel e un po’ meno dettaglio.',
};

export default texts;
