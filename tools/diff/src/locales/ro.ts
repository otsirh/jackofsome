import { plural } from '@jackofsome/kit';
import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'Versiunea veche',
  right: 'Versiunea nouă',
  placeholder: 'Lipește text sau trage un fișier aici',
  swap: 'Inversează',
  swapped: 'Inversate.',
  ignoreCase: 'Ignoră majusculele și minusculele',
  ignoreSpaces: 'Ignoră spațiile',
  split: 'Alăturat',
  unified: 'O coloană',
  empty: 'Pune text în ambele părți ca să vezi diferențele.',
  identical: 'Textele sunt exact la fel.',
  filesDiffer: 'Textele sunt exact la fel, dar fișierele nu.',
  equivalent: 'Nu există diferențe de afișat. Textele diferă doar prin caracterele de sfârșit de rând sau prin ceea ce ai ales să ignori.',
  none: 'Nu există diferențe de afișat.',
  inPieces: (letter: string, lines: string) => `Unele litere, de exemplu „${letter}”, sunt salvate diferit în cele două versiuni (rânduri din versiunea nouă: ${lines}). Pentru cine citește sunt la fel, dar un program le poate deosebi.`,
  besides: 'În rest, textele diferă doar prin caracterele de sfârșit de rând sau prin ceea ce ai ales să ignori.',
  lineEnds: (lines: string) => `Și caracterele de sfârșit de rând diferă (rânduri din versiunea nouă: ${lines}).`,
  mark: (isNew: boolean) => `Doar versiunea ${isNew ? 'nouă' : 'veche'} începe cu un marcaj al ordinii octeților (BOM). El le spune programelor cum să citească fișierul și nu se vede în text. Unele programe au nevoie de el, iar altele dau eroare din cauza lui.`,
  encodings: (older: string, newer: string) => `Fișierele au codificări diferite: versiunea veche a fost citită ca ${older}, iar cea nouă ca ${newer}. Un program care le confundă afișează litere greșite.`,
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
  missing: (count: number) => plural('ro', count, { one: `Încă ${count} rând nu a fost tipărit`, few: `Încă ${count} rânduri nu au fost tipărite`, other: `Încă ${count} de rânduri nu au fost tipărite` }),
  kinds: { changed: 'Modificat', added: 'Adăugat', removed: 'Eliminat' },
};

export default texts;
