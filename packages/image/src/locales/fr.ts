import type { Texts } from './en.ts';

const texts: Texts = {
  cutOff: 'Le fichier n’est pas complet : il manque une partie de l’image. Téléchargez-le ou copiez-le à nouveau.',
  mistake: 'Ce dessin contient une erreur, les navigateurs ne peuvent donc pas l’afficher. Ouvrez-le dans le programme qui l’a créé et enregistrez-le à nouveau.',
  endless: 'Ce dessin répète ses éléments tellement de fois que le navigateur n’en finirait jamais. Enregistrez-le au format PNG dans le programme qui l’a créé.',
  blank: 'Il n’y a rien à voir dans ce dessin.',
  lacksPictures: 'Certaines images de ce dessin sont dans d’autres fichiers, qui ne sont pas ici. Incorporez-les dans le programme qui a créé le dessin et enregistrez-le à nouveau.',
  lacksFonts: (names: string, count: number) =>
    `Ce navigateur n’a pas ${count > 1 ? 'les polices' : 'la police'} ${names}, le texte de ce dessin a donc un autre aspect. Vectorisez le texte (convertissez-le en courbes) dans le programme qui a créé le dessin et enregistrez-le à nouveau.`,
  animated: 'Une animation devient une image fixe.',
  refused: 'Ce navigateur ne laisse pas le site relire ce qu’il a dessiné. L’image aurait été fausse, elle n’a donc pas été créée.',
  allow: 'Autorisez ce site à utiliser les données d’image du canevas (canvas) et réessayez. Si le navigateur ne le demande pas de lui-même, cliquez sur la petite icône d’image au début de la barre d’adresse.',
  still: 'Ce n’est toujours pas autorisé. Si le navigateur ne demande rien et ne montre pas cette icône, utilisez un autre navigateur.',
  again: 'Réessayer',
};

export default texts;
