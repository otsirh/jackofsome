import type { Texts } from './en.ts';

const move = 'Usa las flechas del teclado para mover, con Mayús en pasos más grandes.';
const leave = 'Supr elimina y Esc lleva de vuelta a las herramientas.';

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
  twoFingers: 'Con dos dedos mueves la imagen.',

  opposite: {
    click: 'Ahora haz clic en la esquina opuesta. Esc cancela.',
    tap: 'Ahora toca la esquina opuesta.',
  },
  target: {
    click: 'Ahora haz clic en lo que debe señalar la flecha. Esc cancela.',
    tap: 'Ahora toca lo que debe señalar la flecha.',
  },

  keys: {
    put: 'Sin mouse: presiona Enter y aparecerá en el centro.',
    crop: 'Sin mouse: presiona Enter y aparecerá un marco en el centro.',
    select: 'Sin mouse: llega hasta ahí con la tecla Tab.',
    pen: 'Para dibujar hace falta un mouse, un dedo o un lápiz.',
    typing: 'Presiona Esc cuando termines.',
    arrow: `${move} Con Tab llegas a sus dos extremos. ${leave}`,
    area: `${move} Con Tab llegas a las esquinas. ${leave}`,
    text: `Enter abre el texto. ${move} ${leave}`,
    other: `${move} ${leave}`,
    frame: `${move} Con Tab llegas a las esquinas. Enter recorta la imagen y Esc la deja como está.`,
    handle: move,
  },
  names: { marker: 'Resaltado', pen: 'Trazo de lápiz', step: (n: number) => `Número ${n}`, hide: 'Parte oculta', frame: 'Parte que se conserva' },
  ends: ['Inicio', 'Punta'],
  corners: ['Esquina superior izquierda', 'Esquina superior derecha', 'Esquina inferior derecha', 'Esquina inferior izquierda'],
  removed: 'Eliminado.',
  cropped: 'La imagen está recortada.',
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
  tooLong: 'El texto es demasiado largo para la imagen y le faltará el final. Acórtalo.',
  unsaved: 'Tienes cambios que no has copiado ni descargado. ¿Descartarlos?',
  canvas: 'Imagen con anotaciones',
};

export default texts;
