import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  dropTitle: 'Trage aici fișiere PDF',
  choose: 'Alege PDF-uri',
  local: 'Fișierele rămân în browserul tău. Nu sunt încărcate nicăieri.',
  opening: 'Se deschide…',
  failures: {
    word: 'Acesta este un fișier Word. Salvează-l ca PDF și adaugă-l din nou.',
    xfa: 'Acest formular se deschide doar cu Adobe Reader. Tipărește-l de acolo în PDF și adaugă fișierul nou.',
    'no-pages': 'Nu s-a găsit nicio pagină în acest PDF. Creează-l din nou sau cere să ți se trimită altul.',
    invalid: 'Nu poate fi deschis ca PDF. Poate fi deteriorat sau un alt tip de fișier. Dacă se deschide cu alt program, tipărește-l de acolo în PDF și adaugă fișierul nou.',
  },
  limit: 'Fișier până la',
  unreadable: (example: string) => `Această dimensiune nu poate fi citită. Scrie-o așa: ${example}.`,
  other: 'Alt fișier',
  add: 'Adaugă PDF-uri',
  enterPassword: 'Introdu parola',
  pages: (count: number) => plural('ro', count, { one: `${count} pagină`, few: `${count} pagini`, other: `${count} de pagini` }),
  askLimit: 'Scrie cât de mare poate fi fișierul.',
  askLimitEach: 'Scrie cât de mare poate fi fiecare fișier.',
  already: 'Fișierul este deja destul de mic.',
  working: 'Se lucrează…',
  progress: (attempt: number, picture: number, pictures: number) => `Încercarea ${attempt}: imaginea ${picture} din ${pictures}`,
  recoded: (count: number) => plural('ro', count, {
    one: `${count} imagine a fost salvată din nou, mai mică.`,
    few: `${count} imagini au fost salvate din nou, mai mici.`,
    other: `${count} de imagini au fost salvate din nou, mai mici.`,
  }),
  lossless: 'Nu s-a pierdut nimic: fișierul a fost doar salvat mai compact.',
  short: (limit: string) => `Nu se poate ajunge la ${limit}. Mai mic de atât nu se poate.`,
  cannot: 'Acest fișier nu poate fi micșorat.',
  rest: (size: string) => `${size} din fișier sunt text, fonturi, desene și imagini de tipuri care rămân neschimbate.`,
  floor: 'Imaginile sunt cât de mici le face acest instrument. Și mai mici, iar scrisul mărunt din ele nu s-ar mai putea citi.',
  gaveUp: 'Unele imagini nu au putut fi salvate din nou: poate browserul nu are destulă memorie. Încearcă în alt browser sau pe un calculator.',
  broken: (count: number) => plural('ro', count, {
    one: `${count} imagine din fișier este incompletă sau deteriorată, așa că a rămas neschimbată.`,
    few: `${count} imagini din fișier sunt incomplete sau deteriorate, așa că au rămas neschimbate.`,
    other: `${count} de imagini din fișier sunt incomplete sau deteriorate, așa că au rămas neschimbate.`,
  }),
  failed: 'Fișierul nu a putut fi micșorat. Dacă se deschide cu alt program, tipărește-l de acolo în PDF și adaugă fișierul nou sau folosește alt browser.',
  privateCopy: 'Programul cu care a fost făcut fișierul ține în el și o copie proprie pentru editare. Fișierul nou nu preia această copie. Paginile arată la fel, dar păstrează originalul pentru modificări viitoare.',
  digitallySigned: 'Acest fișier are semnătură digitală. În fișierul nou, ea nu mai este validă, chiar dacă încă se vede.',
  unlocked: 'Fișierul descărcat nu va avea parolă. Ai grijă cui îl trimiți.',
  kept: 'Textul rămâne text: poate fi căutat și copiat în continuare. Doar imaginile din fișier sunt salvate din nou, cu mai puțini pixeli și ceva mai puțin fin.',
};

export default texts;
