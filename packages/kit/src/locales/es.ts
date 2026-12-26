import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'Copiar',
  copied: 'Copiado',
  copyFailed: 'No se pudo copiar',
  openFile: 'Abrir archivo',
  clear: 'Borrar',
  notText: 'Este no es un archivo de texto.',
  notOpened: 'Este navegador no ha podido abrir el archivo. Recarga la página e inténtalo de nuevo. Si sigue sin funcionar, actualiza el navegador o usa otro.',
  saveFirst: 'Si estás trabajando en algo, guárdalo antes de recargar.',
  fileFailures: {
    folder: 'Esto es una carpeta. Ábrela y suelta el archivo que necesitas.',
    nothing: 'En esta carpeta no hay nada que se pueda abrir aquí.',
    tooMany: 'Hay demasiados archivos en esta carpeta y en sus subcarpetas. Suelta una más pequeña o solo los archivos que necesitas.',
    unreadable: 'No se pudo leer el archivo. Puede que se haya movido, eliminado o cambiado después de elegirlo. Elígelo de nuevo.',
  },
};

export default texts;
