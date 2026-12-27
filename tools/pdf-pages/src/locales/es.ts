import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Suelta aquí archivos PDF y fotos',
  choose: 'Elegir archivos',
  local: 'Los archivos se quedan en tu navegador. Nunca se suben.',
  opening: 'Abriendo…',
  goOnWithout: (count: number) => (count > 1 ? 'Seguir sin ellos' : 'Seguir sin él'),
  failures: {
    word: 'Es un archivo de Word. Guárdalo como PDF y agrégalo de nuevo.',
    xfa: 'Este formulario solo se abre con Adobe Reader. Imprímelo como PDF desde allí y agrega el archivo nuevo.',
    'no-pages': 'No se encontraron páginas en este PDF. Créalo de nuevo o pide que te envíen otro.',
    invalid: 'No se puede abrir como PDF. Puede estar dañado o ser otro tipo de archivo. Si se abre con otro programa, imprímelo como PDF desde allí y agrega el archivo nuevo.',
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
  digitallySigned: 'Uno de los archivos tiene firma digital. En el archivo nuevo ya no es válida, aunque se siga viendo.',
  unlocked: 'El archivo descargado no tendrá contraseña. Ten cuidado a quién se lo envías.',
  attached: (names: string, count: number) => (count === 1
    ? `Hay un archivo adjunto que no se ve en ninguna página: ${names}. Solo pasa al archivo nuevo si lo incluyes, porque puede revelar lo que había en una página eliminada.`
    : `Hay archivos adjuntos que no se ven en ninguna página: ${names}. Solo pasan al archivo nuevo si los incluyes, porque pueden revelar lo que había en una página eliminada.`),
  include: 'Incluir en el archivo nuevo',
  saveFailed: 'No se pudo guardar el archivo. Tus páginas siguen aquí.',
  sourceFailed: (name: string) => `No se pudo incluir ${name}. Quita sus páginas e inténtalo de nuevo.`,
  stillThere: (pages: string) => `La página ${pages} todavía contiene parte de una página eliminada. No se ve, pero quien reciba el archivo puede sacarla de ahí.`,
  asPicture: 'Guardada como imagen, la página se ve igual y no contiene nada más. Pero su texto ya no se podrá seleccionar y sus enlaces dejarán de funcionar.',
  savePicture: 'Guardar como imagen',
  downloadAnyway: 'Descargar tal como está',
  unsaved: 'No has descargado tus páginas. ¿Descartarlas?',
};

export default texts;
