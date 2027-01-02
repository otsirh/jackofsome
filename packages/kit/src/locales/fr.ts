import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'Copier',
  copied: 'Copié',
  copyFailed: 'Échec',
  undone: 'Annulé.',
  redone: 'Rétabli.',
  openFile: 'Ouvrir un fichier',
  opening: 'Ouverture…',
  clear: 'Effacer',
  earlier: 'Votre texte précédent n’est pas perdu.',
  bringBack: 'Le récupérer',
  onlyPart: (file: string) => `Ce texte est trop volumineux pour être modifié ici${file && ` (${file})`}. Le champ n’en montre qu’une partie, mais tout le reste de la page utilise le texte entier.`,
  show: 'Voir',
  close: 'Fermer',
  notText: 'Ce n’est pas un fichier texte.',
  notOpened: 'Ce navigateur n’a pas pu ouvrir le fichier. Rechargez la page et réessayez. Si cela ne suffit pas, mettez le navigateur à jour ou utilisez-en un autre.',
  saveFirst: 'Si vous travaillez sur quelque chose, enregistrez-le avant de recharger.',
  outdated: 'Le fichier a été créé sans vos dernières modifications. Téléchargez-le de nouveau.',
  onlyTaken: (names: string, count: number) =>
    `Ici, on ne peut ouvrir ${count > 1 ? 'que deux fichiers' : 'qu’un fichier'} à la fois. Tout a été laissé de côté, sauf ${names}.`,
  others: (count: number) => `${count} autres`,
  fileFailures: {
    folder: 'C’est un dossier. Ouvrez-le et déposez le fichier dont vous avez besoin.',
    noRoom: 'Ce fichier est trop volumineux pour ce navigateur. Essayez avec un autre navigateur ou un fichier plus petit.',
    nothing: 'Ce dossier ne contient rien qui puisse s’ouvrir ici.',
    tooMany: 'Ce dossier et ses sous-dossiers contiennent trop de fichiers. Déposez un dossier plus petit, ou seulement les fichiers dont vous avez besoin.',
    unreadable: 'Le fichier n’a pas pu être lu. Il a peut-être été déplacé, supprimé ou modifié depuis qu’il a été choisi. Choisissez-le à nouveau.',
  },
  late: (count: number) => (count > 1
    ? 'Les fichiers ne sont pas encore arrivés. Ils sont peut-être en route depuis le cloud ou un autre ordinateur. Nous continuerons avec eux dès qu’ils seront là.'
    : 'Le fichier n’est pas encore arrivé. Il est peut-être en route depuis le cloud ou un autre ordinateur. Nous continuerons avec lui dès qu’il sera là.'),
  fileList: {
    download: 'Télécharger',
    downloadAll: 'Tout télécharger',
    share: 'Partager',
    packing: 'Préparation…',
    packingFailed: 'Les fichiers n’ont pas pu être regroupés. Téléchargez-les un par un.',
    remove: 'Retirer',
    waiting: 'En attente…',
    before: 'Ceci a été fait avec les réglages précédents.',
    now: 'maintenant',
    becomes: (before, after) => `${before}, maintenant ${after}`,
  },
  characters: {
    tab: 'tabulation',
    noBreak: (code: string) => `espace insécable (${code})`,
    space: (code: string) => `espace spécial (${code})`,
    unseen: (code: string) => `caractère invisible (${code})`,
    other: (code: string) => `caractère spécial (${code})`,
    wide: 'forme large',
    narrow: 'forme étroite',
  },
};

export default texts;
