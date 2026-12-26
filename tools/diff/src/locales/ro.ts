import { plural } from '@jackofsome/kit';
import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'Versiunea veche',
  right: 'Versiunea nouă',
  placeholder: 'Lipește text sau trage un fișier aici',
  swap: 'Inversează',
  ignoreCase: 'Ignoră majusculele și minusculele',
  ignoreSpaces: 'Ignoră spațiile',
  split: 'Alăturat',
  unified: 'O coloană',
  empty: 'Pune text în ambele părți ca să vezi diferențele.',
  identical: 'Textele sunt exact la fel.',
  equivalent: 'Nu există diferențe de afișat. Textele diferă doar la finalurile de rând sau în ceea ce ai ales să ignori.',
  none: 'Nu există diferențe de afișat.',
  inPieces: (letter: string, lines: string) => `Unele litere, de exemplu „${letter}”, sunt un singur caracter într-o versiune și mai multe în cealaltă (rânduri din versiunea nouă: ${lines}). Pentru cine citește sunt la fel, dar un program le poate deosebi.`,
  besides: 'În rest, textele diferă doar la finalurile de rând sau în ceea ce ai ales să ignori.',
  tooDifferent: 'Textele sunt prea mari și prea diferite ca să fie comparate aici. Încearcă o parte mai mică.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && plural('ro', changed, { one: `${changed} rând modificat`, few: `${changed} rânduri modificate`, other: `${changed} de rânduri modificate` }),
      added && `adăugate: ${added}`,
      removed && `eliminate: ${removed}`,
    ].filter(Boolean).join(', '),
  folded: (count: number) =>
    plural('ro', count, {
      one: `Arată încă ${count} rând neschimbat`,
      few: `Arată încă ${count} rânduri neschimbate`,
      other: `Arată încă ${count} de rânduri neschimbate`,
    }),
  more: (count: number) =>
    plural('ro', count, { one: `Arată încă ${count} rând`, few: `Arată încă ${count} rânduri`, other: `Arată încă ${count} de rânduri` }),
  unchanged: (count: number) => plural('ro', count, { one: `${count} rând neschimbat`, few: `${count} rânduri neschimbate`, other: `${count} de rânduri neschimbate` }),
  missing: (count: number) => plural('ro', count, { one: `Încă ${count} rând nu a fost imprimat`, few: `Încă ${count} rânduri nu au fost imprimate`, other: `Încă ${count} de rânduri nu au fost imprimate` }),
  kinds: { changed: 'Modificat', added: 'Adăugat', removed: 'Eliminat' },
};

export default texts;
