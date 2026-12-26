import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Déposez des images ici',
  choose: 'Choisir des images',
  local: 'Les images restent dans votre navigateur. Elles ne sont jamais envoyées.',
  format: 'Format',
  maxBytes: 'Fichier jusqu’à',
  maxSide: 'Grand côté jusqu’à',
  pixels: 'px',
  unreadable: (example: string) => `Impossible de lire cette taille. Écrivez-la ainsi : ${example}.`,
  add: 'Ajouter des images',
  download: 'Télécharger',
  downloadAll: 'Tout télécharger',
  packing: 'Préparation…',
  remove: 'Retirer',
  waiting: 'En attente…',
  working: 'En cours…',
  failures: {
    open: 'Ce navigateur ne peut pas ouvrir cette image.',
    tooLarge: 'Cette image est trop grande pour ce navigateur. Indiquez une limite plus petite pour le grand côté.',
    packing: 'Les fichiers n’ont pas pu être regroupés. Téléchargez-les un par un.',
  },
  before: 'Ceci a été fait avec les réglages précédents.',
  capped: 'Ce navigateur n’a pas la place pour une image aussi grande : elle a donc été réduite.',
  still: 'Une animation devient une image fixe.',
  clean: 'Les nouveaux fichiers ne gardent rien de l’appareil photo, par exemple le lieu de la prise de vue.',
};

export default texts;
