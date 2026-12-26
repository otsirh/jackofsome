import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  input: 'JSON',
  placeholder: 'Collez du JSON ou déposez un fichier ici',
  tree: 'Arborescence',
  formatted: 'Mis en forme',
  minified: 'Une ligne',
  download: 'Télécharger',
  hint: 'Cliquez sur une ligne pour copier son chemin ou sa valeur.',
  copyPath: 'Copier le chemin',
  copyValue: 'Copier la valeur',
  empty: 'Le JSON mis en forme apparaîtra ici.',
  valid: 'JSON valide',
  duplicates: (keys: string) => `Clés répétées dans un même objet : ${keys}. La plupart des programmes ne gardent que la dernière valeur.`,
  where: (line: number, column: number) => `Ligne ${line}, colonne ${column}`,
  show: 'Voir dans le texte',
  more: (count: number) => `Afficher ${count} de plus`,
  missing: (count: number) => plural('fr', count, { one: `${count} de plus n’est pas imprimé`, other: `${count} de plus ne sont pas imprimés` }),
  beginning: 'Ce n’est que le début du texte. « Copier » et « Télécharger » vous le donnent en entier.',
  moreText: 'Afficher plus',
  count: {
    object: (n: number) => plural('fr', n, { one: `${n} clé`, other: `${n} clés` }),
    array: (n: number) => plural('fr', n, { one: `${n} élément`, other: `${n} éléments` }),
  },
  expand: 'Développer',
  collapse: 'Réduire',
  root: 'tout',
  problems: {
    empty: () => '',
    'unexpected-end': () => 'Le texte s’arrête avant la fin du JSON. Il manque un crochet ou une accolade fermante, ou une valeur.',
    unexpected: (found: string) => `« ${found} » ne peut pas se trouver ici.`,
    'trailing-comma': () => 'Il y a une virgule en trop après le dernier élément.',
    'missing-comma': () => 'Il manque une virgule avant cet endroit.',
    'missing-colon': () => 'Il manque un deux-points entre la clé et sa valeur.',
    'single-quotes': (found: string) => `Le guillemet ${found} ne fonctionne pas en JSON. Il faut un guillemet double droit : "`,
    'unquoted-key': () => 'La clé doit être entre guillemets doubles.',
    comment: () => 'Le JSON ne peut pas contenir de commentaires.',
    'unclosed-string': () => 'Ce texte n’a pas de guillemet fermant sur la même ligne.',
    'control-character': () => 'Le texte contient une tabulation ou un autre caractère invisible. Écrivez-le \\t ou similaire.',
    'bad-escape': () => 'Combinaison non valide après \\. La barre oblique inverse elle-même s’écrit \\\\.',
    'bad-number': () => 'Ce nombre n’est pas écrit correctement.',
    'extra-content': () => 'Il y a encore du texte après la fin du JSON.',
    'too-deep': () => 'L’imbrication est trop profonde pour être affichée ici.',
  },
};

export default texts;
