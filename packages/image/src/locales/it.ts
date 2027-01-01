import type { Texts } from './en.ts';

const texts: Texts = {
  cutOff: 'Il file non è completo: manca una parte dell’immagine. Scaricalo o copialo di nuovo.',
  mistake: 'In questo disegno c’è un errore, quindi i browser non riescono a mostrarlo. Aprilo nel programma con cui è stato fatto e salvalo di nuovo.',
  endless: 'Questo disegno ripete le sue parti così tante volte che il browser non finirebbe mai. Salvalo come PNG nel programma con cui è stato fatto.',
  blank: 'In questo disegno non c’è niente da vedere.',
  lacksPictures: 'Alcune immagini di questo disegno sono in altri file, che qui non ci sono. Incorporale nel programma con cui è stato fatto e salvalo di nuovo.',
  lacksFonts: (names: string, count: number) =>
    `Questo browser non ha ${count > 1 ? 'i font' : 'il font'} ${names}, quindi il testo di questo disegno appare diverso. Converti il testo in tracciati (curve) nel programma con cui è stato fatto il disegno e salvalo di nuovo.`,
  animated: 'Un’animazione diventa un’immagine fissa.',
  refused: 'Questo browser non lascia che il sito rilegga ciò che ha disegnato. L’immagine sarebbe venuta sbagliata, quindi non è stata creata.',
  allow: 'Consenti a questo sito di usare i dati immagine del canvas e riprova. Se il browser non lo chiede da solo, fai clic sulla piccola icona con un’immagine all’inizio della barra degli indirizzi.',
  still: 'Non è ancora consentito. Se il browser non chiede nulla e non mostra quell’icona, usa un altro browser.',
  again: 'Riprova',
};

export default texts;
