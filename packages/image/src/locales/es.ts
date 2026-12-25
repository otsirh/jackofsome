import type { Texts } from './en.ts';

const texts: Texts = {
  cutOff: 'El archivo no está completo: falta una parte de la imagen. Descárgalo o cópialo de nuevo.',
  refused: 'Este navegador no deja que el sitio lea lo que ha dibujado. La imagen habría salido mal, así que no se creó.',
  allow: 'Permite que este sitio use los datos de imagen del lienzo (canvas) e inténtalo de nuevo. Si el navegador no pregunta por sí solo, haz clic en el pequeño icono de imagen al principio de la barra de direcciones.',
  still: 'Sigue sin estar permitido. Si el navegador no pregunta ni muestra ese icono, usa otro navegador.',
  again: 'Intentar de nuevo',
};

export default texts;
