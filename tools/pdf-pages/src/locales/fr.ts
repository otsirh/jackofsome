import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  dropTitle: 'Déposez des PDF et des photos ici',
  choose: 'Choisir des fichiers',
  local: 'Les fichiers restent dans votre navigateur. Ils ne sont jamais envoyés.',
  opening: 'Ouverture…',
  goOnWithout: (count: number) => (count > 1 ? 'Continuer sans eux' : 'Continuer sans lui'),
  failures: {
    word: 'C’est un fichier Word. Enregistrez-le en PDF et ajoutez-le à nouveau.',
    xfa: 'Seul Adobe Reader peut ouvrir ce formulaire. Imprimez-le en PDF depuis celui-ci et ajoutez le nouveau fichier.',
    'no-pages': 'Aucune page n’a été trouvée dans ce PDF. Recréez-le ou demandez qu’on vous en envoie un nouveau.',
    invalid: 'Impossible de l’ouvrir en tant que PDF. Il est peut-être endommagé ou d’un autre type. S’il s’ouvre dans un autre programme, imprimez-le en PDF depuis celui-ci et ajoutez le nouveau fichier.',
    image: 'Ce navigateur ne peut pas ouvrir cette image. Essayez un JPG ou un PNG.',
  },
  add: 'Ajouter',
  selectAll: 'Tout sélectionner',
  selectNone: 'Désélectionner',
  selected: (count: number) => `Sélection : ${count}`,
  rotate: 'Pivoter',
  turned: 'Pivoté vers la droite.',
  remove: 'Supprimer',
  removed: 'Supprimé.',
  keep: 'Ne garder que la sélection',
  undo: 'Annuler',
  redo: 'Rétablir',
  download: 'Télécharger le PDF',
  saving: 'Enregistrement…',
  hint: 'Faites glisser les pages pour les réorganiser. Sur téléphone, appuyez longuement, puis faites glisser.',
  empty: 'Il ne reste aucune page.',
  page: (number: number) => `Page ${number}`,
  from: (name: string, page: number) => `${name}, p. ${page}`,
  earlier: 'Déplacer vers le début',
  later: 'Déplacer vers la fin',
  dragging: (count: number) => plural('fr', count, { one: `${count} page`, other: `${count} pages` }),
  digitallySigned: 'L’un des fichiers a une signature numérique. Elle n’est plus valide dans le nouveau fichier, même si elle y est encore visible.',
  unlocked: 'Le fichier téléchargé n’aura pas de mot de passe. Faites attention à qui vous l’envoyez.',
  attached: (names: string, count: number) => (count === 1
    ? `Un fichier joint n’apparaît sur aucune page : ${names}. Il n’entre dans le nouveau fichier que si vous l’incluez, car il peut révéler ce qui se trouvait sur une page supprimée.`
    : `Des fichiers joints n’apparaissent sur aucune page : ${names}. Ils n’entrent dans le nouveau fichier que si vous les incluez, car ils peuvent révéler ce qui se trouvait sur une page supprimée.`),
  include: 'Inclure dans le nouveau fichier',
  saveFailed: 'Impossible d’enregistrer le fichier. Vos pages sont toujours là.',
  sourceFailed: (name: string) => `Impossible d’inclure ${name}. Supprimez ses pages et réessayez.`,
  stillThere: (pages: string, count: number) => `${count > 1 ? `Les pages ${pages} contiennent` : `La page ${pages} contient`} encore une partie d’une page supprimée. Elle ne se voit pas, mais la personne qui reçoit le fichier peut l’en extraire.`,
  asPicture: 'Enregistrée sous forme d’image, la page garde le même aspect et ne contient rien d’autre. En revanche, son texte ne pourra plus être sélectionné et ses liens ne fonctionneront plus.',
  savePicture: 'Enregistrer comme image',
  downloadAnyway: 'Télécharger tel quel',
  shareAnyway: 'Partager tel quel',
  unsaved: 'Vos pages n’ont pas été téléchargées. Les abandonner ?',
};

export default texts;
