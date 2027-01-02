import type { Texts } from './en.ts';

const move = 'Mută cu săgețile de pe tastatură, iar cu Shift în pași mai mari.';
const leave = 'Delete șterge, iar Esc te duce înapoi la instrumente.';

const texts: Texts = {
  dropTitle: 'Lipește o captură de ecran cu ⌘V sau Ctrl+V, ori trage aici o imagine',
  choose: 'Alege o imagine',
  paste: 'Lipește',
  local: 'Imaginea rămâne în browserul tău. Nu este încărcată nicăieri.',
  openFailed: 'Acest browser nu poate deschide imaginea. Încearcă PNG sau JPG.',
  nothingToPaste: 'Nu există o imagine copiată sau browserul nu permite accesul la ea. Încearcă ⌘V sau Ctrl+V.',
  tools: {
    select: 'Selectează', arrow: 'Săgeată', box: 'Chenar', ellipse: 'Cerc', marker: 'Evidențiere',
    pen: 'Creion', text: 'Text', step: 'Număr', hide: 'Ascunde', crop: 'Decupează',
  },
  hints: {
    select: 'Fă clic pe un element ca să-l muți sau să-l modifici.',
    arrow: 'Trage spre ceea ce vrei să indici.',
    box: 'Trage în jurul unei părți din imagine.',
    ellipse: 'Trage în jurul unei părți din imagine.',
    marker: 'Trage peste ceea ce vrei să evidențiezi.',
    pen: 'Desenează liber.',
    text: 'Fă clic unde vrei să scrii.',
    step: 'Fă clic ca să pui numărul următor.',
    hide: 'Trage peste ceea ce nu trebuie să se vadă. Zona este acoperită complet și nu poate fi recuperată din imaginea finală.',
    crop: 'Trage în jurul părții pe care o păstrezi.',
  },
  twoFingers: 'Cu două degete muți imaginea.',

  opposite: {
    click: 'Acum fă clic pe colțul opus. Esc anulează.',
    tap: 'Acum atinge colțul opus.',
  },
  target: {
    click: 'Acum fă clic pe ce trebuie să indice săgeata. Esc anulează.',
    tap: 'Acum atinge ce trebuie să indice săgeata.',
  },

  keys: {
    put: 'Fără mouse: apasă Enter și apare la mijloc.',
    crop: 'Fără mouse: apasă Enter și la mijloc apare un cadru.',
    select: 'Fără mouse: ajungi la el cu tasta Tab.',
    pen: 'Ca să desenezi, ai nevoie de mouse, deget sau stilou.',
    typing: 'Apasă Esc când ai terminat.',
    arrow: `${move} Cu Tab ajungi la cele două capete. ${leave}`,
    area: `${move} Cu Tab ajungi la colțuri. ${leave}`,
    text: `Enter deschide textul. ${move} ${leave}`,
    other: `${move} ${leave}`,
    frame: `${move} Cu Tab ajungi la colțuri. Enter decupează imaginea, iar Esc o lasă așa cum este.`,
    handle: move,
  },
  names: { marker: 'Evidențiere', pen: 'Linie cu creionul', step: (n: number) => `Numărul ${n}`, hide: 'Parte ascunsă', frame: 'Partea păstrată' },
  ends: ['Început', 'Vârf'],
  corners: ['Colțul din stânga sus', 'Colțul din dreapta sus', 'Colțul din dreapta jos', 'Colțul din stânga jos'],
  removed: 'Șters.',
  cropped: 'Imaginea este decupată.',
  colors: { red: 'Roșu', yellow: 'Galben', green: 'Verde', blue: 'Albastru', black: 'Negru', white: 'Alb' },
  sizes: ['Subțire', 'Mediu', 'Gros'],
  undo: 'Anulează',
  redo: 'Refă',
  remove: 'Șterge',
  uncrop: 'Readu imaginea întreagă',
  other: 'Altă imagine',
  copy: 'Copiază',
  copied: 'Copiat',
  copyFailed: 'Browserul nu a permis copierea. Descarcă imaginea.',
  download: 'Descarcă',
  downloadFailed: 'Imaginea nu a putut fi salvată. Modificările sunt încă aici. Încearcă să decupezi o parte mai mică.',
  tooLarge: 'Această imagine este prea mare pentru acest browser. Modificările sunt încă aici. Încearcă să decupezi o parte mai mică.',
  capped: 'Acest browser nu are loc pentru o imagine atât de mare, așa că a ieșit mai mică.',
  tooLong: 'Textul este prea lung pentru imagine, iar sfârșitul lui va lipsi. Scurtează-l.',
  unsaved: 'Ai modificări necopiate și nedescărcate. Renunți la ele?',
  canvas: 'Imagine cu adnotări',
};

export default texts;
