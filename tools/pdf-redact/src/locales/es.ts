import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Suelta un PDF aquí',
  choose: 'Elegir PDF',
  local: 'El archivo se queda en tu navegador. Nunca se sube.',
  why: 'Un recuadro negro dibujado sobre el texto no lo elimina: el texto sigue en el archivo y se puede copiar. Aquí cada página que marcas se vuelve a dibujar como imagen, así que debajo de los recuadros no queda nada.',
  opening: 'Abriendo…',
  openErrors: {
    invalid: 'Este archivo no se puede abrir como PDF. Puede estar dañado o ser otro tipo de archivo. Si se abre con otro programa, imprímelo como PDF desde allí y prueba con el archivo nuevo.',
    word: 'Es un archivo de Word. Ábrelo en Word, Pages o Google Docs, guárdalo como PDF y suéltalo aquí.',
    xfa: 'Es un formulario XFA, que solo se abre con Adobe Reader. Imprímelo como PDF desde allí y prueba con el archivo nuevo.',
    'no-pages': 'No se encontraron páginas en este PDF. Créalo de nuevo o pide que te envíen otro.',
  },

  box: 'Recuadro',
  remove: 'Eliminar',
  corners: ['Esquina superior izquierda', 'Esquina superior derecha', 'Esquina inferior derecha', 'Esquina inferior izquierda'],
  removed: 'Eliminado.',
  /** What the keyboard does with a box, and with a corner of it. */
  keys: {
    box: 'Usa las flechas del teclado para mover, con Mayús en pasos más grandes. Con Tab llegas a las esquinas. Supr elimina y Esc lleva de vuelta a las herramientas.',
    corner: 'Usa las flechas del teclado para mover, con Mayús en pasos más grandes.',
  },
  undo: 'Deshacer',
  redo: 'Rehacer',
  zoomIn: 'Acercar',
  zoomOut: 'Alejar',
  zoomFit: 'Ajustar al ancho',
  otherFile: 'Otro archivo',
  download: 'Descargar PDF',
  redacting: (page: number, pages: number) => `Página ${page} de ${pages}…`,
  // The mark says where this word may be parted: it can be wider than the button that it is on.
  checking: 'Compro\u00adbando…',
  page: (n: number) => `Página ${n}`,
  becomesPicture: 'Pasa a ser imagen',

  hint: 'Arrastra sobre lo que debe desaparecer. En una pantalla táctil, mantén presionado primero o toca “Recuadro” y muévelo a su sitio.',
  pictures: 'Una página con recuadro se guarda como imagen: su texto ya no se puede seleccionar ni buscar. Las páginas sin recuadro se quedan como están.',

  opposite: {
    click: 'Ahora haz clic en la esquina opuesta. Esc cancela.',
    tap: 'Ahora toca la esquina opuesta.',
  },

  digitallySigned: 'Este archivo tiene una firma digital. En el archivo nuevo ya no es válida.',
  unlocked: 'El archivo descargado no tendrá contraseña. Fíjate bien a quién se lo envías.',
  unreadable: (pages: string, count: number) => (count > 1
    ? `Las páginas ${pages} no se pueden leer por completo, así que no se sabe con certeza qué llevan consigo. Ponle también un recuadro a cada una, aunque sea pequeño y en un hueco vacío: así también pasan a ser imágenes.`
    : `La página ${pages} no se puede leer por completo, así que no se sabe con certeza qué lleva consigo. Ponle también un recuadro, aunque sea pequeño y en un hueco vacío: así también pasa a ser imagen.`),
  undrawn: (page: number) => `El archivo no se guardó. La página ${page} no se puede mostrar completa aquí, y una parte de ella se habría perdido. Imprime el documento como PDF desde otro programa y prueba con el archivo nuevo.`,
  noRoom: 'El navegador se quedó sin memoria al dibujar una página. Cierra otras pestañas e inténtalo de nuevo.',
  saveFailed: 'No se pudo guardar el archivo. Tus recuadros siguen aquí. Inténtalo de nuevo.',
  unsaved: 'Tienes recuadros que no has descargado. ¿Descartarlos?',

  done: 'Descargado y comprobado',
  checked: 'Comprobado',
  nowPictures: (count: number) => (count === 1 ? '1 página es ahora una imagen y no hay nada debajo de sus recuadros.' : `${count} páginas son ahora imágenes y no hay nada debajo de sus recuadros.`),
  alsoPictures: (count: number) => (count === 1
    ? '1 página más es ahora una imagen. Compartía una ilustración con una página con recuadro, así que lo que has tapado seguía dentro, aunque no se viera.'
    : `${count} páginas más son ahora imágenes. Compartían una ilustración con una página con recuadro, así que lo que has tapado seguía dentro, aunque no se viera.`),
  changed: (count: number) => (count === 1
    ? '1 página más es ahora una imagen. De lo contrario, en el archivo nuevo se habría visto distinta.'
    : `${count} páginas más son ahora imágenes. De lo contrario, en el archivo nuevo se habrían visto distintas.`),
  closed: 'En el archivo nuevo quedan archivos adjuntos u otros datos en los que no se puede buscar. Lo que has tapado también puede estar ahí:',
  closedData: 'datos de un tipo desconocido',
  closedFiles: 'Abre los archivos adjuntos y revísalos tú.',
  closedNext: 'Si pones un recuadro también en la misma página, aunque sea pequeño y en un hueco vacío, y descargas de nuevo, la página pasa a ser imagen y nada de eso llega al archivo nuevo.',
  fontTells: 'En el archivo nuevo queda una fuente que revela qué letras había debajo de los recuadros. Con eso, alguien podría adivinar lo que has tapado:',
  searched: 'Se buscó en el archivo nuevo el texto que había debajo de los recuadros. Ya no está:',
  searchedRest: 'En el resto del archivo nuevo se buscó el texto que había debajo de los recuadros. Ahí ya no está:',
  tooShort: 'Una letra o una cifra suelta aparece en casi todas las páginas, por eso no se buscó. Búscalas tú:',
  unread: 'El archivo no indica qué letra es “\ufffd”, así que la búsqueda pudo pasar por alto estos textos. Búscalos tú:',
  unreadOn: (pages: string, count: number) => `En ${count > 1 ? 'las páginas' : 'la página'} ${pages} el archivo no indica cuál es cada letra, así que la búsqueda pudo pasar algo por alto. ${count > 1 ? 'Revísalas' : 'Revísala'} tú.`,
  nothingToSearch: 'Debajo de los recuadros no había texto que buscar: la página es un escaneo o los recuadros solo tapan imágenes y zonas vacías.',
  renamed: 'El nombre del archivo contenía lo que has tapado, así que el archivo nuevo tiene otro nombre.',
  blind: 'En las imágenes y las páginas escaneadas no se puede buscar texto. Revísalas tú.',
  dropped: 'El archivo nuevo no incluye el título, el autor ni los marcadores del original, ni los archivos adjuntos al documento en su conjunto. Las demás páginas conservan todo lo que se ve en ellas, incluidos los comentarios y los campos rellenados.',

  sticksOut: 'Parte de lo que has tapado aún se ve',
  sticksOutWhy: 'Los recuadros solo lo tapan en parte, y lo que se ve al lado puede bastar para leer o adivinar el resto:',
  coverAllNext: 'Tápalo por completo y descarga de nuevo.',
  coverAll: 'Tapar por completo',

  stillThere: 'El mismo texto está también en otros sitios',
  stillThereWhy: 'Debajo de los recuadros ya no queda nada. Pero lo que has tapado también está escrito en otros lugares, donde aún se puede leer:',
  outOfSight: 'en otra parte del archivo, por ejemplo en un sello o fuera de la parte visible de una página',
  stillThereNext: 'Tápalo también allí y descarga de nuevo.',
  coverThere: 'Tapar también allí',
  coveredThere: (count: number) => `Recuadros agregados: ${count}. Revisa el resultado y descarga de nuevo.`,
  noneAdded: 'No se agregó ningún recuadro. Si algo sigue sin tapar, tápalo a mano y descarga de nuevo.',
  downloadAnyway: 'Descargar tal como está',
  shareAnyway: 'Compartir tal como está',

  unseen: 'No todo se puede mostrar',
  unseenOn: (pages: string, count: number) => `En ${count > 1 ? 'las páginas' : 'la página'} ${pages} hay algo que no se puede mostrar aquí, así que quizá no lo hayas visto. Sigue en el archivo que descargas. Abre el original con otro programa y mira ${count > 1 ? 'esas páginas' : 'esa página'}. Si algo de ${count > 1 ? 'ellas' : 'ella'} tiene que desaparecer, imprime el documento como PDF desde ese programa y empieza de nuevo con el archivo nuevo.`,
};

export default texts;
