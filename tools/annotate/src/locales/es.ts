import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Pega una captura con ⌘V o Ctrl+V, o suelta una imagen aquí',
  choose: 'Elegir imagen',
  paste: 'Pegar',
  local: 'La imagen se queda en tu navegador. Nunca se sube.',
  openFailed: 'Este navegador no puede abrir esa imagen. Prueba con PNG o JPG.',
  nothingToPaste: 'No hay ninguna imagen copiada o el navegador no da acceso a ella. Prueba con ⌘V o Ctrl+V.',
  tools: {
    select: 'Seleccionar', arrow: 'Flecha', box: 'Recuadro', ellipse: 'Círculo', marker: 'Resaltar',
    pen: 'Lápiz', text: 'Texto', step: 'Número', hide: 'Ocultar', crop: 'Recortar',
  },
  hints: {
    select: 'Haz clic en algo para moverlo o cambiarlo.',
    arrow: 'Arrastra hacia lo que quieres señalar.',
    box: 'Arrastra alrededor de una parte de la imagen.',
    ellipse: 'Arrastra alrededor de una parte de la imagen.',
    marker: 'Arrastra sobre lo que quieres resaltar.',
    pen: 'Dibuja libremente.',
    text: 'Haz clic donde quieras escribir.',
    step: 'Haz clic para colocar el siguiente número.',
    hide: 'Arrastra sobre lo que no se debe ver. Se cubre por completo y no se puede recuperar en la imagen final.',
    crop: 'Arrastra alrededor de la parte que quieres conservar.',
  },
  colors: { red: 'Rojo', yellow: 'Amarillo', green: 'Verde', blue: 'Azul', black: 'Negro', white: 'Blanco' },
  sizes: ['Fino', 'Medio', 'Grueso'],
  undo: 'Deshacer',
  redo: 'Rehacer',
  remove: 'Eliminar',
  uncrop: 'Recuperar la imagen completa',
  other: 'Otra imagen',
  copy: 'Copiar',
  copied: 'Copiado',
  copyFailed: 'El navegador no permitió copiar. Mejor descarga la imagen.',
  download: 'Descargar',
  downloadFailed: 'No se pudo guardar la imagen. Tus cambios siguen aquí. Prueba a recortar una parte más pequeña.',
  tooLarge: 'Esta imagen es demasiado grande para este navegador. Tus cambios siguen aquí. Prueba a recortar una parte más pequeña.',
  capped: 'Este navegador no tiene espacio para una imagen tan grande, así que ha salido más pequeña.',
  unsaved: 'Tienes cambios que no has copiado ni descargado. ¿Descartarlos?',
  canvas: 'Imagen con anotaciones',
};

export default texts;
