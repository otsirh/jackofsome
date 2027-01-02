import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'Suelta un archivo y listo',
  lead: 'Sin instalar nada, sin cuenta y sin pagar. Los archivos se procesan en tu navegador y nunca se suben.',
  drop: 'Suelta archivos aquí',
  choose: 'Elegir archivos',
  word: 'Los archivos de Word aún no se pueden abrir aquí. Abre el archivo en Word, Pages o Google Docs, guárdalo como PDF y suéltalo de nuevo.',
  office: 'Todavía no hay una herramienta para este tipo de archivo. Ábrelo en el programa con el que se creó, guárdalo como PDF y suéltalo de nuevo.',
  image: 'Todavía no hay una herramienta para este tipo de imagen. Ábrela en otro programa, guárdala como PDF, JPG o PNG y suéltala de nuevo.',
  unsupported: 'Todavía no hay una herramienta para este tipo de archivo.',
  unsupportedTogether: 'Ninguna herramienta puede abrir estos archivos juntos. Prueba uno por uno.',
  which: (name: string, count: number) => (count > 1 ? `¿Qué hacemos con estos ${count} archivos?` : `¿Qué hacemos con ${name}?`),
  leftOut: (names: string, count: number) =>
    `Esta herramienta no puede abrir ${names}, así que se ${count > 1 ? 'han' : 'ha'} dejado fuera.`,
  tools: 'Herramientas',
  loading: 'Cargando…',
  notFound: 'Esta página no existe.',
  home: 'Volver al inicio',
  notYet: 'El idioma aún no ha cambiado.',
  saveFirst: 'Si estás trabajando en algo, guárdalo antes de recargar.',
  insideApp: 'Esta página está abierta dentro de otra aplicación, y puede que desde aquí no se guarden los archivos. Ábrela en tu navegador:',
  copyAddress: 'Copiar dirección',
  ready: (name: string) => `${name} está listo.`,
  noRoom: 'No se pudo guardar el archivo, porque el navegador no tiene espacio para él. En una ventana de incógnito hay poco. Cierra las otras pestañas de esa ventana y prueba de nuevo, o abre el sitio en una ventana normal.',
  licenses: 'Licencias de código abierto',
};

export default texts;
