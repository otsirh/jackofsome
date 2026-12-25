import { plural } from '@jackofsome/kit';
import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'Trage un fișier și gata',
  lead: 'Fără instalare, fără cont, fără plată. Fișierele sunt prelucrate în browser și nu sunt încărcate nicăieri.',
  drop: 'Trage fișierele aici',
  choose: 'Alege fișiere',
  word: 'Fișierele Word nu pot fi deschise încă aici. Deschide-l în Word, Pages sau Google Docs, salvează-l ca PDF și trage-l din nou.',
  office: 'Încă nu există un instrument pentru acest tip de fișier. Deschide-l în programul în care a fost creat, salvează-l ca PDF și trage-l din nou.',
  image: 'Încă nu există un instrument pentru acest tip de imagine. Deschide-o în alt program, salveaz-o ca PDF, JPG sau PNG și trage-o din nou.',
  unsupported: 'Încă nu există un instrument pentru acest tip de fișier.',
  unsupportedTogether: 'Niciun instrument nu poate deschide aceste fișiere împreună. Încearcă pe rând.',
  which: (name: string, count: number) =>
    count > 1
      ? plural('ro', count, { few: `Ce facem cu aceste ${count} fișiere?`, other: `Ce facem cu aceste ${count} de fișiere?` })
      : `Ce facem cu ${name}?`,
  onlyTaken: (names: string, count: number) =>
    `Aici poți deschide doar câte ${count > 1 ? 'două fișiere' : 'un fișier'} o dată. Totul în afară de ${names} a fost lăsat deoparte.`,
  leftOut: (names: string, count: number) =>
    `Acest instrument nu poate deschide ${names}, așa că ${count > 1 ? 'au fost lăsate' : 'a fost lăsat'} deoparte.`,
  others: (count: number) => `încă ${count}`,
  tools: 'Instrumente',
  loading: 'Se încarcă…',
  notFound: 'Această pagină nu există.',
  home: 'Înapoi la început',
  notYet: 'Limba nu s-a schimbat încă.',
  saveFirst: 'Dacă lucrezi la ceva, salvează înainte de a reîncărca.',
  licenses: 'Licențe open source',
};

export default texts;
