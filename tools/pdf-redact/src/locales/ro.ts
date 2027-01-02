import { plural } from '@jackofsome/kit';
import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Trage un PDF aici',
  choose: 'Alege un PDF',
  local: 'Fișierul rămâne în browserul tău. Nu este încărcat nicăieri.',
  why: 'Un dreptunghi negru desenat peste text nu îl șterge: textul rămâne în fișier și poate fi copiat în continuare. Aici, fiecare pagină marcată este redesenată ca imagine, așa că sub dreptunghiuri nu mai rămâne nimic.',
  opening: 'Se deschide…',
  openErrors: {
    invalid: 'Acest fișier nu poate fi deschis ca PDF. Poate fi deteriorat sau un alt tip de fișier. Dacă se deschide cu alt program, tipărește-l de acolo în PDF și încearcă fișierul nou.',
    word: 'Acesta este un fișier Word. Deschide-l în Word, Pages sau Google Docs, salvează-l ca PDF și trage-l aici.',
    xfa: 'Acesta este un formular XFA, pe care îl deschide doar Adobe Reader. Tipărește-l de acolo în PDF și încearcă fișierul nou.',
    'no-pages': 'Nu s-a găsit nicio pagină în acest PDF. Creează-l din nou sau cere să ți se trimită altul.',
  },

  box: 'Dreptunghi',
  remove: 'Șterge',
  corners: ['Colțul din stânga sus', 'Colțul din dreapta sus', 'Colțul din dreapta jos', 'Colțul din stânga jos'],
  removed: 'Șters.',
  /** What the keyboard does with a box, and with a corner of it. */
  keys: {
    box: 'Mută cu săgețile de pe tastatură, iar cu Shift în pași mai mari. Cu Tab ajungi la colțuri. Delete șterge, iar Esc te duce înapoi la instrumente.',
    corner: 'Mută cu săgețile de pe tastatură, iar cu Shift în pași mai mari.',
  },
  undo: 'Anulează',
  redo: 'Refă',
  zoomIn: 'Mărește',
  zoomOut: 'Micșorează',
  zoomFit: 'Potrivește la lățime',
  otherFile: 'Alt fișier',
  download: 'Descarcă PDF',
  redacting: (page: number, pages: number) => `Pagina ${page} din ${pages}…`,
  checking: 'Se verifică…',
  page: (n: number) => `Pagina ${n}`,
  becomesPicture: 'Devine imagine',

  hint: 'Trage peste ce trebuie să dispară. Pe un ecran tactil, ține mai întâi apăsat sau atinge „Dreptunghi” și mută-l la locul lui.',
  pictures: 'O pagină cu dreptunghi este salvată ca imagine: textul ei nu mai poate fi selectat sau căutat. Paginile fără dreptunghi rămân așa cum sunt.',

  opposite: {
    click: 'Acum fă clic pe colțul opus. Esc anulează.',
    tap: 'Acum atinge colțul opus.',
  },

  digitallySigned: 'Fișierul are o semnătură digitală. În fișierul nou, ea nu mai este validă.',
  unlocked: 'Fișierul descărcat nu va avea parolă. Ai grijă cui îl trimiți.',
  unreadable: (pages: string, count: number) => (count > 1
    ? `Paginile ${pages} nu pot fi citite în întregime, așa că nu se știe sigur ce duc cu ele. Pune un dreptunghi și pe fiecare dintre ele, chiar și unul mic într-un loc gol: atunci devin și ele imagini.`
    : `Pagina ${pages} nu poate fi citită în întregime, așa că nu se știe sigur ce duce cu ea. Pune un dreptunghi și pe ea, chiar și unul mic într-un loc gol: atunci devine și ea imagine.`),
  undrawn: (page: number) => `Fișierul nu a fost salvat. Pagina ${page} nu poate fi afișată aici în întregime, iar o parte din ea s-ar fi pierdut. Tipărește documentul în PDF din alt program și încearcă fișierul nou.`,
  noRoom: 'Browserul a rămas fără memorie în timp ce desena o pagină. Închide alte file și încearcă din nou.',
  saveFailed: 'Fișierul nu a putut fi salvat. Dreptunghiurile sunt încă aici. Încearcă din nou.',
  unsaved: 'Ai dreptunghiuri nedescărcate. Renunți la ele?',

  done: 'Descărcat și verificat',
  checked: 'Verificat',
  nowPictures: (count: number) => plural('ro', count, {
    one: `${count} pagină este acum imagine și sub dreptunghiurile ei nu mai este nimic.`,
    few: `${count} pagini sunt acum imagini și sub dreptunghiurile lor nu mai este nimic.`,
    other: `${count} de pagini sunt acum imagini și sub dreptunghiurile lor nu mai este nimic.`,
  }),
  alsoPictures: (count: number) => plural('ro', count, {
    one: `Încă ${count} pagină este acum imagine. Conține aceeași ilustrație ca o pagină cu dreptunghi, așa că ce ai acoperit era încă în ea, fără să se vadă.`,
    few: `Încă ${count} pagini sunt acum imagini. Conțin aceeași ilustrație ca o pagină cu dreptunghi, așa că ce ai acoperit era încă în ele, fără să se vadă.`,
    other: `Încă ${count} de pagini sunt acum imagini. Conțin aceeași ilustrație ca o pagină cu dreptunghi, așa că ce ai acoperit era încă în ele, fără să se vadă.`,
  }),
  changed: (count: number) => plural('ro', count, {
    one: `Încă ${count} pagină este acum imagine. Altfel ar fi arătat diferit în fișierul nou.`,
    few: `Încă ${count} pagini sunt acum imagini. Altfel ar fi arătat diferit în fișierul nou.`,
    other: `Încă ${count} de pagini sunt acum imagini. Altfel ar fi arătat diferit în fișierul nou.`,
  }),
  closed: 'În fișierul nou au rămas fișiere atașate sau alte date în care nu se poate căuta. Ce ai acoperit poate fi și acolo:',
  closedData: 'date de tip necunoscut',
  closedFiles: 'Deschide fișierele atașate și verifică-le tu.',
  closedNext: 'Dacă pui un dreptunghi și pe aceeași pagină, chiar și unul mic într-un loc gol, și descarci din nou, pagina devine imagine și nimic din toate acestea nu ajunge în fișierul nou.',
  fontTells: 'În fișierul nou a rămas un font care arată ce litere erau sub dreptunghiuri. De acolo cineva poate ghici ce ai acoperit:',
  searched: 'În fișierul nou a fost căutat textul care era sub dreptunghiuri. Nu mai este acolo:',
  searchedRest: 'În restul fișierului nou a fost căutat textul care era sub dreptunghiuri. Nu mai este acolo:',
  tooShort: 'O literă sau o cifră izolată apare pe aproape fiecare pagină, de aceea nu a fost căutată. Caută-le tu:',
  unread: 'Fișierul nu spune ce literă este „\ufffd”, așa că este posibil ca aceste texte să fi scăpat la căutare. Caută-le tu:',
  unreadOn: (pages: string, count: number) => `La ${count > 1 ? 'paginile' : 'pagina'} ${pages}, fișierul nu spune despre fiecare literă care este, așa că este posibil ca ceva să fi scăpat la căutare. ${count > 1 ? 'Verifică-le' : 'Verific-o'} tu.`,
  nothingToSearch: 'Sub dreptunghiuri nu era text de căutat: pagina este scanată sau dreptunghiurile acoperă doar imagini și locuri goale.',
  renamed: 'Numele fișierului conținea ce ai acoperit, așa că fișierul nou are alt nume.',
  blind: 'Textul din imagini și din paginile scanate nu poate fi căutat. Verifică-le tu.',
  dropped: 'Fișierul nou nu preia titlul, autorul și marcajele din original, nici fișierele atașate la întregul document. Celelalte pagini păstrează tot ce se vede pe ele, inclusiv comentariile și câmpurile completate.',

  sticksOut: 'O parte din ce ai acoperit încă se vede',
  sticksOutWhy: 'Dreptunghiurile acoperă aceste texte doar parțial, iar ce se vede lângă ele poate fi de ajuns pentru a citi sau a ghici restul:',
  coverAllNext: 'Acoperă-le în întregime și descarcă din nou.',
  coverAll: 'Acoperă în întregime',

  stillThere: 'Același text mai apare și în alte locuri',
  stillThereWhy: 'Sub dreptunghiuri nu a mai rămas nimic. Dar ce ai acoperit este scris și în altă parte, unde încă se poate citi:',
  outOfSight: 'în altă parte a fișierului, de exemplu într-o ștampilă sau în afara părții vizibile a unei pagini',
  stillThereNext: 'Acoperă-l și acolo și descarcă din nou.',
  coverThere: 'Acoperă și acolo',
  coveredThere: (count: number) => `Dreptunghiuri adăugate: ${count}. Verifică rezultatul și descarcă din nou.`,
  noneAdded: 'Nu s-a adăugat niciun dreptunghi. Dacă a mai rămas ceva neacoperit, acoperă-l manual și descarcă din nou.',
  downloadAnyway: 'Descarcă așa cum este',
  shareAnyway: 'Partajează așa cum este',

  unseen: 'Nu totul poate fi afișat',
  unseenOn: (pages: string, count: number) => `La ${count > 1 ? 'paginile' : 'pagina'} ${pages} este ceva ce nu poate fi afișat aici, așa că poate nu l-ai văzut. Rămâne în fișierul pe care îl descarci. Deschide originalul cu alt program și uită-te la ${count > 1 ? 'paginile acelea' : 'pagina aceea'}. Dacă ceva de acolo trebuie să dispară, tipărește documentul în PDF din acel program și ia-o de la capăt cu fișierul nou.`,
};

export default texts;
