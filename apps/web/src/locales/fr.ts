import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'Déposez un fichier, c’est réglé',
  lead: 'Rien à installer, sans compte, sans paiement. Les fichiers sont traités dans votre navigateur et ne sont jamais envoyés.',
  drop: 'Déposez des fichiers ici',
  choose: 'Choisir des fichiers',
  word: 'Les fichiers Word ne s’ouvrent pas encore ici. Ouvrez-le dans Word, Pages ou Google Docs, enregistrez-le en PDF et déposez-le à nouveau.',
  office: 'Il n’y a pas encore d’outil pour ce type de fichier. Ouvrez-le dans le logiciel qui a servi à le créer, enregistrez-le en PDF et déposez-le à nouveau.',
  image: 'Il n’y a pas encore d’outil pour ce type d’image. Ouvrez-la dans un autre logiciel, enregistrez-la en PDF, JPG ou PNG et déposez-la à nouveau.',
  unsupported: 'Il n’y a pas encore d’outil pour ce type de fichier.',
  unsupportedTogether: 'Aucun outil ne peut ouvrir ces fichiers ensemble. Essayez un par un.',
  which: (name: string, count: number) => (count > 1 ? `Que faire de ces ${count} fichiers ?` : `Que faire de ${name} ?`),
  onlyTaken: (names: string, count: number) =>
    `Ici, on ne peut ouvrir ${count > 1 ? 'que deux fichiers' : 'qu’un fichier'} à la fois. Tout a été laissé de côté, sauf ${names}.`,
  leftOut: (names: string, count: number) =>
    `Cet outil ne peut pas ouvrir ${names}, qui ${count > 1 ? 'ont donc été laissés' : 'a donc été laissé'} de côté.`,
  others: (count: number) => `${count} autres`,
  tools: 'Outils',
  loading: 'Chargement…',
  notFound: 'Cette page n’existe pas.',
  home: 'Retour à l’accueil',
  notYet: 'La langue n’a pas encore changé.',
  saveFirst: 'Si vous travaillez sur quelque chose, enregistrez-le avant de recharger.',
  licenses: 'Licences open source',
};

export default texts;
