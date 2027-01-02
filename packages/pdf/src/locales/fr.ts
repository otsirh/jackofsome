import type { Texts } from './en.ts';

const texts: Texts = {
  title: 'Ce fichier est protégé par un mot de passe',
  password: 'Mot de passe',
  show: 'Afficher le mot de passe',
  wrong: 'Mot de passe incorrect. Réessayez.',
  open: 'Ouvrir',
  cancel: 'Annuler',
  otherLock: 'Ce PDF est protégé. Seuls certains programmes ou certaines personnes peuvent l’ouvrir, et aucun mot de passe ne l’ouvre ici. S’il s’ouvre chez vous dans un autre programme et que son propriétaire l’autorise, enregistrez-en depuis celui-ci une copie sans cette protection ou imprimez-le en PDF, puis ouvrez le nouveau fichier ici.',
  notYet: 'Cette page ne peut pas encore être affichée en entier.',
  unread: 'Un élément de cette page ne peut pas être affiché ici. Il reste dans le fichier.',
  unshown: 'Cette page ne peut pas être affichée ici. Son contenu reste dans le fichier.',
  pagesMissing: 'Ce PDF n’est pas complet : certaines pages manquent. Le nouveau fichier n’aura que celles qui restent. Si vous avez besoin des pages manquantes, téléchargez à nouveau le PDF ou demandez qu’on vous en envoie un autre.',
  print: 'Pour imprimer, téléchargez le PDF et imprimez ce fichier.',
  portfolio: 'Ce PDF est un porte-documents (portfolio) : ses documents sont des fichiers joints, et cet outil ne travaille que sur sa page de couverture. Enregistrez ceux dont vous avez besoin avec Adobe Reader, puis ouvrez-les ici.',
  wrapper: 'Ce PDF n’est qu’une page de couverture. Le document lui-même est à l’intérieur et il est protégé : seuls certains programmes ou certaines personnes peuvent l’ouvrir, mais pas cet outil. S’il s’ouvre chez vous dans un autre programme et que son propriétaire l’autorise, enregistrez-en depuis celui-ci une copie sans cette protection ou imprimez-le en PDF, puis ouvrez le nouveau fichier ici.',
  lockedFiles: 'Les fichiers joints à ce PDF sont protégés par un mot de passe. Ils ne seront pas dans le nouveau fichier, mais vous pouvez toujours les ouvrir depuis l’original, par exemple avec Adobe Reader.',
  formStopped: (pages: string, count: number) => `${count > 1 ? 'Aux pages' : 'À la page'} ${pages}, le formulaire ne fait plus tout lui-même, comme calculer un total. Si vous y modifiez quelque chose, corrigez aussi à la main ce qui en dépend.`,
};

export default texts;
