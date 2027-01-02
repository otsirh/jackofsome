import type { Texts } from './en.ts';

const texts: Texts = {
  title: 'Fișierul este protejat cu parolă',
  password: 'Parolă',
  show: 'Arată parola',
  wrong: 'Parolă greșită. Încearcă din nou.',
  open: 'Deschide',
  cancel: 'Anulează',
  otherLock: 'Acest PDF este protejat. Îl pot deschide doar anumite persoane sau programe, iar aici nu se deschide cu nicio parolă. Dacă la tine se deschide cu alt program și proprietarul permite acest lucru, salvează de acolo o copie fără această protecție sau tipărește-l în PDF și deschide fișierul nou aici.',
  notYet: 'Această pagină încă nu poate fi afișată în întregime.',
  unread: 'Ceva de pe această pagină nu poate fi afișat aici. Rămâne în fișier.',
  unshown: 'Această pagină nu poate fi afișată aici. Conținutul ei rămâne în fișier.',
  pagesMissing: 'Acest PDF nu este complet: lipsesc unele pagini. Fișierul nou va avea doar paginile rămase. Dacă ai nevoie de cele care lipsesc, descarcă PDF-ul din nou sau cere să ți se trimită altul.',
  print: 'Ca să tipărești, descarcă PDF-ul și tipărește acel fișier.',
  portfolio: 'Acest PDF este un portofoliu: documentele din el sunt fișiere atașate, iar acest instrument lucrează doar cu coperta. Salvează-le pe cele de care ai nevoie cu Adobe Reader și deschide-le aici.',
  wrapper: 'Acest PDF este doar o copertă. Documentul propriu-zis se află în el și este protejat: îl pot deschide doar anumite persoane sau programe, nu și acest instrument. Dacă la tine se deschide cu alt program și proprietarul permite acest lucru, salvează de acolo o copie fără această protecție sau tipărește-l în PDF și deschide fișierul nou aici.',
  lockedFiles: 'Fișierele atașate la acest PDF sunt protejate cu parolă. Nu se vor regăsi în fișierul nou, dar le poți deschide în continuare din original, de exemplu cu Adobe Reader.',
  formStopped: (pages: string, count: number) => `La ${count > 1 ? 'paginile' : 'pagina'} ${pages}, formularul nu mai face totul singur, de exemplu nu mai calculează un total. Dacă schimbi ceva acolo, corectează manual și ce depinde de asta.`,
};

export default texts;
