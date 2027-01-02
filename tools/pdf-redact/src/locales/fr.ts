import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Déposez un PDF ici',
  choose: 'Choisir un PDF',
  local: 'Le fichier reste dans votre navigateur. Il n’est jamais envoyé.',
  why: 'Un rectangle noir dessiné sur du texte ne le supprime pas : le texte reste dans le fichier et peut toujours être copié. Ici, chaque page que vous marquez est redessinée sous forme d’image : il ne reste rien sous les rectangles.',
  opening: 'Ouverture…',
  openErrors: {
    invalid: 'Impossible d’ouvrir ce fichier en tant que PDF. Il est peut-être endommagé ou d’un autre type. S’il s’ouvre dans un autre programme, imprimez-le en PDF depuis celui-ci et essayez le nouveau fichier.',
    word: 'C’est un fichier Word. Ouvrez-le dans Word, Pages ou Google Docs, enregistrez-le en PDF et déposez-le ici.',
    xfa: 'C’est un formulaire XFA, que seul Adobe Reader peut ouvrir. Imprimez-le en PDF depuis celui-ci et essayez le nouveau fichier.',
    'no-pages': 'Aucune page n’a été trouvée dans ce PDF. Recréez-le ou demandez qu’on vous en envoie un nouveau.',
  },

  box: 'Rectangle',
  remove: 'Supprimer',
  corners: ['Coin supérieur gauche', 'Coin supérieur droit', 'Coin inférieur droit', 'Coin inférieur gauche'],
  removed: 'Supprimé.',
  /** What the keyboard does with a box, and with a corner of it. */
  keys: {
    box: 'Pour déplacer, utilisez les flèches du clavier, avec Maj à plus grands pas. Tab mène aux coins. Suppr efface, et Échap ramène aux outils.',
    corner: 'Pour déplacer, utilisez les flèches du clavier, avec Maj à plus grands pas.',
  },
  undo: 'Annuler',
  redo: 'Rétablir',
  zoomIn: 'Zoom avant',
  zoomOut: 'Zoom arrière',
  zoomFit: 'Ajuster à la largeur',
  otherFile: 'Autre fichier',
  download: 'Télécharger le PDF',
  redacting: (page: number, pages: number) => `Page ${page} sur ${pages}…`,
  checking: 'Vérification…',
  page: (n: number) => `Page ${n}`,
  becomesPicture: 'Devient une image',

  hint: 'Faites glisser sur ce qui doit disparaître. Sur un écran tactile, appuyez d’abord longuement, ou touchez « Rectangle » puis déplacez-le au bon endroit.',
  pictures: 'Une page avec un rectangle est enregistrée sous forme d’image : son texte ne peut plus être sélectionné ni recherché. Les pages sans rectangle restent telles quelles.',

  opposite: {
    click: 'Cliquez maintenant sur le coin opposé. Échap annule.',
    tap: 'Touchez maintenant le coin opposé.',
  },

  digitallySigned: 'Ce fichier a une signature numérique. Elle n’est plus valide dans le nouveau fichier.',
  unlocked: 'Le fichier téléchargé n’aura pas de mot de passe. Faites attention à qui vous l’envoyez.',
  unreadable: (pages: string, count: number) => (count > 1
    ? `Les pages ${pages} ne peuvent pas être lues entièrement : on ne sait donc pas ce qu’elles emportent avec elles. Placez aussi un rectangle sur chacune d’elles, même petit et dans un endroit vide : elles deviendront alors des images elles aussi.`
    : `La page ${pages} ne peut pas être lue entièrement : on ne sait donc pas ce qu’elle emporte avec elle. Placez-y aussi un rectangle, même petit et dans un endroit vide : elle deviendra alors une image elle aussi.`),
  undrawn: (page: number) => `Le fichier n’a pas été enregistré. La page ${page} ne peut pas être affichée en entier ici, et une partie de son contenu aurait été perdue. Imprimez le document en PDF depuis un autre programme et essayez le nouveau fichier.`,
  noRoom: 'Le navigateur a manqué de mémoire en dessinant une page. Fermez d’autres onglets et réessayez.',
  saveFailed: 'Impossible d’enregistrer le fichier. Vos rectangles sont toujours là. Réessayez.',
  unsaved: 'Vous avez des rectangles non téléchargés. Les abandonner ?',

  done: 'Téléchargé et vérifié',
  checked: 'Vérifié',
  nowPictures: (count: number) => (count === 1 ? '1 page est désormais une image, sans rien sous ses rectangles.' : `${count} pages sont désormais des images, sans rien sous leurs rectangles.`),
  alsoPictures: (count: number) => (count === 1
    ? '1 autre page est désormais une image. Elle contenait la même illustration qu’une page avec un rectangle : ce que vous avez couvert s’y trouvait donc encore, sans être visible.'
    : `${count} autres pages sont désormais des images. Elles contenaient la même illustration qu’une page avec un rectangle : ce que vous avez couvert s’y trouvait donc encore, sans être visible.`),
  changed: (count: number) => (count === 1
    ? '1 autre page est désormais une image. Sinon, elle n’aurait pas eu le même aspect dans le nouveau fichier.'
    : `${count} autres pages sont désormais des images. Sinon, elles n’auraient pas eu le même aspect dans le nouveau fichier.`),
  closed: 'Le nouveau fichier contient encore des fichiers joints ou d’autres données où la recherche est impossible. Ce que vous avez couvert peut aussi s’y trouver :',
  closedData: 'données d’un type inconnu',
  closedFiles: 'Ouvrez les fichiers joints et vérifiez-les vous-même.',
  closedNext: 'Si vous placez aussi un rectangle sur la même page, même petit et dans un endroit vide, et téléchargez de nouveau, elle devient une image et rien de tout cela ne passe dans le nouveau fichier.',
  fontTells: 'Il reste dans le nouveau fichier une police qui révèle quelles lettres se trouvaient sous les rectangles. Quelqu’un pourrait en déduire ce que vous avez couvert :',
  searched: 'Le texte qui se trouvait sous les rectangles a été recherché dans le nouveau fichier. Il n’y est plus :',
  searchedRest: 'Le texte qui se trouvait sous les rectangles a été recherché dans le reste du nouveau fichier. Il n’y est plus :',
  tooShort: 'Une lettre ou un chiffre isolé figure sur presque toutes les pages et n’a donc pas été recherché. Cherchez-les vous-même :',
  unread: 'Le fichier n’indique pas quelle lettre est « \ufffd », la recherche a donc pu manquer ces textes. Cherchez-les vous-même :',
  unreadOn: (pages: string, count: number) => `${count > 1 ? 'Aux pages' : 'À la page'} ${pages}, le fichier n’indique pas toujours de quelle lettre il s’agit, la recherche a donc pu manquer quelque chose. Vérifiez ${count > 1 ? 'ces pages' : 'cette page'} vous-même.`,
  nothingToSearch: 'Il n’y avait pas de texte à rechercher sous les rectangles : la page est un scan, ou les rectangles ne couvrent que des images et des endroits vides.',
  renamed: 'Le nom du fichier contenait ce que vous avez couvert : le nouveau fichier porte donc un autre nom.',
  blind: 'Le texte contenu dans les images et les pages scannées ne peut pas être recherché. Vérifiez-les vous-même.',
  dropped: 'Le nouveau fichier ne reprend ni le titre, ni l’auteur, ni les signets de l’original, ni les fichiers joints au document dans son ensemble. Les autres pages gardent tout ce qu’on y voit, y compris les commentaires et les champs remplis.',

  sticksOut: 'Une partie de ce que vous avez couvert reste visible',
  sticksOutWhy: 'Les rectangles ne couvrent ces textes qu’en partie, et ce qui dépasse peut suffire pour lire ou deviner le reste :',
  coverAllNext: 'Couvrez-les entièrement, puis téléchargez de nouveau.',
  coverAll: 'Couvrir entièrement',

  stillThere: 'Le même texte figure aussi ailleurs',
  stillThereWhy: 'Il ne reste rien sous les rectangles. Mais ce que vous avez couvert est aussi écrit ailleurs, où il reste lisible :',
  outOfSight: 'ailleurs dans le fichier, par exemple dans un tampon ou hors de la partie visible d’une page',
  stillThereNext: 'Couvrez-le là aussi, puis téléchargez de nouveau.',
  coverThere: 'Couvrir là aussi',
  coveredThere: (count: number) => `Rectangles ajoutés : ${count}. Vérifiez le résultat, puis téléchargez de nouveau.`,
  noneAdded: 'Aucun rectangle n’a été ajouté. S’il reste quelque chose à couvrir, couvrez-le vous-même, puis téléchargez de nouveau.',
  downloadAnyway: 'Télécharger tel quel',
  shareAnyway: 'Partager tel quel',

  unseen: 'Tout ne peut pas être affiché',
  unseenOn: (pages: string, count: number) => `${count > 1 ? 'Aux pages' : 'À la page'} ${pages}, quelque chose ne peut pas être affiché ici, vous ne l’avez donc peut-être pas vu. Cela reste dans le fichier que vous téléchargez. Ouvrez l’original dans un autre programme et regardez ${count > 1 ? 'ces pages' : 'cette page'}. Si quelque chose doit y disparaître, imprimez le document en PDF depuis ce programme et recommencez avec le nouveau fichier.`,
};

export default texts;
