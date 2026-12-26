import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  left: 'Ancienne version',
  right: 'Nouvelle version',
  placeholder: 'Collez du texte ou déposez un fichier ici',
  swap: 'Inverser',
  ignoreCase: 'Ignorer majuscules et minuscules',
  ignoreSpaces: 'Ignorer les espaces',
  split: 'Côte à côte',
  unified: 'Une colonne',
  empty: 'Ajoutez du texte des deux côtés pour voir les différences.',
  identical: 'Les textes sont strictement identiques.',
  equivalent: 'Aucune différence à afficher. Les textes ne diffèrent que par les fins de ligne ou par ce que vous avez choisi d’ignorer.',
  none: 'Aucune différence à afficher.',
  inPieces: (letter: string, lines: string) => `Certaines lettres, comme « ${letter} », sont un seul caractère dans une version et plusieurs dans l’autre (lignes de la nouvelle version : ${lines}). À la lecture, elles sont identiques, mais un programme peut les distinguer.`,
  besides: 'À part cela, les textes ne diffèrent que par les fins de ligne ou par ce que vous avez choisi d’ignorer.',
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
