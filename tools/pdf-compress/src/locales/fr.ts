import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  dropTitle: 'Déposez des PDF ici',
  choose: 'Choisir des PDF',
  local: 'Les fichiers restent dans votre navigateur. Ils ne sont jamais envoyés.',
  opening: 'Ouverture…',
  failures: {
    word: 'C’est un fichier Word. Enregistrez-le en PDF et ajoutez-le à nouveau.',
    xfa: 'Seul Adobe Reader peut ouvrir ce formulaire. Imprimez-le en PDF depuis celui-ci et ajoutez le nouveau fichier.',
    'no-pages': 'Aucune page n’a été trouvée dans ce PDF. Recréez-le ou demandez qu’on vous en envoie un nouveau.',
    invalid: 'Impossible de l’ouvrir en tant que PDF. Il est peut-être endommagé ou d’un autre type. S’il s’ouvre dans un autre programme, imprimez-le en PDF depuis celui-ci et ajoutez le nouveau fichier.',
  },
  limit: 'Fichier jusqu’à',
  unreadable: (example: string) => `Impossible de lire cette taille. Écrivez-la ainsi : ${example}.`,
  other: 'Autre fichier',
  add: 'Ajouter des PDF',
  enterPassword: 'Saisir le mot de passe',
  pages: (count: number) => plural('fr', count, { one: `${count} page`, other: `${count} pages` }),
  askLimit: 'Indiquez la taille maximale que le fichier peut avoir.',
  askLimitEach: 'Indiquez la taille maximale que chaque fichier peut avoir.',
  already: 'Le fichier est déjà assez petit.',
  working: 'En cours…',
  progress: (attempt: number, picture: number, pictures: number) => `Essai ${attempt} : image ${picture} sur ${pictures}`,
  recoded: (count: number) => plural('fr', count, { one: `${count} image a été enregistrée à nouveau, en plus petit.`, other: `${count} images ont été enregistrées à nouveau, en plus petit.` }),
  lossless: 'Rien n’a été perdu : le fichier a seulement été enregistré de façon plus compacte.',
  short: (limit: string) => `Impossible de descendre jusqu’à ${limit}. C’est le plus petit que l’on puisse obtenir.`,
  cannot: 'Ce fichier ne peut pas être réduit.',
  rest: (size: string) => `${size} du fichier sont du texte, des polices, des dessins et des images de types qui restent tels quels.`,
  floor: 'Les images sont aussi petites que cet outil les rend. Plus petites encore, les petits caractères ne seraient plus lisibles.',
  gaveUp: 'Certaines images n’ont pas pu être enregistrées à nouveau : le navigateur manque peut-être de mémoire. Essayez un autre navigateur ou un ordinateur.',
  broken: (count: number) => plural('fr', count, { one: `${count} image du fichier est incomplète ou endommagée, elle est donc restée telle quelle.`, other: `${count} images du fichier sont incomplètes ou endommagées, elles sont donc restées telles quelles.` }),
  failed: 'Le fichier n’a pas pu être réduit. S’il s’ouvre dans un autre programme, imprimez-le en PDF depuis celui-ci et ajoutez le nouveau fichier, ou utilisez un autre navigateur.',
  privateCopy: 'Le programme qui a créé ce fichier y garde aussi sa propre copie de travail. Le nouveau fichier ne la reprend pas. Les pages ont le même aspect, mais conservez l’original pour de futures modifications.',
  digitallySigned: 'Ce fichier a une signature numérique. Elle n’est plus valide dans le nouveau fichier, même si elle y est encore visible.',
  unlocked: 'Le fichier téléchargé n’aura pas de mot de passe. Faites attention à qui vous l’envoyez.',
  kept: 'Le texte reste du texte : on peut toujours y chercher et le copier. Seules les images du fichier sont enregistrées à nouveau, avec moins de pixels et un peu moins de finesse.',
};

export default texts;
