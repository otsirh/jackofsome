import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'Copiază',
  copied: 'Copiat',
  copyFailed: 'N-a mers',
  undone: 'Anulat.',
  redone: 'Refăcut.',
  openFile: 'Deschide fișier',
  opening: 'Se deschide…',
  clear: 'Golește',
  earlier: 'Textul tău anterior nu s-a pierdut.',
  bringBack: 'Adu-l înapoi',
  onlyPart: (file: string) => `Acest text este prea mare pentru a fi editat aici${file && ` (${file})`}. Caseta arată doar o parte din el, dar tot restul paginii folosește textul întreg.`,
  show: 'Arată',
  close: 'Închide',
  notText: 'Acesta nu este un fișier text.',
  notOpened: 'Acest browser nu a putut deschide fișierul. Reîncarcă pagina și încearcă din nou. Dacă nu ajută, actualizează browserul sau folosește altul.',
  saveFirst: 'Dacă lucrezi la ceva, salvează înainte de a reîncărca.',
  outdated: 'Fișierul a fost creat fără ultimele tale modificări. Descarcă-l din nou.',
  onlyTaken: (names: string, count: number) =>
    `Aici poți deschide doar câte ${count > 1 ? 'două fișiere' : 'un fișier'} o dată. Totul în afară de ${names} a fost lăsat deoparte.`,
  others: (count: number) => `încă ${count}`,
  fileFailures: {
    folder: 'Acesta este un dosar. Deschide-l și trage fișierul de care ai nevoie.',
    noRoom: 'Acest fișier este prea mare pentru acest browser. Încearcă alt browser sau un fișier mai mic.',
    nothing: 'În acest dosar nu este nimic care să poată fi deschis aici.',
    tooMany: 'Sunt prea multe fișiere în acest dosar și în dosarele din el. Trage un dosar mai mic sau doar fișierele de care ai nevoie.',
    unreadable: 'Fișierul nu a putut fi citit. Poate că a fost mutat, șters sau modificat după ce a fost ales. Alege-l din nou.',
  },
  late: (count: number) => (count > 1
    ? 'Fișierele nu au ajuns încă. Poate că se descarcă din cloud sau de pe alt computer. Vom continua cu ele imediat ce ajung.'
    : 'Fișierul nu a ajuns încă. Poate că se descarcă din cloud sau de pe alt computer. Vom continua cu el imediat ce ajunge.'),
  fileList: {
    download: 'Descarcă',
    downloadAll: 'Descarcă tot',
    share: 'Partajează',
    packing: 'Se pregătește…',
    packingFailed: 'Fișierele nu au putut fi puse laolaltă. Descarcă-le pe rând.',
    remove: 'Elimină',
    waiting: 'Așteaptă…',
    before: 'Acest fișier a fost făcut cu setările dinainte.',
    now: 'acum',
    becomes: (before, after) => `${before}, acum ${after}`,
  },
  characters: {
    tab: 'tab',
    noBreak: (code: string) => `spațiu insecabil (${code})`,
    space: (code: string) => `spațiu special (${code})`,
    unseen: (code: string) => `caracter invizibil (${code})`,
    other: (code: string) => `caracter special (${code})`,
    wide: 'formă lată',
    narrow: 'formă îngustă',
  },
};

export default texts;
