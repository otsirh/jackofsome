import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Suelta aquí archivos PDF y fotos',
  choose: 'Elegir archivos',
  local: 'Los archivos se quedan en tu navegador. Nunca se suben.',
  opening: 'Abriendo…',
  failures: {
    word: 'Es un archivo de Word. Guárdalo como PDF y agrégalo de nuevo.',
    xfa: 'Este formulario solo se abre con Adobe Reader. Imprímelo como PDF desde allí y agrega el archivo nuevo.',
    invalid: 'No se puede abrir como PDF. Puede estar dañado o ser otro tipo de archivo.',
    image: 'Este navegador no puede abrir esa imagen. Prueba con JPG o PNG.',
  },
  add: 'Agregar',
  selectAll: 'Seleccionar todo',
  selectNone: 'Quitar selección',
  selected: (count: number) => `Seleccionadas: ${count}`,
  rotate: 'Girar',
  remove: 'Eliminar',
  keep: 'Conservar selección',
  undo: 'Deshacer',
  redo: 'Rehacer',
  download: 'Descargar PDF',
  saving: 'Guardando…',
  hint: 'Arrastra las páginas para reordenarlas. En el teléfono, mantén presionado y arrastra.',
  empty: 'No quedan páginas.',
  page: (number: number) => `Página ${number}`,
  from: (name: string, page: number) => `${name}, p. ${page}`,
  earlier: 'Mover antes',
  later: 'Mover después',
  dragging: (count: number) => (count === 1 ? '1 página' : `${count} páginas`),
  digitallySigned: 'Uno de los archivos tiene firma digital. Seguirá visible en el archivo nuevo, pero ya no será válida.',
  unlocked: 'El archivo descargado no tendrá contraseña. Ten cuidado a quién se lo envías.',
  saveFailed: 'No se pudo guardar el archivo. Tus páginas siguen aquí.',
  sourceFailed: (name: string) => `${name} está dañado y no se puede incluir. Quita sus páginas e inténtalo de nuevo.`,
  unsaved: 'No has descargado tus páginas. ¿Descartarlas?',
};

export default texts;
