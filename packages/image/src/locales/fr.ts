import type { Texts } from './en.ts';

const texts: Texts = {
  cutOff: 'Le fichier n’est pas complet : il manque une partie de l’image. Téléchargez-le ou copiez-le à nouveau.',
  refused: 'Ce navigateur ne laisse pas le site relire ce qu’il a dessiné. L’image aurait été fausse, elle n’a donc pas été créée.',
  allow: 'Autorisez ce site à utiliser les données d’image du canevas (canvas) et réessayez. Si le navigateur ne le demande pas de lui-même, cliquez sur la petite icône d’image au début de la barre d’adresse.',
  still: 'Ce n’est toujours pas autorisé. Si le navigateur ne demande rien et ne montre pas cette icône, utilisez un autre navigateur.',
  again: 'Réessayer',
};

export default texts;
