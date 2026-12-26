import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Trage aici imagini',
  choose: 'Alege imagini',
  local: 'Imaginile rămân în browserul tău. Nu sunt încărcate nicăieri.',
  format: 'Format',
  maxBytes: 'Fișier până la',
  maxSide: 'Latura lungă până la',
  pixels: 'px',
  unreadable: (example: string) => `Această dimensiune nu poate fi citită. Scrie-o așa: ${example}.`,
  add: 'Adaugă imagini',
  download: 'Descarcă',
  downloadAll: 'Descarcă tot',
  packing: 'Se pregătește…',
  remove: 'Elimină',
  waiting: 'Așteaptă…',
  working: 'Se lucrează…',
  failures: {
    open: 'Acest browser nu poate deschide această imagine.',
    tooLarge: 'Această imagine este prea mare pentru acest browser. Alege o limită mai mică pentru latura lungă.',
    packing: 'Fișierele nu au putut fi puse laolaltă. Descarcă-le pe rând.',
  },
  before: 'Aceasta a fost făcută cu setările dinainte.',
  capped: 'Acest browser nu are loc pentru o imagine atât de mare, așa că a ieșit mai mică.',
  still: 'O animație devine o imagine statică.',
  clean: 'Fișierele noi nu păstrează nimic de la cameră, de exemplu locul unde a fost făcută fotografia.',
};

export default texts;
