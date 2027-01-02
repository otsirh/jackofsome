import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  left: 'Ancienne version',
  right: 'Nouvelle version',
  placeholder: 'Collez du texte ou déposez un fichier ici',
  swap: 'Inverser',
  swapped: 'Inversés.',
  ignoreCase: 'Ignorer majuscules et minuscules',
  ignoreSpaces: 'Ignorer les espaces',
  split: 'Côte à côte',
  unified: 'Une colonne',
  empty: 'Ajoutez du texte des deux côtés pour voir les différences.',
  identical: 'Les textes sont strictement identiques.',
  filesDiffer: 'Les textes sont strictement identiques, mais pas les fichiers.',
  equivalent: 'Aucune différence à afficher. Les textes ne diffèrent que par les fins de ligne ou par ce que vous avez choisi d’ignorer.',
  none: 'Aucune différence à afficher.',
  inPieces: (letter: string, lines: string) => `Certaines lettres, comme « ${letter} », sont enregistrées différemment dans les deux versions (lignes de la nouvelle version : ${lines}). À la lecture, elles sont identiques, mais un programme peut les distinguer.`,
  besides: 'À part cela, les textes ne diffèrent que par les fins de ligne ou par ce que vous avez choisi d’ignorer.',
  lineEnds: (lines: string) => `Les fins de ligne diffèrent aussi (lignes de la nouvelle version : ${lines}).`,
  mark: (isNew: boolean) => `Seule ${isNew ? 'la nouvelle' : 'l’ancienne'} version commence par une marque d’ordre des octets (BOM). Elle indique aux programmes comment lire le fichier et ne se voit pas dans le texte. Certains programmes en ont besoin, d’autres échouent à cause d’elle.`,
  encodings: (older: string, newer: string) => `Les fichiers n’ont pas le même encodage : l’ancienne version a été lue en ${older}, la nouvelle en ${newer}. Un programme qui prend l’un pour l’autre affiche de mauvaises lettres.`,
  tooDifferent: 'Les textes sont trop grands et trop différents pour être comparés ici. Essayez avec une partie plus petite.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && plural('fr', changed, { one: `${changed} ligne modifiée`, other: `${changed} lignes modifiées` }),
      added && plural('fr', added, { one: `${added} ajoutée`, other: `${added} ajoutées` }),
      removed && plural('fr', removed, { one: `${removed} supprimée`, other: `${removed} supprimées` }),
    ].filter(Boolean).join(', '),
  folded: (count: number) =>
    plural('fr', count, { one: `Afficher ${count} autre ligne identique`, other: `Afficher ${count} autres lignes identiques` }),
  more: (count: number) => plural('fr', count, { one: `Afficher ${count} autre ligne`, other: `Afficher ${count} autres lignes` }),
  unchanged: (count: number) => plural('fr', count, { one: `${count} ligne identique`, other: `${count} lignes identiques` }),
  missing: (count: number) => plural('fr', count, { one: `${count} autre ligne n’est pas imprimée`, other: `${count} autres lignes ne sont pas imprimées` }),
  kinds: { changed: 'Modifiée', added: 'Ajoutée', removed: 'Supprimée' },
};

export default texts;
