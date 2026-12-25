import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'Copier',
  copied: 'Copié',
  copyFailed: 'Copie impossible',
  openFile: 'Ouvrir un fichier',
  clear: 'Effacer',
  notText: 'Ce n’est pas un fichier texte.',
  notOpened: 'Ce navigateur n’a pas pu ouvrir le fichier. Rechargez la page et réessayez. Si cela ne suffit pas, mettez le navigateur à jour ou utilisez-en un autre.',
  saveFirst: 'Si vous travaillez sur quelque chose, enregistrez-le avant de recharger.',
  fileFailures: {
    folder: 'C’est un dossier. Ouvrez-le et déposez le fichier dont vous avez besoin.',
    nothing: 'Ce dossier ne contient rien qui puisse s’ouvrir ici.',
    tooMany: 'Ce dossier et ses sous-dossiers contiennent trop de fichiers. Déposez un dossier plus petit, ou seulement les fichiers dont vous avez besoin.',
  },
};

export default texts;
