import { plural } from '@jackofsome/kit';
import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Trage aici fișiere PDF și fotografii',
  choose: 'Alege fișiere',
  local: 'Fișierele rămân în browserul tău. Nu sunt încărcate nicăieri.',
  opening: 'Se deschide…',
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
  remove: 'Șterge',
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
  digitallySigned: 'Unul dintre fișiere are semnătură digitală. Rămâne vizibilă în fișierul nou, dar nu mai e validă.',
  unlocked: 'Fișierul descărcat nu va avea parolă. Ai grijă cui îl trimiți.',
  saveFailed: 'Fișierul nu a putut fi salvat. Paginile sunt încă aici.',
  sourceFailed: (name: string) => `${name} nu a putut fi inclus. Elimină-i paginile și încearcă din nou.`,
  unsaved: 'Paginile nu au fost descărcate. Renunți la ele?',
};

export default texts;
