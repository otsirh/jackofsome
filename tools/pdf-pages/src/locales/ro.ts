import { plural } from '@jackofsome/kit';
import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Trage aici fișiere PDF și fotografii',
  choose: 'Alege fișiere',
  local: 'Fișierele rămân în browserul tău. Nu sunt încărcate nicăieri.',
  opening: 'Se deschide…',
  goOnWithout: (count: number) => (count > 1 ? 'Continuă fără ele' : 'Continuă fără el'),
  failures: {
    word: 'Acesta este un fișier Word. Salvează-l ca PDF și adaugă-l din nou.',
    xfa: 'Acest formular se deschide doar cu Adobe Reader. Tipărește-l de acolo în PDF și adaugă fișierul nou.',
    'no-pages': 'Nu s-a găsit nicio pagină în acest PDF. Creează-l din nou sau cere să ți se trimită altul.',
    invalid: 'Nu poate fi deschis ca PDF. Poate fi deteriorat sau un alt tip de fișier. Dacă se deschide cu alt program, tipărește-l de acolo în PDF și adaugă fișierul nou.',
    image: 'Acest browser nu poate deschide imaginea. Încearcă JPG sau PNG.',
  },
  add: 'Adaugă fișiere',
  selectAll: 'Selectează tot',
  selectNone: 'Deselectează tot',
  selected: (count: number) => `Selectate: ${count}`,
  rotate: 'Rotește',
  turned: 'Rotit spre dreapta.',
  remove: 'Șterge',
  removed: 'Șters.',
  keep: 'Păstrează doar selecția',
  undo: 'Anulează',
  redo: 'Refă',
  download: 'Descarcă PDF',
  saving: 'Se salvează…',
  hint: 'Trage paginile ca să le reordonezi. Pe telefon, ține apăsat, apoi trage.',
  empty: 'Nu mai sunt pagini.',
  page: (number: number) => `Pagina ${number}`,
  from: (name: string, page: number) => `${name}, p. ${page}`,
  earlier: 'Mută mai în față',
  later: 'Mută mai în spate',
  dragging: (count: number) => plural('ro', count, { one: `${count} pagină`, few: `${count} pagini`, other: `${count} de pagini` }),
  digitallySigned: 'Unul dintre fișiere are semnătură digitală. În fișierul nou, ea nu mai este validă, chiar dacă încă se vede.',
  unlocked: 'Fișierul descărcat nu va avea parolă. Ai grijă cui îl trimiți.',
  attached: (names: string, count: number) => (count === 1
    ? `Există un fișier atașat care nu se vede pe nicio pagină: ${names}. Intră în fișierul nou doar dacă îl incluzi, pentru că poate dezvălui ce era pe o pagină ștearsă.`
    : `Există fișiere atașate care nu se văd pe nicio pagină: ${names}. Intră în fișierul nou doar dacă le incluzi, pentru că pot dezvălui ce era pe o pagină ștearsă.`),
  include: 'Include în fișierul nou',
  saveFailed: 'Fișierul nu a putut fi salvat. Paginile sunt încă aici.',
  sourceFailed: (name: string) => `${name} nu a putut fi inclus. Elimină-i paginile și încearcă din nou.`,
  stillThere: (pages: string, count: number) => `${count > 1 ? `Paginile ${pages} conțin` : `Pagina ${pages} conține`} încă o parte dintr-o pagină ștearsă. Nu se vede, dar cine primește fișierul o poate scoate de acolo.`,
  asPicture: 'Salvată ca imagine, pagina arată la fel și nu conține nimic altceva. Textul ei nu va mai putea însă fi selectat, iar linkurile nu vor mai funcționa.',
  savePicture: 'Salvează ca imagine',
  downloadAnyway: 'Descarcă așa cum este',
  shareAnyway: 'Partajează așa cum este',
  unsaved: 'Paginile nu au fost descărcate. Renunți la ele?',
};

export default texts;
