import type { Texts } from './en.ts';

const texts: Texts = {
  title: 'Questo file è protetto da password',
  password: 'Password',
  show: 'Mostra password',
  wrong: 'Password errata. Riprova.',
  open: 'Apri',
  cancel: 'Annulla',
  otherLock: 'Questo PDF è protetto. Possono aprirlo solo certe persone o certi programmi, e qui non si apre con nessuna password. Se da te si apre con un altro programma e il proprietario lo permette, salva da lì una copia senza questa protezione o stampalo come PDF, e apri qui il nuovo file.',
  notYet: 'Questa pagina non si può ancora mostrare per intero.',
  unread: 'Qui qualcosa di questa pagina non si può mostrare. Resta comunque nel file.',
  unshown: 'Qui questa pagina non si può mostrare. Il suo contenuto resta nel file.',
  pagesMissing: 'Questo PDF non è completo: mancano alcune pagine. Il nuovo file avrà solo le pagine rimaste. Se ti servono quelle che mancano, scarica di nuovo il PDF o fattene mandare un altro.',
  print: 'Per stampare, scarica il PDF e stampa quel file.',
  portfolio: 'Questo PDF è un portfolio: i suoi documenti sono file allegati e questo strumento lavora solo sulla copertina. Salva quelli che ti servono con Adobe Reader e aprili qui.',
  wrapper: 'Questo PDF è solo una copertina. Il documento vero e proprio è al suo interno ed è protetto: possono aprirlo solo certe persone o certi programmi, non questo strumento. Se da te si apre con un altro programma e il proprietario lo permette, salva da lì una copia senza questa protezione o stampalo come PDF, e apri qui il nuovo file.',
  lockedFiles: 'I file allegati a questo PDF sono protetti da password. Non saranno nel nuovo file, ma puoi sempre aprirli dall’originale, per esempio con Adobe Reader.',
  formStopped: (pages: string, count: number) => `${count > 1 ? 'Alle pagine' : 'A pagina'} ${pages} il modulo non fa più tutto da solo, come calcolare un totale. Se cambi qualcosa lì, correggi a mano anche ciò che ne dipende.`,
};

export default texts;
