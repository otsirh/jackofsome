import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'Copiar',
  copied: 'Copiado',
  copyFailed: 'Falló',
  undone: 'Deshecho.',
  redone: 'Rehecho.',
  openFile: 'Abrir archivo',
  opening: 'Abriendo…',
  clear: 'Borrar',
  earlier: 'Tu texto anterior no se ha perdido.',
  bringBack: 'Recuperarlo',
  onlyPart: (file: string) => `Este texto es demasiado grande para editarlo aquí${file && ` (${file})`}. El cuadro muestra solo una parte, pero todo lo demás en esta página usa el texto entero.`,
  show: 'Ver',
  close: 'Cerrar',
  notText: 'Este no es un archivo de texto.',
  notOpened: 'Este navegador no ha podido abrir el archivo. Recarga la página e inténtalo de nuevo. Si sigue sin funcionar, actualiza el navegador o usa otro.',
  saveFirst: 'Si estás trabajando en algo, guárdalo antes de recargar.',
  outdated: 'El archivo se creó sin tus últimos cambios. Descárgalo de nuevo.',
  onlyTaken: (names: string, count: number) =>
    `Aquí solo se ${count > 1 ? 'pueden abrir dos archivos' : 'puede abrir un archivo'} a la vez. Todo menos ${names} se ha dejado fuera.`,
  others: (count: number) => `${count} más`,
  fileFailures: {
    folder: 'Esto es una carpeta. Ábrela y suelta el archivo que necesitas.',
    noRoom: 'Este archivo es demasiado grande para este navegador. Prueba con otro navegador o con un archivo más pequeño.',
    nothing: 'En esta carpeta no hay nada que se pueda abrir aquí.',
    tooMany: 'Hay demasiados archivos en esta carpeta y en sus subcarpetas. Suelta una más pequeña o solo los archivos que necesitas.',
    unreadable: 'No se pudo leer el archivo. Puede que se haya movido, eliminado o cambiado después de elegirlo. Elígelo de nuevo.',
  },
  late: (count: number) => (count > 1
    ? 'Los archivos aún no han llegado. Puede que todavía estén en camino desde la nube o desde otro equipo. Seguiremos con ellos en cuanto lleguen.'
    : 'El archivo aún no ha llegado. Puede que todavía esté en camino desde la nube o desde otro equipo. Seguiremos con él en cuanto llegue.'),
  fileList: {
    download: 'Descargar',
    downloadAll: 'Descargar todo',
    share: 'Compartir',
    packing: 'Preparando…',
    packingFailed: 'No se pudieron juntar los archivos. Descárgalos uno por uno.',
    remove: 'Quitar',
    waiting: 'En espera…',
    before: 'Esto se hizo con los ajustes anteriores.',
    now: 'ahora',
    becomes: (before, after) => `${before}, ahora ${after}`,
  },
  characters: {
    tab: 'tabulación',
    noBreak: (code: string) => `espacio de no separación (${code})`,
    space: (code: string) => `espacio especial (${code})`,
    unseen: (code: string) => `carácter invisible (${code})`,
    other: (code: string) => `carácter especial (${code})`,
    wide: 'forma ancha',
    narrow: 'forma estrecha',
  },
};

export default texts;
