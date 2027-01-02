import type { Texts } from './en.ts';

const move = 'Pour déplacer, utilisez les flèches du clavier, avec Maj à plus grands pas.';
const leave = 'Suppr efface, et Échap ramène aux outils.';

const texts: Texts = {
  dropTitle: 'Collez une capture avec ⌘V ou Ctrl+V, ou déposez une image ici',
  choose: 'Choisir une image',
  paste: 'Coller',
  local: 'L’image reste dans votre navigateur. Elle n’est jamais envoyée.',
  openFailed: 'Ce navigateur ne peut pas ouvrir cette image. Essayez un PNG ou un JPG.',
  nothingToPaste: 'Aucune image copiée, ou le navigateur n’y donne pas accès. Essayez ⌘V ou Ctrl+V.',
  tools: {
    select: 'Sélection', arrow: 'Flèche', box: 'Cadre', ellipse: 'Cercle', marker: 'Surligner',
    pen: 'Crayon', text: 'Texte', step: 'Numéro', hide: 'Masquer', crop: 'Rogner',
  },
  hints: {
    select: 'Cliquez sur un élément pour le déplacer ou le modifier.',
    arrow: 'Faites glisser vers ce que vous voulez montrer.',
    box: 'Faites glisser autour d’une partie de l’image.',
    ellipse: 'Faites glisser autour d’une partie de l’image.',
    marker: 'Faites glisser sur ce que vous voulez surligner.',
    pen: 'Dessinez librement.',
    text: 'Cliquez là où vous voulez écrire.',
    step: 'Cliquez pour placer le numéro suivant.',
    hide: 'Faites glisser sur ce qui ne doit pas être vu. La zone est entièrement couverte et ne peut pas être récupérée dans l’image finale.',
    crop: 'Faites glisser autour de la partie à garder.',
  },
  twoFingers: 'Déplacez l’image avec deux doigts.',

  opposite: {
    click: 'Cliquez maintenant sur le coin opposé. Échap annule.',
    tap: 'Touchez maintenant le coin opposé.',
  },
  target: {
    click: 'Cliquez maintenant sur ce que la flèche doit montrer. Échap annule.',
    tap: 'Touchez maintenant ce que la flèche doit montrer.',
  },

  keys: {
    put: 'Sans souris, appuyez sur Entrée et l’élément apparaît au milieu.',
    crop: 'Sans souris, appuyez sur Entrée et un cadre apparaît au milieu.',
    select: 'Sans souris, allez-y avec la touche Tab.',
    pen: 'Pour dessiner, il faut une souris, un doigt ou un stylet.',
    typing: 'Appuyez sur Échap quand vous avez terminé.',
    arrow: `${move} Tab mène à ses deux extrémités. ${leave}`,
    area: `${move} Tab mène aux coins. ${leave}`,
    text: `Entrée ouvre le texte. ${move} ${leave}`,
    other: `${move} ${leave}`,
    frame: `${move} Tab mène aux coins. Entrée rogne l’image, et Échap la laisse telle quelle.`,
    handle: move,
  },
  names: { marker: 'Surlignage', pen: 'Trait de crayon', step: (n: number) => `Numéro ${n}`, hide: 'Partie masquée', frame: 'Partie à garder' },
  ends: ['Début', 'Pointe'],
  corners: ['Coin supérieur gauche', 'Coin supérieur droit', 'Coin inférieur droit', 'Coin inférieur gauche'],
  removed: 'Supprimé.',
  cropped: 'L’image est rognée.',
  colors: { red: 'Rouge', yellow: 'Jaune', green: 'Vert', blue: 'Bleu', black: 'Noir', white: 'Blanc' },
  sizes: ['Fin', 'Moyen', 'Épais'],
  undo: 'Annuler',
  redo: 'Rétablir',
  remove: 'Supprimer',
  uncrop: 'Rétablir l’image entière',
  other: 'Autre image',
  copy: 'Copier',
  copied: 'Copié',
  copyFailed: 'Le navigateur n’a pas autorisé la copie. Téléchargez plutôt l’image.',
  download: 'Télécharger',
  downloadFailed: 'Impossible d’enregistrer l’image. Vos modifications sont toujours là. Essayez de rogner une partie plus petite.',
  tooLarge: 'Cette image est trop grande pour ce navigateur. Vos modifications sont toujours là. Essayez de rogner une partie plus petite.',
  capped: 'Ce navigateur n’a pas la place pour une image aussi grande : elle a donc été réduite.',
  tooLong: 'Le texte est trop long pour l’image, et la fin manquera. Raccourcissez-le.',
  unsaved: 'Vous avez des modifications non copiées ni téléchargées. Les abandonner ?',
  canvas: 'Image annotée',
};

export default texts;
