import { plural } from '@jackofsome/kit';
import type { Texts } from './en.ts';

const texts: Texts = {
  input: 'JSON',
  placeholder: 'Lipește JSON sau trage un fișier aici',
  tree: 'Arbore',
  formatted: 'Formatat',
  minified: 'Un rând',
  download: 'Descarcă',
  hint: 'Fă clic pe un rând ca să-i copiezi calea sau valoarea.',
  copyPath: 'Copiază calea',
  copyValue: 'Copiază valoarea',
  empty: 'JSON-ul formatat va apărea aici.',
  valid: 'JSON valid',
  duplicates: (keys: string) => `Chei repetate în același obiect: ${keys}. Majoritatea programelor păstrează doar ultima valoare.`,
  where: (line: number, column: number) => `Rândul ${line}, coloana ${column}`,
  show: 'Arată în text',
  more: (count: number) => `Arată încă ${count}`,
  missing: (count: number) => `Neimprimate: încă ${count}`,
  beginning: 'Acesta este doar începutul textului. Cu „Copiază” sau „Descarcă” îl obții în întregime.',
  moreText: 'Arată mai mult',
  count: {
    object: (n: number) => plural('ro', n, { one: `${n} cheie`, few: `${n} chei`, other: `${n} de chei` }),
    array: (n: number) => plural('ro', n, { one: `${n} element`, few: `${n} elemente`, other: `${n} de elemente` }),
  },
  expand: 'Extinde',
  collapse: 'Restrânge',
  root: 'tot',
  problems: {
    empty: () => '',
    'unexpected-end': () => 'Textul se termină înaintea JSON-ului. Lipsește o paranteză de închidere sau o valoare.',
    unexpected: (found: string) => `„${found}” nu poate fi aici.`,
    'trailing-comma': () => 'Există o virgulă în plus după ultimul element.',
    'missing-comma': () => 'Lipsește o virgulă înaintea acestui loc.',
    'missing-colon': () => 'Lipsesc două puncte între cheie și valoare.',
    'single-quotes': (found: string) => `Ghilimeaua ${found} nu merge în JSON. E nevoie de ghilimele duble drepte: "`,
    'unquoted-key': () => 'Cheia trebuie pusă între ghilimele duble.',
    comment: () => 'JSON nu poate conține comentarii.',
    'unclosed-string': () => 'Acest text nu are ghilimele de închidere pe același rând.',
    'control-character': () => 'Textul conține un tab sau alt caracter invizibil. Scrie-l ca \\t sau similar.',
    'bad-escape': () => 'Combinație nevalidă după \\. Bara inversă însăși se scrie \\\\.',
    'bad-number': () => 'Acest număr nu este scris corect.',
    'extra-content': () => 'Mai există text după sfârșitul JSON-ului.',
    'too-deep': () => 'Are prea multe niveluri ca să fie afișat aici.',
  },
};

export default texts;
