import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'Versión anterior',
  right: 'Versión nueva',
  placeholder: 'Pega texto o suelta un archivo aquí',
  swap: 'Intercambiar',
  ignoreCase: 'Ignorar mayúsculas y minúsculas',
  ignoreSpaces: 'Ignorar espacios',
  split: 'Lado a lado',
  unified: 'Una columna',
  empty: 'Pon texto en ambos lados para ver las diferencias.',
  identical: 'Los textos son exactamente iguales.',
  equivalent: 'No hay diferencias que mostrar. Los textos solo difieren en los saltos de línea o en lo que elegiste ignorar.',
  none: 'No hay diferencias que mostrar.',
  inPieces: (letter: string, lines: string) => `Algunas letras, como “${letter}”, son un solo carácter en una versión y varios en la otra (líneas de la versión nueva: ${lines}). Al leer son iguales, pero un programa puede distinguirlas.`,
  besides: 'Por lo demás, los textos solo difieren en los saltos de línea o en lo que elegiste ignorar.',
  tooDifferent: 'Los textos son demasiado grandes y distintos para compararlos aquí. Prueba con una parte más pequeña.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `${changed} ${changed === 1 ? 'línea cambiada' : 'líneas cambiadas'}`,
      added && `${added} ${added === 1 ? 'agregada' : 'agregadas'}`,
      removed && `${removed} ${removed === 1 ? 'eliminada' : 'eliminadas'}`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => (count === 1 ? `Mostrar ${count} línea sin cambios más` : `Mostrar ${count} líneas sin cambios más`),
  more: (count: number) => (count === 1 ? `Mostrar ${count} línea más` : `Mostrar ${count} líneas más`),
  unchanged: (count: number) => (count === 1 ? `${count} línea sin cambios` : `${count} líneas sin cambios`),
  missing: (count: number) => (count === 1 ? `No se imprimió ${count} línea más` : `No se imprimieron ${count} líneas más`),
  kinds: { changed: 'Cambiada', added: 'Agregada', removed: 'Eliminada' },
};

export default texts;
