import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'Versión anterior',
  right: 'Versión nueva',
  placeholder: 'Pega texto o suelta un archivo aquí',
  swap: 'Intercambiar',
  swapped: 'Intercambiados.',
  ignoreCase: 'Ignorar mayúsculas y minúsculas',
  ignoreSpaces: 'Ignorar espacios',
  split: 'Lado a lado',
  unified: 'Una columna',
  empty: 'Pon texto en ambos lados para ver las diferencias.',
  identical: 'Los textos son exactamente iguales.',
  filesDiffer: 'Los textos son exactamente iguales, pero los archivos no.',
  equivalent: 'No hay diferencias que mostrar. Los textos solo difieren en los finales de línea o en lo que elegiste ignorar.',
  none: 'No hay diferencias que mostrar.',
  inPieces: (letter: string, lines: string) => `Algunas letras, como “${letter}”, están guardadas de forma distinta en las dos versiones (líneas de la versión nueva: ${lines}). Al leer son iguales, pero un programa puede distinguirlas.`,
  besides: 'Por lo demás, los textos solo difieren en los finales de línea o en lo que elegiste ignorar.',
  lineEnds: (lines: string) => `Los finales de línea también son distintos (líneas de la versión nueva: ${lines}).`,
  mark: (isNew: boolean) => `Solo la versión ${isNew ? 'nueva' : 'anterior'} empieza con una marca de orden de bytes (BOM). Indica a los programas cómo leer el archivo y no se ve en el texto. Algunos programas la necesitan y a otros les causa errores.`,
  encodings: (older: string, newer: string) => `Los archivos tienen codificaciones distintas: la versión anterior se leyó como ${older} y la nueva como ${newer}. Un programa que confunde una con otra muestra letras equivocadas.`,
  tooDifferent: 'Los textos son demasiado grandes y distintos para compararlos aquí. Prueba con una parte más pequeña.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `${changed} ${changed === 1 ? 'línea cambiada' : 'líneas cambiadas'}`,
      added && `${added} ${added === 1 ? 'agregada' : 'agregadas'}`,
      removed && `${removed} ${removed === 1 ? 'eliminada' : 'eliminadas'}`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => (count === 1 ? `Mostrar ${count} línea más sin cambios` : `Mostrar ${count} líneas más sin cambios`),
  more: (count: number) => (count === 1 ? `Mostrar ${count} línea más` : `Mostrar ${count} líneas más`),
  unchanged: (count: number) => (count === 1 ? `${count} línea sin cambios` : `${count} líneas sin cambios`),
  missing: (count: number) => (count === 1 ? `No se imprimió ${count} línea más` : `No se imprimieron ${count} líneas más`),
  kinds: { changed: 'Cambiada', added: 'Agregada', removed: 'Eliminada' },
};

export default texts;
