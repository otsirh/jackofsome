import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Trascina qui un PDF',
  choose: 'Scegli un PDF',
  local: 'Il file resta nel tuo browser. Non viene mai caricato.',
  why: 'Un riquadro nero disegnato sopra il testo non lo elimina: il testo resta nel file e si può ancora copiare. Qui ogni pagina che segni viene ridisegnata come immagine, così sotto i riquadri non resta nulla.',
  opening: 'Apertura…',
  openErrors: {
    invalid: 'Questo file non si può aprire come PDF. Potrebbe essere danneggiato o di un altro tipo. Se si apre con un altro programma, stampalo da lì come PDF e prova con il nuovo file.',
    word: 'Questo è un file Word. Aprilo in Word, Pages o Google Docs, salvalo come PDF e trascinalo qui.',
    xfa: 'Questo è un modulo XFA, che si apre solo con Adobe Reader. Stampalo da lì come PDF e prova con il nuovo file.',
    'no-pages': 'In questo PDF non sono state trovate pagine. Crealo di nuovo o fattene mandare un altro.',
  },

  box: 'Riquadro',
  remove: 'Elimina',
  corners: ['Angolo in alto a sinistra', 'Angolo in alto a destra', 'Angolo in basso a destra', 'Angolo in basso a sinistra'],
  removed: 'Eliminato.',
  /** What the keyboard does with a box, and with a corner of it. */
  keys: {
    box: 'Per spostare usa i tasti freccia, con Maiusc a passi più grandi. Con Tab raggiungi gli angoli. Canc elimina ed Esc riporta agli strumenti.',
    corner: 'Per spostare usa i tasti freccia, con Maiusc a passi più grandi.',
  },
  undo: 'Annulla',
  redo: 'Ripristina',
  zoomIn: 'Ingrandisci',
  zoomOut: 'Riduci',
  zoomFit: 'Adatta alla larghezza',
  otherFile: 'Altro file',
  download: 'Scarica PDF',
  redacting: (page: number, pages: number) => `Pagina ${page} di ${pages}…`,
  checking: 'Verifica…',
  page: (n: number) => `Pagina ${n}`,
  becomesPicture: 'Diventa un’immagine',

  hint: 'Trascina su ciò che deve sparire. Su uno schermo touch tieni prima premuto, oppure tocca “Riquadro” e spostalo al suo posto.',
  pictures: 'Una pagina con un riquadro viene salvata come immagine: il suo testo non si può più selezionare né cercare. Le pagine senza riquadro restano come sono.',

  opposite: {
    click: 'Ora fai clic sull’angolo opposto. Esc annulla.',
    tap: 'Ora tocca l’angolo opposto.',
  },

  digitallySigned: 'Questo file ha una firma digitale. Nel nuovo file non è più valida.',
  unlocked: 'Il file scaricato non avrà password. Fai attenzione a chi lo mandi.',
  unreadable: (pages: string, count: number) => (count > 1
    ? `Le pagine ${pages} non si possono leggere per intero, quindi non è certo che cosa portino con sé. Metti un riquadro anche su ciascuna di esse, magari piccolo e in un punto vuoto: così diventano anch’esse immagini.`
    : `La pagina ${pages} non si può leggere per intero, quindi non è certo che cosa porti con sé. Metti un riquadro anche lì, anche piccolo e in un punto vuoto: così diventa anch’essa un’immagine.`),
  undrawn: (page: number) => `Il file non è stato salvato. Qui la pagina ${page} non si può mostrare per intero, e una parte sarebbe andata persa. Stampa il documento come PDF da un altro programma e prova con il nuovo file.`,
  noRoom: 'Il browser ha esaurito la memoria mentre disegnava una pagina. Chiudi altre schede e riprova.',
  saveFailed: 'Impossibile salvare il file. I tuoi riquadri sono ancora qui. Riprova.',
  unsaved: 'Hai riquadri non scaricati. Vuoi eliminarli?',

  done: 'Scaricato e verificato',
  checked: 'Verificato',
  nowPictures: (count: number) => (count === 1 ? '1 pagina ora è un’immagine e sotto i suoi riquadri non c’è nulla.' : `${count} pagine ora sono immagini e sotto i loro riquadri non c’è nulla.`),
  alsoPictures: (count: number) => (count === 1
    ? '1 altra pagina ora è un’immagine. Conteneva la stessa figura di una pagina con riquadro, quindi ciò che hai coperto era ancora lì dentro, anche se non si vedeva.'
    : `Altre ${count} pagine ora sono immagini. Contenevano la stessa figura di una pagina con riquadro, quindi ciò che hai coperto era ancora lì dentro, anche se non si vedeva.`),
  changed: (count: number) => (count === 1
    ? '1 altra pagina ora è un’immagine. Altrimenti nel nuovo file avrebbe avuto un aspetto diverso.'
    : `Altre ${count} pagine ora sono immagini. Altrimenti nel nuovo file avrebbero avuto un aspetto diverso.`),
  closed: 'Nel nuovo file restano allegati o altri dati in cui non si può cercare. Ciò che hai coperto può essere anche lì:',
  closedData: 'dati di tipo sconosciuto',
  closedFiles: 'Apri gli allegati e controllali tu.',
  closedNext: 'Se metti un riquadro anche sulla stessa pagina, pure piccolo e in un punto vuoto, e scarichi di nuovo, la pagina diventa un’immagine e nulla di tutto questo finisce nel nuovo file.',
  fontTells: 'Nel nuovo file resta un font che rivela quali lettere c’erano sotto i riquadri. Da lì qualcuno potrebbe indovinare ciò che hai coperto:',
  searched: 'Nel nuovo file è stato cercato il testo che era sotto i riquadri. Non c’è più:',
  searchedRest: 'Nel resto del nuovo file è stato cercato il testo che era sotto i riquadri. Lì non c’è più:',
  tooShort: 'Una singola lettera o cifra compare in quasi tutte le pagine, quindi non è stata cercata. Cercale tu:',
  unread: 'Il file non dice quale lettera sia “\ufffd”, quindi alla ricerca possono essere sfuggiti questi testi. Cercali tu:',
  unreadOn: (pages: string, count: number) => `${count > 1 ? 'Alle pagine' : 'A pagina'} ${pages} il file non dice sempre di quale lettera si tratta, quindi alla ricerca può essere sfuggito qualcosa. ${count > 1 ? 'Controllale' : 'Controllala'} tu.`,
  nothingToSearch: 'Sotto i riquadri non c’era testo da cercare: la pagina è una scansione, oppure i riquadri coprono solo immagini e punti vuoti.',
  renamed: 'Il nome del file conteneva ciò che hai coperto, quindi il nuovo file ha un altro nome.',
  blind: 'Il testo dentro le immagini e le pagine scansionate non si può cercare. Controllale tu.',
  dropped: 'Il nuovo file non riporta titolo, autore e segnalibri dell’originale, né i file allegati al documento nel suo insieme. Le altre pagine conservano tutto ciò che mostrano, compresi i commenti e i campi compilati.',

  sticksOut: 'Parte di ciò che hai coperto si vede ancora',
  sticksOutWhy: 'I riquadri coprono questi testi solo in parte, e ciò che sporge può bastare per leggere o indovinare il resto:',
  coverAllNext: 'Coprili del tutto e scarica di nuovo.',
  coverAll: 'Copri del tutto',

  stillThere: 'Lo stesso testo c’è anche altrove',
  stillThereWhy: 'Sotto i riquadri non resta nulla. Ma ciò che hai coperto è scritto anche altrove, dove si legge ancora:',
  outOfSight: 'altrove nel file, per esempio in un timbro o fuori dalla parte visibile di una pagina',
  stillThereNext: 'Coprilo anche lì e scarica di nuovo.',
  coverThere: 'Copri anche lì',
  coveredThere: (count: number) => `Riquadri aggiunti: ${count}. Controlla il risultato e scarica di nuovo.`,
  noneAdded: 'Nessun riquadro aggiunto. Se qualcosa è ancora scoperto, coprilo a mano e scarica di nuovo.',
  downloadAnyway: 'Scarica così com’è',
  shareAnyway: 'Condividi così com’è',

  unseen: 'Non tutto si può mostrare',
  unseenOn: (pages: string, count: number) => `${count > 1 ? 'Alle pagine' : 'A pagina'} ${pages} c’è qualcosa che qui non si può mostrare, quindi forse non l’hai visto. Resta nel file che scarichi. Apri l’originale con un altro programma e guarda ${count > 1 ? 'quelle pagine' : 'quella pagina'}. Se lì qualcosa deve sparire, stampa il documento come PDF da quel programma e ricomincia con il nuovo file.`,
};

export default texts;
