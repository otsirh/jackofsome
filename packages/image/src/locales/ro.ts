import type { Texts } from './en.ts';

const texts: Texts = {
  cutOff: 'Fișierul nu este complet: lipsește o parte din imagine. Descarcă-l sau copiază-l din nou.',
  mistake: 'În acest desen este o greșeală, de aceea browserele nu îl pot afișa. Deschide-l în programul cu care a fost făcut și salvează-l din nou.',
  endless: 'Acest desen își repetă părțile de atâtea ori, încât browserul nu l-ar termina niciodată. Salvează-l ca PNG în programul cu care a fost făcut.',
  blank: 'În acest desen nu se vede nimic.',
  lacksPictures: 'Unele imagini din acest desen sunt în alte fișiere, care nu sunt aici. Încorporează-le în programul cu care a fost făcut și salvează-l din nou.',
  lacksFonts: (names: string, count: number) =>
    `Acest browser nu are ${count > 1 ? 'fonturile' : 'fontul'} ${names}, de aceea textul din acest desen arată altfel. Transformă textul în curbe (contururi) în programul cu care a fost făcut desenul și salvează-l din nou.`,
  animated: 'O animație devine o imagine statică.',
  refused: 'Browserul nu lasă site-ul să citească ce a desenat. Imaginea ar fi ieșit greșită, așa că nu a fost creată.',
  allow: 'Permite acestui site să folosească datele de imagine canvas și încearcă din nou. Dacă browserul nu întreabă singur, apasă pe iconița mică cu o imagine de la începutul barei de adrese.',
  still: 'Încă nu este permis. Dacă browserul nici nu întreabă, nici nu arată o astfel de iconiță, folosește alt browser.',
  again: 'Încearcă din nou',
};

export default texts;
