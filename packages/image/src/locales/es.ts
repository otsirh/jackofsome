import type { Texts } from './en.ts';

const texts: Texts = {
  cutOff: 'El archivo no está completo: falta una parte de la imagen. Descárgalo o cópialo de nuevo.',
  mistake: 'Este dibujo tiene un error y por eso los navegadores no pueden mostrarlo. Ábrelo en el programa con el que se hizo y guárdalo de nuevo.',
  endless: 'Este dibujo repite sus partes tantas veces que el navegador no terminaría nunca. Guárdalo como PNG en el programa con el que se hizo.',
  blank: 'En este dibujo no se ve nada.',
  lacksPictures: 'Algunas imágenes de este dibujo están en otros archivos, y esos no están aquí. Incrústalas en el programa con el que se hizo y guárdalo de nuevo.',
  lacksFonts: (names: string, count: number) =>
    `Este navegador no tiene ${count > 1 ? 'las fuentes' : 'la fuente'} ${names}, por eso el texto de este dibujo se ve distinto. Convierte el texto en contornos (curvas) en el programa con el que se hizo el dibujo y guárdalo de nuevo.`,
  animated: 'Una animación se convierte en una imagen fija.',
  refused: 'Este navegador no deja que el sitio lea lo que ha dibujado. La imagen habría salido mal, así que no se creó.',
  allow: 'Permite que este sitio use los datos de imagen del lienzo (canvas) e inténtalo de nuevo. Si el navegador no pregunta por sí solo, haz clic en el pequeño icono de imagen al principio de la barra de direcciones.',
  still: 'Sigue sin estar permitido. Si el navegador no pregunta ni muestra ese icono, usa otro navegador.',
  again: 'Intentar de nuevo',
};

export default texts;
