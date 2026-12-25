import { plural } from '@jackofsome/kit';
import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'Trage un fișier și gata',
  lead: 'Fără instalare, fără cont, fără plată. Fișierele sunt prelucrate în browser și nu sunt încărcate nicăieri.',
  drop: 'Trage fișierele aici',
  choose: 'Alege fișiere',
  word: 'Fișierele Word nu pot fi deschise încă aici. Deschide-l în Word, Pages sau Google Docs, salvează-l ca PDF și trage-l din nou.',
  unsupported: 'Încă nu există un instrument pentru acest tip de fișier.',
  unsupportedTogether: 'Niciun instrument nu poate deschide aceste fișiere împreună. Încearcă pe rând.',
  which: (name: string, count: number) =>
    count > 1
      ? plural('ro', count, { few: `Ce facem cu aceste ${count} fișiere?`, other: `Ce facem cu aceste ${count} de fișiere?` })
      : `Ce facem cu ${name}?`,
  tools: 'Instrumente',
  loading: 'Se încarcă…',
  crashed: 'Ceva s-a stricat. Reîncarcă pagina și încearcă din nou.',
  notFound: 'Această pagină nu există.',
  home: 'Înapoi la început',
  language: 'Limbă',
};

export default texts;
