import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Suelta aquí las imágenes',
  choose: 'Elegir imágenes',
  local: 'Las imágenes se quedan en tu navegador. Nunca se suben.',
  format: 'Formato',
  maxBytes: 'Archivo de hasta',
  maxSide: 'Lado largo de hasta',
  pixels: 'px',
  unreadable: (example: string) => `No se entiende este tamaño. Escríbelo así: ${example}.`,
  add: 'Agregar imágenes',
  working: 'Procesando…',
  failures: {
    open: 'Este navegador no puede abrir esta imagen.',
    tooLarge: 'Esta imagen es demasiado grande para este navegador. Pon un límite menor para el lado largo.',
  },
  capped: 'Este navegador no tiene espacio para una imagen tan grande, así que ha salido más pequeña.',
  still: 'Una animación se convierte en una imagen fija.',
  clean: 'Los archivos nuevos no llevan nada de la cámara, como el lugar donde se tomó la foto.',
};

export default texts;
