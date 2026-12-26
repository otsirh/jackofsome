import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Suelta un PDF aquí',
  choose: 'Elegir PDF',
  local: 'El archivo se queda en tu navegador. Nunca se sube.',
  opening: 'Abriendo…',
  failures: {
    word: 'Es un archivo de Word. Guárdalo como PDF y agrégalo de nuevo.',
    xfa: 'Este formulario solo se abre con Adobe Reader. Imprímelo como PDF desde allí y agrega el archivo nuevo.',
    'no-pages': 'No se encontraron páginas en este PDF. Créalo de nuevo o pide que te envíen otro.',
    invalid: 'No se puede abrir como PDF. Puede estar dañado o ser otro tipo de archivo. Si se abre con otro programa, imprímelo como PDF desde allí y agrega el archivo nuevo.',
  },
  limit: 'Archivo de hasta',
  unreadable: (example: string) => `No se entiende este tamaño. Escríbelo así: ${example}.`,
  other: 'Otro archivo',
  download: 'Descargar',
  pages: (count: number) => (count === 1 ? '1 página' : `${count} páginas`),
  askLimit: 'Escribe el tamaño máximo que puede tener el archivo.',
  already: 'El archivo ya es lo bastante pequeño.',
  working: 'Procesando…',
  progress: (attempt: number, picture: number, pictures: number) => `Intento ${attempt}: imagen ${picture} de ${pictures}`,
  recoded: (count: number) => (count === 1 ? '1 imagen se guardó de nuevo, más pequeña.' : `${count} imágenes se guardaron de nuevo, más pequeñas.`),
  lossless: 'No se perdió nada: el archivo solo se guardó de forma más compacta.',
  short: (limit: string) => `No puede bajar hasta ${limit}. Esto es lo más pequeño que se puede hacer.`,
  cannot: 'Este archivo no se puede hacer más pequeño.',
  rest: (size: string) => `${size} del archivo son texto, fuentes, dibujos e imágenes de tipos que no se tocan.`,
  floor: 'Las imágenes ya son tan pequeñas como las deja esta herramienta. Más pequeñas, y la letra menuda dejaría de leerse.',
  gaveUp: 'Algunas imágenes no se pudieron guardar de nuevo: puede que al navegador le falte memoria. Prueba con otro navegador o en un ordenador.',
  broken: (count: number) => (count === 1 ? '1 imagen del archivo está incompleta o dañada, así que no se tocó.' : `${count} imágenes del archivo están incompletas o dañadas, así que no se tocaron.`),
  failed: 'No se pudo reducir el archivo. Si se abre con otro programa, imprímelo como PDF desde allí y agrega el archivo nuevo, o usa otro navegador.',
  privateCopy: 'El programa con el que se hizo este archivo guarda en él una copia propia para editarlo. El archivo nuevo no incluye esa copia. Las páginas se ven igual, pero conserva el original para cambios futuros.',
  digitallySigned: 'Este archivo tiene firma digital. Seguirá visible en el archivo nuevo, pero ya no será válida.',
  unlocked: 'El archivo descargado no tendrá contraseña. Ten cuidado a quién se lo envías.',
  kept: 'El texto sigue siendo texto: se puede buscar y copiar. Solo se guardan de nuevo las imágenes del archivo, con menos píxeles y un poco menos de detalle.',
};

export default texts;
